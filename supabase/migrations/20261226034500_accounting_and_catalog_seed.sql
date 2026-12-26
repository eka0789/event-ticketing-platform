-- ============================================================================
-- 20261226034500_accounting_and_catalog_seed.sql
-- 1. Adds payments.redirect_url for external payment gateway checkout links.
-- 2. Aligns confirm_order_paid ledger to Model A (buyer-paid fee):
--      sale         = net + fee   (so sum(sale) === orders.total)
--      platform_fee = -fee        (so organizerNet + platformRevenue === orders.total)
-- 3. Updates expire_stale_orders to release coupon redemptions when unpaid
--    orders expire.
-- 4. Seeds the initial catalog matching src/lib/data.ts (idempotent).
-- ============================================================================

begin;

-- 1. Add redirect_url column to payments
alter table public.payments add column if not exists redirect_url text;

-- 2. Update confirm_order_paid to Model A (zero-leakage buyer-paid fee)
create or replace function public.confirm_order_paid(
  p_order_id uuid,
  p_provider text,
  p_provider_ref text,
  p_amount bigint
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
  v_res record;
  v_ref_id uuid;
  v_rows int;
  v_org_ids uuid[];
  v_weights bigint[];
  v_discounts bigint[];
  v_nets bigint[];
  v_fees bigint[];
  v_sale bigint;
  v_fee bigint;
  i int;
begin
  if p_order_id is null then
    raise exception 'ORDER_NOT_FOUND: order id is required' using errcode = 'P0002';
  end if;

  select * into v_order
    from public.orders o
   where o.id = p_order_id
   for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND: order % does not exist', p_order_id using errcode = 'P0002';
  end if;

  if v_order.status in
     ('paid', 'processing', 'partially_fulfilled', 'completed', 'refund_pending', 'partially_refunded', 'refunded') then
    return;
  end if;

  if v_order.status not in ('pending', 'awaiting_payment') then
    raise exception 'INVALID_STATE: order % is %, only pending or awaiting_payment orders can be paid',
      p_order_id, v_order.status using errcode = 'P0001';
  end if;

  if v_order.expires_at is not null and v_order.expires_at <= v_now then
    raise exception 'INVALID_STATE: hold on order % expired at %; a late payment must not be confirmed',
      p_order_id, v_order.expires_at using errcode = 'P0001';
  end if;

  if p_provider is null or p_provider not in ('manual', 'midtrans', 'xendit', 'free') then
    raise exception 'INVALID_PROVIDER: provider % is not supported', coalesce(p_provider, '<null>')
      using errcode = '22023';
  end if;
  if p_provider_ref is null or btrim(p_provider_ref) = '' then
    raise exception 'INVALID_PAYMENT_REF: provider reference is required' using errcode = '22023';
  end if;

  if p_amount is null or p_amount <> v_order.total then
    raise exception 'PAYMENT_MISMATCH: received % but order % total is %',
      coalesce(p_amount::text, '<null>'), p_order_id, v_order.total using errcode = 'P0001';
  end if;

  for v_res in
    select r.id, r.kind, r.ref_id, r.qty
      from public.reservations r
     where r.order_id = p_order_id
       and r.status = 'held'
     order by r.kind, r.ref_id, r.id
     for update
  loop
    begin
      v_ref_id := v_res.ref_id::uuid;
    exception when invalid_text_representation then
      raise exception 'RESERVATION_INCONSISTENT: reservation % has a non-uuid ref_id %', v_res.id, v_res.ref_id
        using errcode = 'P0001';
    end;

    if v_res.kind = 'ticket' then
      update public.ticket_types
         set reserved = reserved - v_res.qty,
             sold = sold + v_res.qty
       where id = v_ref_id
         and reserved >= v_res.qty
         and sold + reserved <= quota;
    else
      update public.products
         set reserved = reserved - v_res.qty,
             stock = stock - v_res.qty
       where id = v_ref_id
         and reserved >= v_res.qty
         and stock >= v_res.qty;
    end if;
    get diagnostics v_rows = row_count;
    if v_rows <> 1 then
      raise exception 'RESERVATION_INCONSISTENT: inventory for reservation % (% %) cannot cover % unit(s)',
        v_res.id, v_res.kind, v_res.ref_id, v_res.qty using errcode = 'P0001';
    end if;

    update public.reservations
       set status = 'consumed'
     where id = v_res.id;
  end loop;

  select * into v_payment
    from public.payments p
   where p.provider = p_provider
     and p.provider_ref = btrim(p_provider_ref)
   for update;
  if found then
    if v_payment.order_id <> p_order_id then
      raise exception 'PAYMENT_REF_CONFLICT: % reference % already belongs to another order',
        p_provider, btrim(p_provider_ref) using errcode = '23505';
    end if;
    update public.payments
       set status = 'paid',
           amount = p_amount,
           currency = v_order.currency,
           updated_at = v_now
     where id = v_payment.id;
  else
    select * into v_payment
      from public.payments p
     where p.order_id = p_order_id
       and p.provider = p_provider
       and p.status in ('pending', 'failed')
     order by p.created_at desc, p.id desc
     limit 1
     for update;
    if found then
      update public.payments
         set provider_ref = btrim(p_provider_ref),
             status = 'paid',
             amount = p_amount,
             currency = v_order.currency,
             updated_at = v_now
       where id = v_payment.id;
    else
      insert into public.payments
        (order_id, provider, provider_ref, amount, currency, status, created_at, updated_at)
      values
        (p_order_id, p_provider, btrim(p_provider_ref), p_amount, v_order.currency, 'paid', v_now, v_now);
    end if;
  end if;

  update public.orders
     set status = 'paid',
         paid_at = coalesce(paid_at, v_now),
         provider = p_provider,
         provider_ref = btrim(p_provider_ref),
         updated_at = v_now
   where id = p_order_id;

  -- Ledger (Model A - buyer-paid fee):
  --   sale         = (sum(line_total) - allocated(discount)) + allocated(platform_fee)
  --   platform_fee = -allocated(platform_fee)
  -- Guarantees: sum(sale) = orders.total AND organizerNet + platformRevenue = orders.total.
  if not exists (
    select 1 from public.ledger l
     where l.order_id = p_order_id
       and l.kind in ('sale', 'platform_fee')
  ) then
    select array_agg(s.org_id order by s.org_id), array_agg(s.weight order by s.org_id)
      into v_org_ids, v_weights
      from (
        select oi.org_id, sum(oi.line_total)::bigint as weight
          from public.order_items oi
         where oi.order_id = p_order_id
         group by oi.org_id
      ) s;

    if v_org_ids is not null and array_length(v_org_ids, 1) > 0 then
      v_discounts := public.app_allocate_amount(coalesce(v_order.discount, 0), v_weights);
      v_nets := array_fill(0::bigint, array[array_length(v_weights, 1)]);
      for i in 1 .. array_length(v_weights, 1) loop
        v_nets[i] := v_weights[i] - v_discounts[i];
      end loop;
      v_fees := public.app_allocate_amount(coalesce(v_order.platform_fee, 0), v_nets);

      for i in 1 .. array_length(v_org_ids, 1) loop
        v_fee := v_fees[i];
        v_sale := v_nets[i] + v_fee;
        if v_sale <> 0 then
          insert into public.ledger (org_id, order_id, kind, amount, currency, memo, created_at)
          values (v_org_ids[i], p_order_id, 'sale', v_sale, v_order.currency,
                  'Penjualan order ' || p_order_id::text, v_now);
        end if;
        if v_fee <> 0 then
          insert into public.ledger (org_id, order_id, kind, amount, currency, memo, created_at)
          values (v_org_ids[i], p_order_id, 'platform_fee', -v_fee, v_order.currency,
                  'Biaya platform order ' || p_order_id::text, v_now);
        end if;
      end loop;
    end if;
  end if;

  insert into public.audit_logs (actor_user_id, actor_role, action, target_type, target_id, meta, created_at)
  values (null, 'system', 'order.paid', 'order', p_order_id::text,
          jsonb_build_object('provider', p_provider, 'providerRef', btrim(p_provider_ref),
                             'amount', p_amount, 'total', v_order.total), v_now);
end $$;

revoke all on function public.confirm_order_paid(uuid, text, text, bigint) from public, anon, authenticated, service_role;
grant execute on function public.confirm_order_paid(uuid, text, text, bigint) to service_role;

-- 3. Update expire_stale_orders to release coupon redemptions
create or replace function public.expire_stale_orders(p_now timestamptz default now())
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := coalesce(p_now, now());
  v_order record;
  v_expired int := 0;
begin
  for v_order in
    select o.id, o.status, o.user_id, o.coupon_code
      from public.orders o
     where o.status in ('pending', 'awaiting_payment')
       and o.expires_at is not null
       and o.expires_at <= v_now
     order by o.expires_at, o.id
     for update skip locked
  loop
    perform public.release_reservations(v_order.id);

    if v_order.coupon_code is not null then
      update public.coupons
         set redemptions = greatest(0, redemptions - 1)
       where code = v_order.coupon_code;
    end if;

    update public.payments
       set status = 'expired', updated_at = v_now
     where order_id = v_order.id
       and status = 'pending';

    update public.orders
       set status = 'expired', updated_at = v_now
     where id = v_order.id;

    insert into public.audit_logs (actor_user_id, actor_role, action, target_type, target_id, meta, created_at)
    values (null, 'system', 'order.expired', 'order', v_order.id::text,
            jsonb_build_object('fromStatus', v_order.status, 'reason', 'hold_expired',
                               'now', v_now, 'actorUserId', v_order.user_id),
            v_now);

    v_expired := v_expired + 1;
  end loop;

  return v_expired;
end $$;

revoke all on function public.expire_stale_orders(timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.expire_stale_orders(timestamptz) to service_role;

-- 4. Seed catalog data matching src/lib/data.ts (deterministic UUIDs, idempotent)

insert into public.organizations (id, slug, name, status, fee_bps)
values
  ('11111111-1111-4111-8111-000000000001', 'aktifkoding', 'AktifKoding Events', 'active', 500),
  ('11111111-1111-4111-8111-000000000002', 'nusalive', 'NusaLive', 'active', 500),
  ('11111111-1111-4111-8111-000000000003', 'runid', 'RunID', 'active', 500),
  ('11111111-1111-4111-8111-000000000004', 'rasa-events', 'Rasa Events', 'active', 500),
  ('11111111-1111-4111-8111-000000000005', 'nomad-collective', 'Nomad Collective', 'active', 500)
on conflict (slug) do nothing;

insert into public.events (id, org_id, slug, title, category, city, venue, starts_at, description, emoji, color, status)
values
  (
    '22222222-2222-4222-8222-000000000001',
    (select id from public.organizations where slug = 'aktifkoding'),
    'jakarta-tech-summit-2026',
    'Jakarta Tech Summit 2026',
    'Konferensi',
    'Jakarta',
    'Jakarta Convention Center',
    '2026-09-18T09:00:00+07:00',
    'Konferensi teknologi terbesar: AI, cloud, dan product leadership dengan 40+ pembicara dari perusahaan global.',
    '🚀',
    'from-indigo-600 to-fuchsia-600',
    'published'
  ),
  (
    '22222222-2222-4222-8222-000000000002',
    (select id from public.organizations where slug = 'nusalive'),
    'nusantara-music-fest',
    'Nusantara Music Fest',
    'Musik',
    'Bandung',
    'Lapangan Gasibu',
    '2026-10-03T15:00:00+07:00',
    '24 musisi Indonesia dalam satu panggung: pop, rock, hingga elektronik matahari terbenam.',
    '🎸',
    'from-rose-500 to-orange-500',
    'published'
  ),
  (
    '22222222-2222-4222-8222-000000000003',
    (select id from public.organizations where slug = 'aktifkoding'),
    'workshop-nextjs-masterclass',
    'Next.js Masterclass: Production App',
    'Workshop',
    'Online',
    'Zoom + Recording',
    '2026-08-22T09:00:00+07:00',
    'Workshop hands-on 2 hari membangun aplikasi produksi Next.js: SSR, auth, pembayaran, dan deployment.',
    '⚛️',
    'from-slate-900 to-indigo-800',
    'published'
  ),
  (
    '22222222-2222-4222-8222-000000000004',
    (select id from public.organizations where slug = 'rasa-events'),
    'jakarta-food-festival',
    'Jakarta Food Festival',
    'Kuliner',
    'Jakarta',
    'SMESCO Indonesia',
    '2026-09-05T10:00:00+07:00',
    '120+ stan kuliner Nusantara dan internasional, demo chef, dan lomba makan pedas.',
    '🍜',
    'from-amber-500 to-red-500',
    'published'
  ),
  (
    '22222222-2222-4222-8222-000000000005',
    (select id from public.organizations where slug = 'runid'),
    'surabaya-marathon-2026',
    'Surabaya Marathon 2026',
    'Olahraga',
    'Surabaya',
    'Tunjungan Plaza',
    '2026-11-15T05:00:00+07:00',
    'Kategori 5K, 10K, half dan full marathon menyusuri jantung kota Surabaya saat matahari terbit.',
    '🏃',
    'from-emerald-500 to-teal-600',
    'published'
  ),
  (
    '22222222-2222-4222-8222-000000000006',
    (select id from public.organizations where slug = 'nomad-collective'),
    'bali-digital-nomad-meetup',
    'Bali Digital Nomad Meetup',
    'Komunitas',
    'Bali',
    'Dojo Bali, Canggu',
    '2026-08-30T16:00:00+08:00',
    'Networking mingguan untuk remote worker: demo produk, lightning talk, dan kopi Bali.',
    '🌴',
    'from-cyan-500 to-blue-600',
    'published'
  )
on conflict (slug) do nothing;

insert into public.ticket_types (id, event_id, name, price, quota, sold, reserved, description, sort)
values
  ('33333333-3333-4333-8333-000000000001', (select id from public.events where slug = 'jakarta-tech-summit-2026'), 'Regular', 350000, 1500, 1120, 0, 'Semua sesi + sertifikat', 0),
  ('33333333-3333-4333-8333-000000000002', (select id from public.events where slug = 'jakarta-tech-summit-2026'), 'VIP', 950000, 300, 241, 0, 'Fast track, lounge, materi eksklusif', 1),
  ('33333333-3333-4333-8333-000000000003', (select id from public.events where slug = 'jakarta-tech-summit-2026'), 'Early Bird', 225000, 500, 500, 0, 'Habis', 2),
  ('33333333-3333-4333-8333-000000000004', (select id from public.events where slug = 'nusantara-music-fest'), 'Festival Regular', 275000, 4000, 2910, 0, 'Area festival', 0),
  ('33333333-3333-4333-8333-000000000005', (select id from public.events where slug = 'nusantara-music-fest'), 'VVIP', 1450000, 200, 196, 0, 'Panggung depan + minuman + meet & greet', 1),
  ('33333333-3333-4333-8333-000000000006', (select id from public.events where slug = 'workshop-nextjs-masterclass'), 'Regular Online', 499000, 800, 633, 0, 'Live + recording selamanya', 0),
  ('33333333-3333-4333-8333-000000000007', (select id from public.events where slug = 'workshop-nextjs-masterclass'), 'Student', 199000, 200, 154, 0, 'Dengan kartu mahasiswa', 1),
  ('33333333-3333-4333-8333-000000000008', (select id from public.events where slug = 'jakarta-food-festival'), 'Free Entry', 0, 3000, 2104, 0, 'Gratis, daftar dulu', 0),
  ('33333333-3333-4333-8333-000000000009', (select id from public.events where slug = 'jakarta-food-festival'), 'Group Package 4', 400000, 400, 188, 0, '4 tiket + voucher makan Rp100rb', 1),
  ('33333333-3333-4333-8333-000000000010', (select id from public.events where slug = 'surabaya-marathon-2026'), '5K Fun Run', 150000, 2000, 1430, 0, 'Jersey + medali finisher', 0),
  ('33333333-3333-4333-8333-000000000011', (select id from public.events where slug = 'surabaya-marathon-2026'), 'Full Marathon', 650000, 600, 412, 0, 'Cut-off 7 jam, jersey premium', 1),
  ('33333333-3333-4333-8333-000000000012', (select id from public.events where slug = 'bali-digital-nomad-meetup'), 'Regular', 75000, 250, 131, 0, 'Termasuk 1 minuman', 0)
on conflict (event_id, name) do nothing;

insert into public.products (id, org_id, name, category, price, stock, reserved, emoji, description, active, sort)
values
  ('44444444-4444-4444-8444-000000000001', (select id from public.organizations where slug = 'aktifkoding'), 'Kaos Jakarta Tech Summit 2026', 'Merchandise', 199000, 340, 0, '👕', 'Cotton combed 24s, sablon DTF premium.', true, 0),
  ('44444444-4444-4444-8444-000000000002', (select id from public.organizations where slug = 'aktifkoding'), 'Lanyard + ID Card Holder', 'Aksesoris', 45000, 1200, 0, '🪪', 'Untuk semua event AktifKoding.', true, 1),
  ('44444444-4444-4444-8444-000000000003', (select id from public.organizations where slug = 'nusalive'), 'Tumbler Nusantara Fest', 'Merchandise', 175000, 210, 0, '🥤', 'Stainless 500ml, tahan panas 8 jam.', true, 2),
  ('44444444-4444-4444-8444-000000000004', (select id from public.organizations where slug = 'aktifkoding'), 'Merch Pack Early Supporter', 'Paket', 349000, 75, 0, '🎁', 'Kaos + tumbler + stiker pack edisi terbatas.', true, 3),
  ('44444444-4444-4444-8444-000000000005', (select id from public.organizations where slug = 'aktifkoding'), 'Buku: Jago Next.js Produksi', 'Digital', 129000, 9999, 0, '📘', 'E-book 280 halaman + repo contoh.', true, 4),
  ('44444444-4444-4444-8444-000000000006', (select id from public.organizations where slug = 'runid'), 'Hoodie RunID Marathon', 'Merchandise', 299000, 160, 0, '🧥', 'Fleece hangat untuk pagi hari.', true, 5)
on conflict (id) do nothing;

insert into public.coupons (code, kind, value, max_discount, active, max_redemptions, redemptions)
values
  ('HEMAT10', 'percent', 10, 100000, true, null, 0),
  ('WELCOME50', 'fixed', 50000, null, true, 500, 0)
on conflict (code) do nothing;

notify pgrst, 'reload schema';

commit;
