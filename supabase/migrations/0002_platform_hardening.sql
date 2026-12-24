-- ============================================================================
-- 0002_platform_hardening.sql  —  multi-tenant schema, RLS and atomic RPCs
-- ----------------------------------------------------------------------------
-- Apply ONCE, AFTER 0001_init.sql, on a fresh Supabase project (PostgreSQL 15+).
-- Everything runs in one transaction: if any statement fails, nothing is applied.
--
-- Conventions
--   * Money is integer rupiah (bigint). No floats, no numeric cents.
--   * ids are uuid default gen_random_uuid(); timestamps are timestamptz default now().
--   * Every table in this file has RLS enabled. Policies target `authenticated`
--     (and `anon` only for public catalog reads) so RLS is never bypassed by accident.
--   * Supabase's `service_role` has BYPASSRLS. It is used ONLY server-side (route
--     handlers, webhooks, cron workers). The service_role key must never reach the
--     browser. Webhooks and cron jobs therefore run as service_role and can write
--     `webhook_events`, `outbox`, `ledger`, etc. without any client policy.
--   * Stock/money/refund RPCs in this file are EXECUTE-granted to `service_role`
--     only: the trusted server authenticates the caller first and then calls them.
--     RLS helpers (app_*) are granted to `authenticated`; they only answer questions
--     about the calling JWT (auth.uid()).
--   * 0001 draft objects: `reserve_ticket` is dropped. `orders` and `tickets` are
--     upgraded in place (no rows are deleted). The superseded single-tenant tables
--     `ticket_inventory`, `payment_transactions` and `payment_webhook_events` are
--     left untouched with RLS on and NO policies, i.e. service_role only.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 0. Retire the 0001 draft reservation function (0-arg-order, single-tenant stock)
-- ----------------------------------------------------------------------------
drop function if exists public.reserve_ticket(uuid, int);

-- ----------------------------------------------------------------------------
-- 1. Tables (dependency order)
-- ----------------------------------------------------------------------------

-- Profiles mirror auth.users 1:1. Rows are created by the server (service_role) after
-- signup / first login; `is_platform_admin` is guarded by trigger + column grants.
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  name text not null,
  is_platform_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  status text not null default 'active' check (status in ('active', 'suspended')),
  fee_bps int not null default 500 check (fee_bps between 0 and 3000),
  created_at timestamptz not null default now()
);

create table if not exists public.org_members (
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('owner', 'staff')),
  permissions jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  slug text not null unique,
  title text not null,
  category text not null,
  city text not null,
  venue text not null,
  starts_at timestamptz not null,
  description text not null default '',
  emoji text not null default '🎫',
  color text not null default 'from-indigo-600 to-fuchsia-600',
  status text not null default 'published' check (status in ('draft', 'published', 'cancelled')),
  created_at timestamptz not null default now()
);

create table if not exists public.ticket_types (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  name text not null,
  price bigint not null check (price >= 0),
  quota int not null check (quota >= 0),
  sold int not null default 0 check (sold >= 0),
  reserved int not null default 0 check (reserved >= 0),
  description text not null default '',
  sort int not null default 0,
  unique (event_id, name),
  constraint ticket_types_sold_reserved_quota_check check (sold + reserved <= quota)
);

create table if not exists public.event_staff (
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  permissions jsonb not null default '["checkin.validate"]'::jsonb,
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  name text not null,
  category text not null,
  price bigint not null check (price >= 0),
  stock int not null default 0 check (stock >= 0),
  reserved int not null default 0 check (reserved >= 0),
  emoji text not null default '📦',
  description text not null default '',
  active boolean not null default true,
  sort int not null default 0,
  constraint products_stock_reserved_check check (stock >= reserved)
);

-- orders: 0001 already created a single-tenant draft of this table. `create table if not
-- exists` is a no-op there and the ALTER/DO block right below upgrades the old table in
-- place (adds new columns, converts numeric money to bigint, drops the global idempotency
-- uniqueness, relaxes the legacy NOT NULLs) without deleting any row.
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id),
  email text not null,
  name text not null,
  status text not null default 'pending' check (status in
    ('pending', 'awaiting_payment', 'paid', 'processing', 'partially_fulfilled', 'completed',
     'cancelled', 'expired', 'refund_pending', 'partially_refunded', 'refunded', 'failed')),
  subtotal bigint not null default 0 check (subtotal >= 0),
  discount bigint not null default 0 check (discount >= 0),
  platform_fee bigint not null default 0 check (platform_fee >= 0),
  total bigint not null default 0 check (total >= 0),
  currency text not null default 'IDR',
  coupon_code text,
  idempotency_key text not null,
  provider text,
  provider_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  paid_at timestamptz,
  expires_at timestamptz,
  constraint orders_user_idempotency_key unique (user_id, idempotency_key),
  constraint orders_money_check check (subtotal >= 0 and discount >= 0 and platform_fee >= 0 and total >= 0)
);

alter table public.orders add column if not exists user_id uuid;
alter table public.orders add column if not exists email text;
alter table public.orders add column if not exists name text;
alter table public.orders add column if not exists currency text not null default 'IDR';
alter table public.orders add column if not exists coupon_code text;
alter table public.orders add column if not exists provider text;
alter table public.orders add column if not exists provider_ref text;
alter table public.orders add column if not exists updated_at timestamptz not null default now();
alter table public.orders add column if not exists paid_at timestamptz;
alter table public.orders add column if not exists expires_at timestamptz;

do $$
declare
  r record;
begin
  -- Money: numeric(19,0) -> bigint (still whole rupiah, never fractional).
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'orders' and column_name = 'subtotal' and data_type = 'numeric'
  ) then
    alter table public.orders
      alter column subtotal type bigint using subtotal::bigint,
      alter column discount type bigint using discount::bigint,
      alter column platform_fee type bigint using platform_fee::bigint,
      alter column total type bigint using total::bigint;
  end if;

  -- Legacy 0001 columns (organizer_id, customer_id): keep column + data, stop blocking inserts.
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'orders' and column_name = 'organizer_id' and is_nullable = 'NO'
  ) then
    alter table public.orders alter column organizer_id drop not null;
  end if;

  -- 0001 had UNIQUE(idempotency_key) globally; idempotency is now per user: (user_id, idempotency_key).
  for r in
    select c.conname
      from pg_constraint c
     where c.conrelid = 'public.orders'::regclass
       and c.contype = 'u'
       and (
         select array_agg(a.attname::text order by a.attname)
           from unnest(c.conkey) k
           join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k
       ) = array['idempotency_key']
  loop
    execute format('alter table public.orders drop constraint %I', r.conname);
  end loop;

  if not exists (
    select 1 from pg_constraint c
     where c.conrelid = 'public.orders'::regclass and c.contype = 'u'
       and (
         select array_agg(a.attname::text order by a.attname)
           from unnest(c.conkey) k
           join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k
       ) = array['idempotency_key', 'user_id']
  ) then
    alter table public.orders add constraint orders_user_idempotency_key unique (user_id, idempotency_key);
  end if;

  if not exists (select 1 from pg_constraint where conrelid = 'public.orders'::regclass and conname = 'orders_user_id_fkey') then
    alter table public.orders add constraint orders_user_id_fkey foreign key (user_id) references public.profiles (id);
  end if;

  if not exists (select 1 from pg_constraint where conrelid = 'public.orders'::regclass and conname = 'orders_status_check') then
    alter table public.orders add constraint orders_status_check check (status in
      ('pending', 'awaiting_payment', 'paid', 'processing', 'partially_fulfilled', 'completed',
       'cancelled', 'expired', 'refund_pending', 'partially_refunded', 'refunded', 'failed'));
  end if;

  if not exists (select 1 from pg_constraint where conrelid = 'public.orders'::regclass and conname = 'orders_money_check') then
    alter table public.orders add constraint orders_money_check
      check (subtotal >= 0 and discount >= 0 and platform_fee >= 0 and total >= 0);
  end if;

  -- Tighten to NOT NULL where the existing data allows it (fresh 0001 table: always).
  if not exists (select 1 from public.orders where user_id is null) then
    alter table public.orders alter column user_id set not null;
  end if;
  if not exists (select 1 from public.orders where email is null) then
    alter table public.orders alter column email set not null;
  end if;
  if not exists (select 1 from public.orders where name is null) then
    alter table public.orders alter column name set not null;
  end if;
end $$;

-- Order line snapshots. For kind='ticket', ref_id is ticket_types.id::text and event_id is set;
-- for kind='product', ref_id is products.id::text and event_id is null. That is why ref_id is
-- text (the app's domain type) — the RPCs cast it back to uuid when touching inventory.
create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  kind text not null check (kind in ('ticket', 'product')),
  ref_id text not null,
  org_id uuid not null,
  event_id uuid,
  name text not null,
  unit_price bigint not null check (unit_price >= 0),
  qty int not null check (qty > 0),
  line_total bigint not null check (line_total >= 0)
);

-- Stock holds. A 'held' row is converted to 'consumed' by confirm_order_paid or flipped to
-- 'released' by release_reservations / expire_stale_orders — exactly once.
create table if not exists public.reservations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  kind text not null check (kind in ('ticket', 'product')),
  ref_id text not null,
  qty int not null check (qty > 0),
  status text not null default 'held' check (status in ('held', 'consumed', 'released')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id),
  provider text not null check (provider in ('manual', 'midtrans', 'xendit', 'free')),
  provider_ref text not null,
  amount bigint not null check (amount >= 0),
  currency text not null default 'IDR',
  status text not null default 'pending' check (status in
    ('pending', 'paid', 'expired', 'failed', 'refunded', 'partially_refunded', 'late_paid')),
  instructions text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_ref)
);

-- Raw provider callbacks. Service-role only (RLS on, zero policies): webhooks are verified and
-- deduplicated server-side, then inserted here. UNIQUE(provider, event_id) makes the insert a
-- natural idempotency guard: ON CONFLICT DO NOTHING tells the handler "already processed".
create table if not exists public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_id text not null,
  order_id text,
  outcome text not null,
  payload jsonb not null default '{}'::jsonb,
  received_at timestamptz not null default now(),
  unique (provider, event_id)
);

-- tickets: 0001 created a reduced version of this table. On a database that already has it,
-- the ADD COLUMN statements below extend it in place; no row is deleted.
create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id),
  order_item_id uuid,
  event_id uuid not null,
  ticket_type_id uuid,
  holder_name text,
  token_hash text not null unique,
  status text not null default 'valid' check (status in ('valid', 'checked_in', 'refunded', 'cancelled')),
  issued_at timestamptz not null default now(),
  checked_in_at timestamptz,
  checked_in_by uuid,
  checked_in_event_id uuid
);

alter table public.tickets add column if not exists order_item_id uuid;
alter table public.tickets add column if not exists ticket_type_id uuid;
alter table public.tickets add column if not exists holder_name text;
alter table public.tickets add column if not exists status text not null default 'valid';
alter table public.tickets add column if not exists issued_at timestamptz not null default now();
alter table public.tickets add column if not exists checked_in_by uuid;
alter table public.tickets add column if not exists checked_in_event_id uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.tickets'::regclass and conname = 'tickets_status_check') then
    alter table public.tickets add constraint tickets_status_check
      check (status in ('valid', 'checked_in', 'refunded', 'cancelled'));
  end if;
end $$;

create table if not exists public.refunds (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id),
  requested_by uuid not null references public.profiles (id),
  reason text not null default '',
  amount bigint not null check (amount >= 0),
  status text not null default 'requested' check (status in
    ('requested', 'approved', 'rejected', 'processing', 'succeeded', 'failed')),
  reviewed_by uuid references public.profiles (id) on delete set null,
  provider_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Append-only double-entry style ledger. amount is signed: positive = credit to the org,
-- negative = debit (e.g. platform_fee is stored negative, refund reverses sale negatively).
-- No client write policy, and an UPDATE/DELETE trigger blocks even service_role. Correct a
-- mistake with a compensating 'adjustment' row, never by editing history.
create table if not exists public.ledger (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  order_id uuid not null references public.orders (id),
  kind text not null check (kind in ('sale', 'platform_fee', 'refund', 'refund_fee_return', 'adjustment')),
  amount bigint not null,
  currency text not null default 'IDR',
  memo text not null default '',
  created_at timestamptz not null default now()
);

-- Append-only audit trail. actor_user_id deliberately has no FK so history survives user deletion.
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid,
  actor_role text,
  action text not null,
  target_type text,
  target_id text,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Transactional outbox for notifications / side effects. Rows are written by service_role
-- (server or SECURITY DEFINER RPCs) and drained by a service_role cron worker.
create table if not exists public.outbox (
  id uuid primary key default gen_random_uuid(),
  topic text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  attempts int not null default 0 check (attempts >= 0),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

-- Codes are stored upper-case (the app upper-cases input before lookup).
create table if not exists public.coupons (
  code text primary key,
  kind text not null check (kind in ('percent', 'fixed')),
  value int not null check (value >= 0),
  max_discount int check (max_discount is null or max_discount >= 0),
  active boolean not null default true,
  max_redemptions int check (max_redemptions is null or max_redemptions >= 0),
  redemptions int not null default 0 check (redemptions >= 0),
  expires_at timestamptz
);

-- ----------------------------------------------------------------------------
-- 2. Indexes
-- ----------------------------------------------------------------------------
create index if not exists idx_orders_user_created on public.orders (user_id, created_at desc);
create index if not exists idx_orders_status_expires on public.orders (status, expires_at);
create index if not exists idx_orders_provider_ref on public.orders (provider_ref);

create index if not exists idx_org_members_user on public.org_members (user_id);
create index if not exists idx_events_org on public.events (org_id);
create index if not exists idx_events_status_starts on public.events (status, starts_at);
create index if not exists idx_ticket_types_event on public.ticket_types (event_id);
create index if not exists idx_event_staff_user on public.event_staff (user_id);
create index if not exists idx_products_org on public.products (org_id);

create index if not exists idx_order_items_order on public.order_items (order_id);
create index if not exists idx_order_items_org on public.order_items (org_id);

create index if not exists idx_reservations_order on public.reservations (order_id, status);
create index if not exists idx_reservations_status_expires on public.reservations (status, expires_at);

create index if not exists idx_payments_order on public.payments (order_id);

create index if not exists idx_webhook_events_received on public.webhook_events (received_at desc);
create index if not exists idx_webhook_events_order on public.webhook_events (order_id);

create index if not exists idx_tickets_order on public.tickets (order_id);
create index if not exists idx_tickets_event on public.tickets (event_id);

create index if not exists idx_refunds_order on public.refunds (order_id);
create index if not exists idx_refunds_status on public.refunds (status);

create index if not exists idx_ledger_org on public.ledger (org_id);
create index if not exists idx_ledger_order on public.ledger (order_id);

create index if not exists idx_audit_logs_target on public.audit_logs (target_type, target_id);
create index if not exists idx_audit_logs_created on public.audit_logs (created_at desc);

create index if not exists idx_outbox_status on public.outbox (status, created_at);

-- ----------------------------------------------------------------------------
-- 3. Trigger functions
-- ----------------------------------------------------------------------------

-- Keep updated_at honest on every UPDATE, whoever issues it.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trg_orders_set_updated_at on public.orders;
create trigger trg_orders_set_updated_at
  before update on public.orders
  for each row execute function public.set_updated_at();

drop trigger if exists trg_payments_set_updated_at on public.payments;
create trigger trg_payments_set_updated_at
  before update on public.payments
  for each row execute function public.set_updated_at();

drop trigger if exists trg_refunds_set_updated_at on public.refunds;
create trigger trg_refunds_set_updated_at
  before update on public.refunds
  for each row execute function public.set_updated_at();

-- Defence in depth for profiles.is_platform_admin. The primary guard is the column-level
-- privilege `grant update (name, email) on profiles to authenticated`; this trigger also
-- covers table-level UPDATE grants and blocks changing a profile's primary key.
-- SECURITY INVOKER on purpose: `current_user` must be the role issuing the UPDATE.
create or replace function public.guard_profiles_privileged_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.id is distinct from old.id then
    raise exception 'PROFILE_ID_IMMUTABLE: profiles.id cannot be changed' using errcode = '42501';
  end if;
  if new.is_platform_admin is distinct from old.is_platform_admin
     and current_user not in ('postgres', 'service_role', 'supabase_admin')
     and not public.app_is_platform_admin() then
    raise exception 'FORBIDDEN: only the service role or a platform admin may change is_platform_admin' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists trg_profiles_guard on public.profiles;
create trigger trg_profiles_guard
  before update on public.profiles
  for each row execute function public.guard_profiles_privileged_columns();

-- An organization can never lose its last owner: the owner row may not be demoted or deleted
-- (and therefore not leave the org) while no other owner remains. Deleting the organization
-- itself still works because the parent row is already gone when the FK cascade fires.
create or replace function public.guard_last_org_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_other_owners int;
begin
  if tg_op = 'UPDATE' then
    if new.org_id is distinct from old.org_id or new.user_id is distinct from old.user_id then
      raise exception 'ORG_MEMBER_KEY_IMMUTABLE: move memberships by deleting and re-inserting them'
        using errcode = '23514';
    end if;
    if old.role = 'owner' and new.role is distinct from 'owner' then
      select count(*) into v_other_owners
        from public.org_members m
       where m.org_id = old.org_id and m.role = 'owner' and m.user_id <> old.user_id;
      if v_other_owners = 0 then
        raise exception 'LAST_OWNER: organization % must keep at least one owner', old.org_id
          using errcode = '23514';
      end if;
    end if;
    return new;
  elsif tg_op = 'DELETE' then
    if old.role = 'owner'
       and exists (select 1 from public.organizations o where o.id = old.org_id) then
      select count(*) into v_other_owners
        from public.org_members m
       where m.org_id = old.org_id and m.role = 'owner' and m.user_id <> old.user_id;
      if v_other_owners = 0 then
        raise exception 'LAST_OWNER: organization % must keep at least one owner', old.org_id
          using errcode = '23514';
      end if;
    end if;
    return old;
  end if;
  return null;
end $$;

drop trigger if exists trg_org_members_guard_last_owner on public.org_members;
create trigger trg_org_members_guard_last_owner
  before update or delete on public.org_members
  for each row execute function public.guard_last_org_owner();

-- Append-only enforcement for ledger and audit_logs (RLS alone would not stop service_role).
-- TRUNCATE is not blocked by row triggers; this is a guard against accidental mutations, not
-- a defence against a superuser. Maintenance that really must rewrite history can disable the
-- trigger explicitly (ALTER TABLE ... DISABLE TRIGGER ...).
create or replace function public.app_forbid_mutation()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception 'APPEND_ONLY: % cannot be %; insert a compensating row instead', tg_table_name, lower(tg_op)
    using errcode = '42501';
end $$;

drop trigger if exists trg_ledger_append_only on public.ledger;
create trigger trg_ledger_append_only
  before update or delete on public.ledger
  for each row execute function public.app_forbid_mutation();

drop trigger if exists trg_audit_logs_append_only on public.audit_logs;
create trigger trg_audit_logs_append_only
  before update or delete on public.audit_logs
  for each row execute function public.app_forbid_mutation();

-- Largest-remainder split of an integer amount across weights, so shares always add up to
-- p_total exactly (no lost or invented rupiah). Mirrors allocate() in src/lib/core.ts:
-- floor each exact share, then hand the leftover units to the largest fractional parts
-- (ties go to the lower index). Internal helper for confirm_order_paid.
create or replace function public.app_allocate_amount(p_total bigint, p_weights bigint[])
returns bigint[]
language plpgsql
immutable
set search_path = public
as $$
declare
  v_n int := coalesce(array_length(p_weights, 1), 0);
  v_sum numeric := 0;
  v_shares bigint[];
  v_frac numeric[];
  v_raw numeric;
  v_sum_shares bigint := 0;
  v_left bigint;
  v_pick int;
  i int;
begin
  if v_n = 0 then
    return '{}'::bigint[];
  end if;
  v_shares := array_fill(0::bigint, array[v_n]);
  if p_total is null or p_total = 0 then
    return v_shares;
  end if;
  select coalesce(sum(greatest(coalesce(w, 0), 0)), 0) into v_sum from unnest(p_weights) as u(w);
  if v_sum = 0 then
    return v_shares;
  end if;
  v_frac := array_fill(0::numeric, array[v_n]);
  for i in 1 .. v_n loop
    v_raw := (p_total::numeric * greatest(coalesce(p_weights[i], 0), 0)::numeric) / v_sum;
    v_shares[i] := floor(v_raw)::bigint;
    v_frac[i] := v_raw - floor(v_raw);
    v_sum_shares := v_sum_shares + v_shares[i];
  end loop;
  v_left := p_total - v_sum_shares;
  -- v_left < number of positive weights; each slot receives at most one extra unit.
  while v_left > 0 loop
    v_pick := null;
    for i in 1 .. v_n loop
      if v_frac[i] >= 0 and (v_pick is null or v_frac[i] > v_frac[v_pick]) then
        v_pick := i;
      end if;
    end loop;
    exit when v_pick is null;
    v_shares[v_pick] := v_shares[v_pick] + 1;
    v_frac[v_pick] := -1;
    v_left := v_left - 1;
  end loop;
  return v_shares;
end $$;

-- ----------------------------------------------------------------------------
-- 4. RLS helper functions (SECURITY DEFINER so policies can read membership tables
--    without recursing into the policies being evaluated). None of them takes a user
--    id: they always answer for auth.uid(), i.e. the caller of the current request.
-- ----------------------------------------------------------------------------

create or replace function public.app_is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select p.is_platform_admin from public.profiles p where p.id = auth.uid()), false);
$$;

create or replace function public.app_org_role(org uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select m.role
    from public.org_members m
   where m.org_id = org and m.user_id = auth.uid()
   limit 1;
$$;

-- Internal: maps an event to its owning organization (used by ticket_types / event_staff policies).
create or replace function public.app_event_org_id(ev uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select e.org_id from public.events e where e.id = ev;
$$;

-- Platform admin: always true. Owner: always true. Staff: true only when their permission
-- array contains `perm` (jsonb `?` matches array elements and object keys).
create or replace function public.app_has_org_perm(org uuid, perm text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when org is null or perm is null then false
    when public.app_is_platform_admin() then true
    else exists (
      select 1
        from public.org_members m
       where m.org_id = org
         and m.user_id = auth.uid()
         and (m.role = 'owner' or (m.role = 'staff' and m.permissions ? perm))
    )
  end;
$$;

-- Who may scan tickets for an event: platform admin; owner of the event's organization;
-- event_staff assigned to the event with 'checkin.validate'; org staff with 'checkin.validate'.
create or replace function public.app_can_checkin_event(ev uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when ev is null then false
    when public.app_is_platform_admin() then true
    else exists (
      select 1
        from public.events e
       where e.id = ev
         and (
           exists (
             select 1 from public.org_members m
              where m.org_id = e.org_id and m.user_id = auth.uid() and m.role = 'owner'
           )
           or exists (
             select 1 from public.event_staff es
              where es.event_id = e.id and es.user_id = auth.uid()
                and es.permissions ? 'checkin.validate'
           )
           or exists (
             select 1 from public.org_members m
              where m.org_id = e.org_id and m.user_id = auth.uid() and m.role = 'staff'
                and m.permissions ? 'checkin.validate'
           )
         )
    )
  end;
$$;

-- Who may see an order and its children: the buyer; a platform admin; an owner of any
-- organization that has a line item in the order; staff of such an organization holding
-- 'attendees.read' or 'reports.read'.
create or replace function public.app_handles_order(ord uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when ord is null then false
    when exists (
      select 1 from public.orders o where o.id = ord and o.user_id = auth.uid()
    ) then true
    when public.app_is_platform_admin() then true
    else exists (
      select 1
        from public.order_items oi
        join public.org_members m
          on m.org_id = oi.org_id and m.user_id = auth.uid()
       where oi.order_id = ord
         and (
           m.role = 'owner'
           or (m.role = 'staff' and (m.permissions ? 'attendees.read' or m.permissions ? 'reports.read'))
         )
    )
  end;
$$;

-- Trigger functions and internal helpers are not callable through the API.
revoke all on function public.set_updated_at() from public, anon, authenticated, service_role;
revoke all on function public.guard_profiles_privileged_columns() from public, anon, authenticated, service_role;
revoke all on function public.guard_last_org_owner() from public, anon, authenticated, service_role;
revoke all on function public.app_forbid_mutation() from public, anon, authenticated, service_role;
revoke all on function public.app_allocate_amount(bigint, bigint[]) from public, anon, authenticated, service_role;

-- RLS helpers must be executable by the roles whose policies call them. They are read-only
-- and only describe the caller's own JWT, so `authenticated` may execute them; `anon` never
-- reaches them (public catalog policies do not call any function).
revoke all on function public.app_is_platform_admin() from public, anon, authenticated, service_role;
revoke all on function public.app_org_role(uuid) from public, anon, authenticated, service_role;
revoke all on function public.app_event_org_id(uuid) from public, anon, authenticated, service_role;
revoke all on function public.app_has_org_perm(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.app_can_checkin_event(uuid) from public, anon, authenticated, service_role;
revoke all on function public.app_handles_order(uuid) from public, anon, authenticated, service_role;

grant execute on function public.app_is_platform_admin() to authenticated, service_role;
grant execute on function public.app_org_role(uuid) to authenticated, service_role;
grant execute on function public.app_event_org_id(uuid) to authenticated, service_role;
grant execute on function public.app_has_org_perm(uuid, text) to authenticated, service_role;
grant execute on function public.app_can_checkin_event(uuid) to authenticated, service_role;
grant execute on function public.app_handles_order(uuid) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. Row Level Security
--    Every table gets RLS enabled. Policies are permissive and OR'ed together.
--    `service_role` bypasses RLS entirely (Supabase default) and is never granted
--    to browser clients.
-- ----------------------------------------------------------------------------

alter table public.profiles        enable row level security;
alter table public.organizations   enable row level security;
alter table public.org_members     enable row level security;
alter table public.events          enable row level security;
alter table public.ticket_types    enable row level security;
alter table public.event_staff     enable row level security;
alter table public.products        enable row level security;
alter table public.orders          enable row level security;
alter table public.order_items     enable row level security;
alter table public.reservations    enable row level security;
alter table public.payments        enable row level security;
alter table public.webhook_events  enable row level security;
alter table public.tickets         enable row level security;
alter table public.refunds         enable row level security;
alter table public.ledger          enable row level security;
alter table public.audit_logs      enable row level security;
alter table public.outbox          enable row level security;
alter table public.coupons         enable row level security;

-- 0001 tables that are kept for their data only: RLS on, no policies at all.
alter table public.ticket_inventory        enable row level security;
alter table public.payment_transactions    enable row level security;
alter table public.payment_webhook_events  enable row level security;

-- 5.1 profiles ---------------------------------------------------------------
drop policy if exists profiles_select_self_or_admin on public.profiles;
create policy profiles_select_self_or_admin on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or public.app_is_platform_admin());

-- Own row only; no INSERT / DELETE policy (rows are created by service_role after signup).
-- is_platform_admin cannot be changed here: `authenticated` only has column UPDATE privilege
-- on (name, email), and trg_profiles_guard rejects any change to the flag.
drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- 5.2 organizations -----------------------------------------------------------
drop policy if exists organizations_select_member_or_admin on public.organizations;
create policy organizations_select_member_or_admin on public.organizations
  for select to authenticated
  using (public.app_org_role(id) is not null or public.app_is_platform_admin());

-- Organizer signup goes through create_organization() (SECURITY DEFINER) because the
-- creator is not yet a member; direct inserts are for platform admins only.
drop policy if exists organizations_insert_platform_admin on public.organizations;
create policy organizations_insert_platform_admin on public.organizations
  for insert to authenticated
  with check (public.app_is_platform_admin());

drop policy if exists organizations_update_owner_or_admin on public.organizations;
create policy organizations_update_owner_or_admin on public.organizations
  for update to authenticated
  using (public.app_is_platform_admin() or public.app_org_role(id) = 'owner')
  with check (public.app_is_platform_admin() or public.app_org_role(id) = 'owner');

-- 5.3 org_members -------------------------------------------------------------
-- Platform admin: every row. Owner: every row of their organization. Everybody else: own row.
drop policy if exists org_members_select on public.org_members;
create policy org_members_select on public.org_members
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.app_is_platform_admin()
    or public.app_org_role(org_id) = 'owner'
  );

drop policy if exists org_members_insert on public.org_members;
create policy org_members_insert on public.org_members
  for insert to authenticated
  with check (public.app_is_platform_admin() or public.app_org_role(org_id) = 'owner');

drop policy if exists org_members_update on public.org_members;
create policy org_members_update on public.org_members
  for update to authenticated
  using (public.app_is_platform_admin() or public.app_org_role(org_id) = 'owner')
  with check (public.app_is_platform_admin() or public.app_org_role(org_id) = 'owner');

drop policy if exists org_members_delete on public.org_members;
create policy org_members_delete on public.org_members
  for delete to authenticated
  using (public.app_is_platform_admin() or public.app_org_role(org_id) = 'owner');

-- Trigger trg_org_members_guard_last_owner blocks demoting/removing the last owner.
-- There is no org_members column that could grant platform admin; that flag lives on
-- profiles.is_platform_admin and is protected separately.

-- 5.4 events ------------------------------------------------------------------
drop policy if exists events_select_public on public.events;
create policy events_select_public on public.events
  for select to anon, authenticated
  using (status = 'published');

drop policy if exists events_select_member on public.events;
create policy events_select_member on public.events
  for select to authenticated
  using (public.app_is_platform_admin() or public.app_org_role(org_id) is not null);

drop policy if exists events_insert_manage on public.events;
create policy events_insert_manage on public.events
  for insert to authenticated
  with check (public.app_is_platform_admin() or public.app_has_org_perm(org_id, 'events.manage'));

drop policy if exists events_update_manage on public.events;
create policy events_update_manage on public.events
  for update to authenticated
  using (public.app_is_platform_admin() or public.app_has_org_perm(org_id, 'events.manage'))
  with check (public.app_is_platform_admin() or public.app_has_org_perm(org_id, 'events.manage'));

drop policy if exists events_delete_manage on public.events;
create policy events_delete_manage on public.events
  for delete to authenticated
  using (public.app_is_platform_admin() or public.app_has_org_perm(org_id, 'events.manage'));

-- 5.5 ticket_types ------------------------------------------------------------
-- Public sees ticket types only while the parent event is published (the EXISTS runs under
-- the caller's privileges, so events RLS applies on top of the explicit status predicate).
drop policy if exists ticket_types_select_public on public.ticket_types;
create policy ticket_types_select_public on public.ticket_types
  for select to anon, authenticated
  using (
    exists (
      select 1 from public.events e
       where e.id = ticket_types.event_id and e.status = 'published'
    )
  );

drop policy if exists ticket_types_select_member on public.ticket_types;
create policy ticket_types_select_member on public.ticket_types
  for select to authenticated
  using (
    public.app_is_platform_admin()
    or public.app_org_role(public.app_event_org_id(ticket_types.event_id)) is not null
  );

drop policy if exists ticket_types_insert_manage on public.ticket_types;
create policy ticket_types_insert_manage on public.ticket_types
  for insert to authenticated
  with check (
    public.app_is_platform_admin()
    or public.app_has_org_perm(public.app_event_org_id(ticket_types.event_id), 'events.manage')
  );

drop policy if exists ticket_types_update_manage on public.ticket_types;
create policy ticket_types_update_manage on public.ticket_types
  for update to authenticated
  using (
    public.app_is_platform_admin()
    or public.app_has_org_perm(public.app_event_org_id(ticket_types.event_id), 'events.manage')
  )
  with check (
    public.app_is_platform_admin()
    or public.app_has_org_perm(public.app_event_org_id(ticket_types.event_id), 'events.manage')
  );

drop policy if exists ticket_types_delete_manage on public.ticket_types;
create policy ticket_types_delete_manage on public.ticket_types
  for delete to authenticated
  using (
    public.app_is_platform_admin()
    or public.app_has_org_perm(public.app_event_org_id(ticket_types.event_id), 'events.manage')
  );

-- 5.6 event_staff -------------------------------------------------------------
-- Check-in volunteers see their own assignment so the scanner UI can list their events.
drop policy if exists event_staff_select on public.event_staff;
create policy event_staff_select on public.event_staff
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.app_is_platform_admin()
    or public.app_org_role(public.app_event_org_id(event_staff.event_id)) = 'owner'
  );

drop policy if exists event_staff_insert_owner on public.event_staff;
create policy event_staff_insert_owner on public.event_staff
  for insert to authenticated
  with check (
    public.app_is_platform_admin()
    or public.app_org_role(public.app_event_org_id(event_staff.event_id)) = 'owner'
  );

drop policy if exists event_staff_update_owner on public.event_staff;
create policy event_staff_update_owner on public.event_staff
  for update to authenticated
  using (
    public.app_is_platform_admin()
    or public.app_org_role(public.app_event_org_id(event_staff.event_id)) = 'owner'
  )
  with check (
    public.app_is_platform_admin()
    or public.app_org_role(public.app_event_org_id(event_staff.event_id)) = 'owner'
  );

drop policy if exists event_staff_delete_owner on public.event_staff;
create policy event_staff_delete_owner on public.event_staff
  for delete to authenticated
  using (
    public.app_is_platform_admin()
    or public.app_org_role(public.app_event_org_id(event_staff.event_id)) = 'owner'
  );

-- 5.7 products ----------------------------------------------------------------
drop policy if exists products_select_public on public.products;
create policy products_select_public on public.products
  for select to anon, authenticated
  using (active);

drop policy if exists products_select_member on public.products;
create policy products_select_member on public.products
  for select to authenticated
  using (public.app_is_platform_admin() or public.app_org_role(org_id) is not null);

drop policy if exists products_insert_manage on public.products;
create policy products_insert_manage on public.products
  for insert to authenticated
  with check (public.app_is_platform_admin() or public.app_has_org_perm(org_id, 'catalog.manage'));

drop policy if exists products_update_manage on public.products;
create policy products_update_manage on public.products
  for update to authenticated
  using (public.app_is_platform_admin() or public.app_has_org_perm(org_id, 'catalog.manage'))
  with check (public.app_is_platform_admin() or public.app_has_org_perm(org_id, 'catalog.manage'));

drop policy if exists products_delete_manage on public.products;
create policy products_delete_manage on public.products
  for delete to authenticated
  using (public.app_is_platform_admin() or public.app_has_org_perm(org_id, 'catalog.manage'));

-- 5.8 orders ------------------------------------------------------------------
-- SELECT: buyer, platform admin, or org staff handling a line item of the order.
drop policy if exists orders_select_handled on public.orders;
create policy orders_select_handled on public.orders
  for select to authenticated
  using (public.app_handles_order(id));

-- INSERT: only for yourself and only in a pre-payment state. Money, fees, status paid,
-- paid_at, provider refs etc. are set exclusively by the service-role RPCs below.
drop policy if exists orders_insert_own on public.orders;
create policy orders_insert_own on public.orders
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and status in ('pending', 'awaiting_payment')
    and paid_at is null
  );

-- No UPDATE and no DELETE policy on purpose: every state transition goes through
-- confirm_order_paid / expire_stale_orders / refund RPCs (service_role).

-- 5.9 order_items, reservations, payments, refunds -----------------------------
-- Read-only for clients. Rows are attributable to an order and visible only to callers
-- that `app_handles_order(order_id)` (buyer, platform admin, owning org owner, or org
-- staff holding attendees.read / reports.read).
drop policy if exists order_items_select_handled on public.order_items;
create policy order_items_select_handled on public.order_items
  for select to authenticated
  using (public.app_handles_order(order_id));

drop policy if exists reservations_select_handled on public.reservations;
create policy reservations_select_handled on public.reservations
  for select to authenticated
  using (public.app_handles_order(order_id));

drop policy if exists payments_select_handled on public.payments;
create policy payments_select_handled on public.payments
  for select to authenticated
  using (public.app_handles_order(order_id));

drop policy if exists refunds_select_handled on public.refunds;
create policy refunds_select_handled on public.refunds
  for select to authenticated
  using (public.app_handles_order(order_id));

-- 5.10 tickets ------------------------------------------------------------------
-- Buyers and org staff see tickets through their order; check-in staff see every ticket
-- of an event they are allowed to scan (app_can_checkin_event covers platform admin, org
-- owner, event_staff with checkin.validate, org staff with checkin.validate).
drop policy if exists tickets_select_handled_or_checkin on public.tickets;
create policy tickets_select_handled_or_checkin on public.tickets
  for select to authenticated
  using (public.app_handles_order(order_id) or public.app_can_checkin_event(event_id));

-- 5.11 ledger -------------------------------------------------------------------
-- Platform admin, or any member (owner/staff) of the organization that owns the entry.
-- SELECT only: no INSERT/UPDATE/DELETE policy for anyone; append-only trigger on top.
drop policy if exists ledger_select_org_member on public.ledger;
create policy ledger_select_org_member on public.ledger
  for select to authenticated
  using (public.app_is_platform_admin() or public.app_org_role(org_id) is not null);

-- 5.12 audit_logs ---------------------------------------------------------------
-- Platform admin SELECT only. Written by service_role / SECURITY DEFINER RPCs.
drop policy if exists audit_logs_select_platform_admin on public.audit_logs;
create policy audit_logs_select_platform_admin on public.audit_logs
  for select to authenticated
  using (public.app_is_platform_admin());

-- 5.13 webhook_events -------------------------------------------------------------
-- Intentionally NO policies: RLS is enabled and default-deny, so anon/authenticated see
-- and write nothing. Only service_role (server-side webhook handler) touches this table.

-- 5.14 outbox ---------------------------------------------------------------------
-- Platform admin SELECT only; writes happen through service_role (server / trigger RPCs).
drop policy if exists outbox_select_platform_admin on public.outbox;
create policy outbox_select_platform_admin on public.outbox
  for select to authenticated
  using (public.app_is_platform_admin());

-- 5.15 coupons --------------------------------------------------------------------
-- Active coupons are publicly readable so the checkout page can validate a code.
drop policy if exists coupons_select_public_active on public.coupons;
create policy coupons_select_public_active on public.coupons
  for select to anon, authenticated
  using (active);

-- Platform admins also see inactive/expired coupons. This policy is required for more than
-- convenience: on UPDATE, PostgreSQL re-checks the new row against the SELECT policies, so
-- without it a platform admin could never deactivate a coupon (the new row would no longer
-- be visible through coupons_select_public_active).
drop policy if exists coupons_select_platform_admin on public.coupons;
create policy coupons_select_platform_admin on public.coupons
  for select to authenticated
  using (public.app_is_platform_admin());

drop policy if exists coupons_insert_platform_admin on public.coupons;
create policy coupons_insert_platform_admin on public.coupons
  for insert to authenticated
  with check (public.app_is_platform_admin());

drop policy if exists coupons_update_platform_admin on public.coupons;
create policy coupons_update_platform_admin on public.coupons
  for update to authenticated
  using (public.app_is_platform_admin())
  with check (public.app_is_platform_admin());

drop policy if exists coupons_delete_platform_admin on public.coupons;
create policy coupons_delete_platform_admin on public.coupons
  for delete to authenticated
  using (public.app_is_platform_admin());

-- ----------------------------------------------------------------------------
-- 6. Table privileges (defence in depth on top of RLS)
-- ----------------------------------------------------------------------------
-- Supabase's default privileges grant ALL on new public tables to anon/authenticated/
-- service_role. RLS filters rows, but narrowing the grants means a policy mistake cannot
-- become an arbitrary write, and TRUNCATE (which ignores RLS) is not available to clients.

-- 6.1 anon: public catalog reads only (events, ticket types, products, active coupons)
revoke all on table
  public.profiles, public.organizations, public.org_members, public.events, public.ticket_types,
  public.event_staff, public.products, public.orders, public.order_items, public.reservations,
  public.payments, public.webhook_events, public.tickets, public.refunds, public.ledger,
  public.audit_logs, public.outbox, public.coupons
  from anon;
grant select on table public.events, public.ticket_types, public.products, public.coupons to anon;

-- 6.2 authenticated: read whatever RLS lets them see, write only where a write policy exists.
--   * tables without client write policies: strip INSERT/UPDATE/DELETE
revoke insert, update, delete on table
  public.order_items, public.reservations, public.payments, public.tickets, public.refunds,
  public.ledger, public.audit_logs, public.outbox
  from authenticated;

--   * tickets (and orders below) may already exist from 0001, where table privileges depend on
--     the project's default-privilege setup. Be explicit instead of relying on defaults.
revoke all on table public.tickets from authenticated;
grant select on table public.tickets to authenticated;

--   * webhook_events: no client access whatsoever
revoke all on table public.webhook_events from authenticated;

--   * orders: clients may read (RLS) and insert (RLS: own, pre-payment) only
revoke all on table public.orders from authenticated;
grant select, insert on table public.orders to authenticated;

--   * profiles: read own row (RLS); update only name/email. is_platform_admin is NOT in the
--     column grant, so `set is_platform_admin = true` fails with permission denied for
--     authenticated even before trg_profiles_guard is consulted.
revoke insert, update, delete on table public.profiles from authenticated;
grant update (name, email) on table public.profiles to authenticated;

-- 6.3 TRUNCATE ignores RLS: no client role may truncate (or alter FK/trigger metadata on)
--     any table in public. Covers the legacy 0001 tables as well.
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;

-- 6.4 0001 legacy tables are closed to client roles entirely (service_role / RPCs only)
revoke all on table public.ticket_inventory, public.payment_transactions, public.payment_webhook_events
  from anon, authenticated;

-- 6.5 service_role keeps full table access (BYPASSRLS; server-side use only)
grant all on table
  public.profiles, public.organizations, public.org_members, public.events, public.ticket_types,
  public.event_staff, public.products, public.orders, public.order_items, public.reservations,
  public.payments, public.webhook_events, public.tickets, public.refunds, public.ledger,
  public.audit_logs, public.outbox, public.coupons,
  public.ticket_inventory, public.payment_transactions, public.payment_webhook_events
  to service_role;

-- ----------------------------------------------------------------------------
-- 7. Atomic RPCs
--    All SECURITY DEFINER + `set search_path = public`, owned by the migration role
--    (postgres), so they bypass RLS deliberately. EXECUTE is granted to service_role
--    ONLY (create_organization also to authenticated) — see section 8.
-- ----------------------------------------------------------------------------

-- 7.1 reserve_ticket_stock -----------------------------------------------------
-- Locks the ticket_types row, verifies quota - sold - reserved >= qty, increments reserved
-- and records a 'held' reservation. Raises SOLD_OUT when there is not enough stock.
-- The caller is responsible for validating that the event is published and for writing the
-- order/order_items; call this inside the same transaction as the order insert.
create or replace function public.reserve_ticket_stock(
  p_ticket_type_id uuid,
  p_qty int,
  p_order_id uuid,
  p_expires_at timestamptz
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tt record;
  v_reservation_id uuid := gen_random_uuid();
  v_expires_at timestamptz := coalesce(p_expires_at, now() + interval '15 minutes');
begin
  if p_qty is null or p_qty < 1 then
    raise exception 'INVALID_QTY: quantity must be a positive integer' using errcode = '22023';
  end if;
  if not exists (select 1 from public.orders o where o.id = p_order_id) then
    raise exception 'ORDER_NOT_FOUND: order % does not exist', p_order_id using errcode = 'P0002';
  end if;

  -- Row lock: concurrent holds for the same ticket type wait here until this transaction ends.
  select tt.id, tt.quota, tt.sold, tt.reserved
    into v_tt
    from public.ticket_types tt
   where tt.id = p_ticket_type_id
   for update;

  if not found then
    raise exception 'TICKET_TYPE_NOT_FOUND: ticket type % does not exist', p_ticket_type_id using errcode = 'P0002';
  end if;

  if v_tt.quota - v_tt.sold - v_tt.reserved < p_qty then
    raise exception 'SOLD_OUT: ticket type % has only % of % seats left', p_ticket_type_id,
      greatest(v_tt.quota - v_tt.sold - v_tt.reserved, 0), v_tt.quota
      using errcode = 'P0001';
  end if;

  update public.ticket_types
     set reserved = reserved + p_qty
   where id = p_ticket_type_id;

  insert into public.reservations (id, order_id, kind, ref_id, qty, status, expires_at)
  values (v_reservation_id, p_order_id, 'ticket', p_ticket_type_id::text, p_qty, 'held', v_expires_at);

  return v_reservation_id;
end $$;

-- 7.2 reserve_product_stock ----------------------------------------------------
-- Same pattern against products.stock - products.reserved. Raises SOLD_OUT otherwise.
create or replace function public.reserve_product_stock(
  p_product_id uuid,
  p_qty int,
  p_order_id uuid,
  p_expires_at timestamptz
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_p record;
  v_reservation_id uuid := gen_random_uuid();
  v_expires_at timestamptz := coalesce(p_expires_at, now() + interval '15 minutes');
begin
  if p_qty is null or p_qty < 1 then
    raise exception 'INVALID_QTY: quantity must be a positive integer' using errcode = '22023';
  end if;
  if not exists (select 1 from public.orders o where o.id = p_order_id) then
    raise exception 'ORDER_NOT_FOUND: order % does not exist', p_order_id using errcode = 'P0002';
  end if;

  select p.id, p.stock, p.reserved
    into v_p
    from public.products p
   where p.id = p_product_id
   for update;

  if not found then
    raise exception 'PRODUCT_NOT_FOUND: product % does not exist', p_product_id using errcode = 'P0002';
  end if;

  if v_p.stock - v_p.reserved < p_qty then
    raise exception 'SOLD_OUT: product % has only % of % units left', p_product_id,
      greatest(v_p.stock - v_p.reserved, 0), v_p.stock
      using errcode = 'P0001';
  end if;

  update public.products
     set reserved = reserved + p_qty
   where id = p_product_id;

  insert into public.reservations (id, order_id, kind, ref_id, qty, status, expires_at)
  values (v_reservation_id, p_order_id, 'product', p_product_id::text, p_qty, 'held', v_expires_at);

  return v_reservation_id;
end $$;

-- 7.3 release_reservations ------------------------------------------------------
-- Returns every still-held reservation of an order to inventory and marks it 'released'.
-- Idempotent: only rows with status = 'held' are touched, and each is locked FOR UPDATE
-- (with the predicate re-checked) so a reservation can never be released twice.
-- Rows are processed in a deterministic (kind, ref_id, id) order to avoid deadlocks between
-- concurrent releases / confirmations that touch the same ticket types or products.
create or replace function public.release_reservations(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_res record;
  v_ref_id uuid;
begin
  if p_order_id is null then
    return;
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
      raise exception 'INVALID_RESERVATION_REF: reservation % has a non-uuid ref_id %', v_res.id, v_res.ref_id
        using errcode = '22P02';
    end;

    if v_res.kind = 'ticket' then
      -- greatest(..., 0) keeps the check constraint happy even if inventory drifted.
      update public.ticket_types
         set reserved = greatest(reserved - v_res.qty, 0)
       where id = v_ref_id;
    else
      update public.products
         set reserved = greatest(reserved - v_res.qty, 0)
       where id = v_ref_id;
    end if;

    update public.reservations
       set status = 'released'
     where id = v_res.id;
  end loop;
end $$;

-- 7.4 confirm_order_paid ---------------------------------------------------------
-- The single place an order becomes 'paid'. In one transaction it:
--   1. locks the order and verifies it is still open (pending / awaiting_payment, hold not
--      yet expired) and that the received amount equals orders.total;
--   2. consumes every held reservation (tickets: reserved -= qty, sold += qty;
--      products: reserved -= qty, stock -= qty) and marks it 'consumed';
--   3. marks the matching payment row 'paid' (or inserts one);
--   4. marks the order 'paid' with paid_at / provider / provider_ref;
--   5. books immutable ledger rows: per organization a 'sale' entry (net of allocated
--      discount) and a 'platform_fee' entry (negative), using largest-remainder allocation;
--   6. writes an audit_logs entry.
-- Replays are safe: a paid order returns immediately, and ledger rows are only booked when
-- the order has no sale/platform_fee entries yet.
--
-- TICKET ISSUANCE IS NOT DONE HERE. A ticket's raw QR token is derived with the server-side
-- signing secret (TICKET_SIGNING_SECRET) and only its SHA-256 hash is stored, so the server
-- issues the hash-only `tickets` rows itself. To keep "paid" and "tickets exist" atomic, let
-- the server issue tickets and call confirm_order_paid inside the same server-side request /
-- database transaction (service_role), and enqueue outbox notifications in that transaction.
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

  -- Lock the order: concurrent confirmations and expire_stale_orders serialise here.
  select * into v_order
    from public.orders o
   where o.id = p_order_id
   for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND: order % does not exist', p_order_id using errcode = 'P0002';
  end if;

  -- Idempotent replay: already paid (or further along in the paid lifecycle) -> no-op.
  if v_order.status in
     ('paid', 'processing', 'partially_fulfilled', 'completed', 'refund_pending', 'partially_refunded', 'refunded') then
    return;
  end if;

  if v_order.status not in ('pending', 'awaiting_payment') then
    raise exception 'INVALID_STATE: order % is %, only pending or awaiting_payment orders can be paid',
      p_order_id, v_order.status using errcode = 'P0001';
  end if;

  -- A hold that already lapsed is never resurrected by a late payment. The server should run
  -- expire_stale_orders and record the incoming money as a 'late_paid' payment instead.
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

  -- (1) Turn held reservations into sold stock. Same deterministic order as release_reservations.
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

  -- (2) Payment row -> 'paid'.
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
    -- No row carries the final reference yet: promote the order's latest open payment intent
    -- for this provider (created with a provisional reference), otherwise record a new row.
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

  -- (3) Order -> 'paid'.
  update public.orders
     set status = 'paid',
         paid_at = coalesce(paid_at, v_now),
         provider = p_provider,
         provider_ref = btrim(p_provider_ref),
         updated_at = v_now
   where id = p_order_id;

  -- (4) Ledger, booked once. Per organization:
  --       sale         = sum(line_total) - allocated(discount)        (positive)
  --       platform_fee = -allocated(platform_fee over net sales)       (negative)
  --     Same split as allocateOrderByOrg() in src/lib/commerce.ts.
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
        v_sale := v_nets[i];
        v_fee := v_fees[i];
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

  -- (5) Audit trail.
  insert into public.audit_logs (actor_user_id, actor_role, action, target_type, target_id, meta, created_at)
  values (null, 'system', 'order.paid', 'order', p_order_id::text,
          jsonb_build_object('provider', p_provider, 'providerRef', btrim(p_provider_ref),
                             'amount', p_amount, 'total', v_order.total), v_now);
end $$;

-- 7.5 expire_stale_orders ---------------------------------------------------------
-- Releases stock for every pending / awaiting_payment order whose hold has lapsed: held
-- reservations go back to inventory, pending payments are marked 'expired', the order becomes
-- 'expired', an audit row is written. Returns how many orders were expired. Intended for a
-- service_role cron job (e.g. pg_cron / scheduled edge function); safe to run repeatedly and
-- concurrently (FOR UPDATE SKIP LOCKED lets one worker win each order).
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
    select o.id, o.status, o.user_id
      from public.orders o
     where o.status in ('pending', 'awaiting_payment')
       and o.expires_at is not null
       and o.expires_at <= v_now
     order by o.expires_at, o.id
     for update skip locked
  loop
    perform public.release_reservations(v_order.id);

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

-- 7.6 checkin_ticket ---------------------------------------------------------------
-- Validates a scanned QR token's SHA-256 hash for an event and marks the ticket checked in.
-- The server first authenticates the staff member and checks app_can_checkin_event(event_id);
-- p_staff_id is recorded as checked_in_by. EXECUTE is service_role only: because p_staff_id is
-- trusted input, a client-callable version would let a caller claim any staff id.
-- Results: INVALID (no such token), WRONG_EVENT, REFUNDED (refunded or cancelled),
-- ALREADY_CHECKED_IN, VALID. The ticket row is locked FOR UPDATE, so two scanners racing on
-- the same ticket yield exactly one VALID and one ALREADY_CHECKED_IN.
create or replace function public.checkin_ticket(
  p_token_hash text,
  p_event_id uuid,
  p_staff_id uuid
) returns table(result text, ticket_id uuid)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ticket public.tickets%rowtype;
  v_now timestamptz := now();
begin
  if p_token_hash is null or btrim(p_token_hash) = '' then
    return query select 'INVALID'::text, null::uuid;
    return;
  end if;

  select t.* into v_ticket
    from public.tickets t
   where t.token_hash = btrim(p_token_hash)
   for update;

  if not found then
    return query select 'INVALID'::text, null::uuid;
    return;
  end if;

  if v_ticket.event_id is distinct from p_event_id then
    return query select 'WRONG_EVENT'::text, v_ticket.id;
    return;
  end if;

  if v_ticket.status in ('refunded', 'cancelled') then
    return query select 'REFUNDED'::text, v_ticket.id;
    return;
  end if;

  if v_ticket.status = 'checked_in' then
    return query select 'ALREADY_CHECKED_IN'::text, v_ticket.id;
    return;
  end if;

  -- The status check constraint leaves 'valid' as the only remaining state.
  update public.tickets
     set status = 'checked_in',
         checked_in_at = v_now,
         checked_in_by = p_staff_id,
         checked_in_event_id = p_event_id
   where id = v_ticket.id;

  insert into public.audit_logs (actor_user_id, actor_role, action, target_type, target_id, meta, created_at)
  values (p_staff_id, 'checkin_staff', 'ticket.checked_in', 'ticket', v_ticket.id::text,
          jsonb_build_object('orderId', v_ticket.order_id, 'eventId', p_event_id), v_now);

  return query select 'VALID'::text, v_ticket.id;
  return;
end $$;

-- 7.7 request_refund ---------------------------------------------------------------
-- Records a full-refund request for a paid order. Mirrors requestRefund() in
-- src/lib/refunds.ts: the order must be 'paid' and have money to refund, no ticket may
-- already be checked in, and no other refund may be open or completed. The order moves to
-- 'refund_pending' and stays locked there until the refund succeeds (or the server rejects
-- the refund and moves the order back to 'paid').
-- EXECUTE is service_role only: the server authenticates the customer and passes p_user_id.
create or replace function public.request_refund(
  p_order_id uuid,
  p_user_id uuid,
  p_reason text default ''
) returns public.refunds
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_order public.orders%rowtype;
  v_refund public.refunds%rowtype;
begin
  select * into v_order
    from public.orders o
   where o.id = p_order_id
   for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND: order % does not exist', p_order_id using errcode = 'P0002';
  end if;

  if p_user_id is null or v_order.user_id <> p_user_id then
    raise exception 'FORBIDDEN: only the buyer may request a refund for order %', p_order_id using errcode = '42501';
  end if;

  if v_order.status <> 'paid' then
    raise exception 'INVALID_STATE: refunds require a paid order (order % is %)', p_order_id, v_order.status
      using errcode = 'P0001';
  end if;

  if v_order.total is null or v_order.total <= 0 then
    raise exception 'NOTHING_TO_REFUND: order % is free and has no money to refund', p_order_id
      using errcode = 'P0001';
  end if;

  if exists (select 1 from public.tickets t where t.order_id = p_order_id and t.status = 'checked_in') then
    raise exception 'TICKET_ALREADY_USED: a ticket of order % has already been checked in', p_order_id
      using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.refunds r
     where r.order_id = p_order_id
       and r.status in ('requested', 'approved', 'processing', 'succeeded')
  ) then
    raise exception 'REFUND_EXISTS: order % already has an open or completed refund', p_order_id
      using errcode = '23505';
  end if;

  insert into public.refunds (order_id, requested_by, reason, amount, status, created_at, updated_at)
  values (p_order_id, p_user_id, left(btrim(coalesce(p_reason, '')), 500), v_order.total, 'requested', v_now, v_now)
  returning * into v_refund;

  update public.orders
     set status = 'refund_pending', updated_at = v_now
   where id = p_order_id;

  insert into public.audit_logs (actor_user_id, actor_role, action, target_type, target_id, meta, created_at)
  values (p_user_id, 'customer', 'refund.requested', 'refund', v_refund.id::text,
          jsonb_build_object('orderId', p_order_id, 'amount', v_order.total), v_now);

  return v_refund;
end $$;

-- 7.8 process_refund_success ---------------------------------------------------------
-- Completes a refund that is requested / approved / processing:
--   * manual provider (offline transfer): p_provider_ref is optional and defaults to
--     'MANUAL-REFUND-<refund id>' — the trusted server records a transfer that was made;
--   * midtrans / xendit: the money movement must already have been performed in the provider
--     dashboard, so p_provider_ref (the provider's refund reference) is REQUIRED. This RPC
--     never fabricates provider success;
--   * free orders cannot be refunded (request_refund already refuses them).
-- On success: valid tickets -> 'refunded', paid payments -> 'refunded' (pending -> 'expired'),
-- refund -> 'succeeded' with reviewed_by/provider_ref, order -> 'refunded', ledger reversal
-- rows (sale -> refund, platform_fee -> refund_fee_return, amounts negated) booked once, and
-- an audit row written. Calling it again for an already succeeded refund is a no-op that
-- returns the refund row without booking anything twice.
-- EXECUTE is service_role only (trusted server).
create or replace function public.process_refund_success(
  p_refund_id uuid,
  p_reviewer uuid,
  p_provider_ref text default null
) returns public.refunds
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_refund public.refunds%rowtype;
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
  v_provider text;
  v_ref text;
  v_entry record;
begin
  select * into v_refund
    from public.refunds r
   where r.id = p_refund_id
   for update;
  if not found then
    raise exception 'REFUND_NOT_FOUND: refund % does not exist', p_refund_id using errcode = 'P0002';
  end if;

  if v_refund.status = 'succeeded' then
    return v_refund;  -- idempotent replay: the reversal was already booked
  end if;
  if v_refund.status not in ('requested', 'approved', 'processing') then
    raise exception 'INVALID_STATE: refund % is %, only requested/approved/processing refunds can succeed',
      p_refund_id, v_refund.status using errcode = 'P0001';
  end if;

  select * into v_order
    from public.orders o
   where o.id = v_refund.order_id
   for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND: order % does not exist', v_refund.order_id using errcode = 'P0002';
  end if;
  if v_order.status <> 'refund_pending' then
    raise exception 'INVALID_STATE: order % is %, expected refund_pending', v_order.id, v_order.status
      using errcode = 'P0001';
  end if;

  if exists (select 1 from public.tickets t where t.order_id = v_order.id and t.status = 'checked_in') then
    raise exception 'TICKET_ALREADY_USED: a ticket of order % has already been checked in', v_order.id
      using errcode = 'P0001';
  end if;

  -- Provider guard: the order's latest paid payment decides the provider; an order without a
  -- paid payment row is handled like an offline (manual) payment.
  select * into v_payment
    from public.payments p
   where p.order_id = v_order.id
     and p.status in ('paid', 'partially_refunded')
   order by p.created_at desc, p.id desc
   limit 1;
  v_provider := coalesce(v_payment.provider, 'manual');

  if v_provider = 'free' then
    raise exception 'INVALID_STATE: free order % cannot be refunded', v_order.id using errcode = 'P0001';
  elsif v_provider = 'manual' then
    v_ref := coalesce(nullif(btrim(p_provider_ref), ''), 'MANUAL-REFUND-' || v_refund.id::text);
  else
    if nullif(btrim(p_provider_ref), '') is null then
      raise exception 'PROVIDER_REF_REQUIRED: % refunds must be recorded with the provider refund reference after completing them in the provider dashboard',
        v_provider using errcode = '22023';
    end if;
    v_ref := btrim(p_provider_ref);
  end if;

  -- Tickets and payments.
  update public.tickets
     set status = 'refunded'
   where order_id = v_order.id
     and status = 'valid';

  update public.payments
     set status = 'expired', updated_at = v_now
   where order_id = v_order.id
     and status = 'pending';

  update public.payments
     set status = 'refunded', updated_at = v_now
   where order_id = v_order.id
     and status in ('paid', 'partially_refunded');

  update public.refunds
     set status = 'succeeded',
         reviewed_by = coalesce(p_reviewer, reviewed_by),
         provider_ref = v_ref,
         updated_at = v_now
   where id = p_refund_id
  returning * into v_refund;

  update public.orders
     set status = 'refunded', updated_at = v_now
   where id = v_order.id;

  -- Ledger reversal, exactly once: negate every original sale / platform_fee row of the order.
  if not exists (
    select 1 from public.ledger l
     where l.order_id = v_order.id
       and l.kind in ('refund', 'refund_fee_return')
  ) then
    for v_entry in
      select l.org_id, l.kind, l.amount, l.currency
        from public.ledger l
       where l.order_id = v_order.id
         and l.kind in ('sale', 'platform_fee')
         and l.amount <> 0
       order by l.org_id, l.kind, l.created_at, l.id
    loop
      if v_entry.kind = 'sale' then
        insert into public.ledger (org_id, order_id, kind, amount, currency, memo, created_at)
        values (v_entry.org_id, v_order.id, 'refund', -v_entry.amount, v_entry.currency,
                'Refund ' || v_refund.id::text, v_now);
      else
        insert into public.ledger (org_id, order_id, kind, amount, currency, memo, created_at)
        values (v_entry.org_id, v_order.id, 'refund_fee_return', -v_entry.amount, v_entry.currency,
                'Pengembalian biaya platform ' || v_refund.id::text, v_now);
      end if;
    end loop;
  end if;

  insert into public.audit_logs (actor_user_id, actor_role, action, target_type, target_id, meta, created_at)
  values (p_reviewer, 'platform_admin', 'refund.succeeded', 'refund', v_refund.id::text,
          jsonb_build_object('orderId', v_order.id, 'amount', v_refund.amount,
                             'provider', v_provider, 'providerRef', v_ref), v_now);

  return v_refund;
end $$;

-- 7.9 create_organization ------------------------------------------------------------
-- User-facing onboarding RPC: any signed-in user who has a profile may create an organization
-- and becomes its first owner (same effect as organizer signup in src/lib/auth.ts). This is
-- needed because organizations/org_members INSERT policies alone cannot let a non-member add
-- the first membership row. `authenticated` may execute it; auth.uid() identifies the caller.
-- Generates a unique slug from p_slug (or the name); concurrent calls race safely via a
-- subtransaction that retries with a random suffix on unique_violation.
create or replace function public.create_organization(
  p_name text,
  p_slug text default null
) returns public.organizations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_base text;
  v_slug text;
  v_id uuid := gen_random_uuid();
  v_org public.organizations%rowtype;
  v_attempt int := 0;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED: sign in before creating an organization' using errcode = '28000';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid) then
    raise exception 'PROFILE_REQUIRED: create the caller''s profile before creating an organization'
      using errcode = '23503';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'INVALID_NAME: organization name must be 2-80 characters' using errcode = '22023';
  end if;

  v_base := lower(coalesce(nullif(btrim(p_slug), ''), v_name));
  v_base := regexp_replace(v_base, '[^a-z0-9]+', '-', 'g');
  v_base := btrim(v_base, '-');
  if v_base = '' then
    v_base := 'organizer';
  end if;
  v_base := left(v_base, 40);
  v_slug := v_base;

  loop
    v_attempt := v_attempt + 1;
    begin
      insert into public.organizations (id, slug, name, status, fee_bps)
      values (v_id, v_slug, v_name, 'active', 500)
      returning * into v_org;
      exit;
    exception when unique_violation then
      if v_attempt >= 8 then
        raise exception 'SLUG_TAKEN: could not allocate a unique slug for organization name %', v_name
          using errcode = '23505';
      end if;
      v_slug := left(v_base, 30) || '-' || substr(md5(gen_random_uuid()::text), 1, 6);
    end;
  end loop;

  insert into public.org_members (org_id, user_id, role, permissions)
  values (v_id, v_uid, 'owner', '[]'::jsonb);

  insert into public.audit_logs (actor_user_id, actor_role, action, target_type, target_id, meta)
  values (v_uid, 'owner', 'organization.created', 'organization', v_id::text,
          jsonb_build_object('slug', v_org.slug, 'name', v_org.name));

  return v_org;
end $$;

-- ----------------------------------------------------------------------------
-- 8. Function privileges
--    Supabase's default privileges give EXECUTE on new public functions to anon,
--    authenticated and service_role, so every function is revoked explicitly from
--    PUBLIC and anon (and from authenticated for server-only RPCs) and only the
--    intended role is granted back.
-- ----------------------------------------------------------------------------

-- 8.1 user-facing: any signed-in user may create an organization and become its owner.
revoke all on function public.create_organization(text, text) from public, anon, authenticated, service_role;
grant execute on function public.create_organization(text, text) to authenticated, service_role;

-- 8.2 server-only RPCs: stock, money, check-in and refunds. service_role ONLY — the
--     browser's `authenticated` role can neither call them nor spoof a user/staff id.
revoke all on function public.reserve_ticket_stock(uuid, int, uuid, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.reserve_product_stock(uuid, int, uuid, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.release_reservations(uuid) from public, anon, authenticated, service_role;
revoke all on function public.confirm_order_paid(uuid, text, text, bigint) from public, anon, authenticated, service_role;
revoke all on function public.expire_stale_orders(timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.checkin_ticket(text, uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.request_refund(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.process_refund_success(uuid, uuid, text) from public, anon, authenticated, service_role;

grant execute on function public.reserve_ticket_stock(uuid, int, uuid, timestamptz) to service_role;
grant execute on function public.reserve_product_stock(uuid, int, uuid, timestamptz) to service_role;
grant execute on function public.release_reservations(uuid) to service_role;
grant execute on function public.confirm_order_paid(uuid, text, text, bigint) to service_role;
grant execute on function public.expire_stale_orders(timestamptz) to service_role;
grant execute on function public.checkin_ticket(text, uuid, uuid) to service_role;
grant execute on function public.request_refund(uuid, uuid, text) to service_role;
grant execute on function public.process_refund_success(uuid, uuid, text) to service_role;

-- Ask PostgREST to reload its schema cache so the new tables and RPCs are visible immediately.
notify pgrst, 'reload schema';

commit;

-- ============================================================================
-- End of 0002_platform_hardening.sql
--
-- Operational notes
--   * Webhooks (Midtrans / Xendit / manual callbacks): verify signature + dedupe in the
--     server using the service_role key, insert into webhook_events ON CONFLICT DO NOTHING,
--     then call confirm_order_paid / process_refund_success server-side. Never expose the
--     service_role key to the browser.
--   * Cron: call `select public.expire_stale_orders();` every minute or so with service_role.
--   * Ticket QR token: server-side only; only SHA-256(token) is stored in tickets.token_hash
--     and that hash is what checkin_ticket() receives.
--   * Read paths that need the raw token hash must never send tickets.token_hash to a browser;
--     select explicit columns in the server / PostgREST embed.
-- ============================================================================
