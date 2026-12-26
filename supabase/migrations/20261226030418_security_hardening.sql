-- ============================================================================
-- 20261226030418_security_hardening.sql
-- Tightens RLS policies, column-level privileges, and guard triggers for
-- profiles, organizations, orders, inventory tables, ledger, order_items,
-- tickets, and coupons.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. public.profiles: lock down email & is_platform_admin; sync email from auth
-- ----------------------------------------------------------------------------
revoke update on table public.profiles from authenticated;
grant update (name) on table public.profiles to authenticated;

create or replace function public.guard_profiles_privileged_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.id is distinct from old.id then
    raise exception 'PROFILE_ID_IMMUTABLE: profiles.id cannot be changed' using errcode = '42501';
  end if;
  if new.email is distinct from old.email
     and current_user not in ('postgres', 'service_role', 'supabase_admin') then
    raise exception 'FORBIDDEN: profiles.email is synced from auth.users only' using errcode = '42501';
  end if;
  if new.is_platform_admin is distinct from old.is_platform_admin
     and current_user not in ('postgres', 'service_role', 'supabase_admin')
     and not public.app_is_platform_admin() then
    raise exception 'FORBIDDEN: only the service role or a platform admin may change is_platform_admin' using errcode = '42501';
  end if;
  return new;
end $$;

create or replace function public.sync_auth_user_email()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is distinct from old.email and new.email is not null then
    update public.profiles
       set email = new.email
     where id = new.id;
  end if;
  return new;
end $$;

revoke all on function public.sync_auth_user_email() from public, anon, authenticated;

drop trigger if exists on_auth_user_email_updated on auth.users;
create trigger on_auth_user_email_updated
  after update of email on auth.users
  for each row execute function public.sync_auth_user_email();

-- ----------------------------------------------------------------------------
-- 2. public.organizations: prevent owners from altering fee_bps or status
-- ----------------------------------------------------------------------------
revoke update on table public.organizations from authenticated;
grant update (name, slug) on table public.organizations to authenticated;

create or replace function public.guard_organizations_privileged_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.id is distinct from old.id then
    raise exception 'ORG_ID_IMMUTABLE: organizations.id cannot be changed' using errcode = '42501';
  end if;
  if (new.fee_bps is distinct from old.fee_bps or new.status is distinct from old.status)
     and current_user not in ('postgres', 'service_role', 'supabase_admin')
     and not public.app_is_platform_admin() then
    raise exception 'FORBIDDEN: only a platform admin or service role may change fee_bps or status' using errcode = '42501';
  end if;
  return new;
end $$;

revoke all on function public.guard_organizations_privileged_columns() from public, anon, authenticated, service_role;

drop trigger if exists trg_organizations_guard on public.organizations;
create trigger trg_organizations_guard
  before update on public.organizations
  for each row execute function public.guard_organizations_privileged_columns();

-- ----------------------------------------------------------------------------
-- 3. public.orders: disallow direct client INSERT (server / service_role only)
-- ----------------------------------------------------------------------------
drop policy if exists orders_insert_own on public.orders;
revoke insert on table public.orders from authenticated;

-- ----------------------------------------------------------------------------
-- 4. Inventory columns: prevent client updates to sold/reserved counters
-- ----------------------------------------------------------------------------
revoke update on table public.ticket_types from authenticated;
grant update (name, price, quota, description, sort) on table public.ticket_types to authenticated;

revoke update on table public.products from authenticated;
grant update (name, category, price, stock, emoji, description, active, sort) on table public.products to authenticated;

-- ----------------------------------------------------------------------------
-- 5. public.ledger: require finance.read (or platform admin)
-- ----------------------------------------------------------------------------
drop policy if exists ledger_select_org_member on public.ledger;
create policy ledger_select_org_member on public.ledger
  for select to authenticated
  using (
    public.app_is_platform_admin()
    or public.app_has_org_perm(org_id, 'finance.read')
  );

-- ----------------------------------------------------------------------------
-- 6. public.order_items: isolate cross-tenant visibility per line item org_id
-- ----------------------------------------------------------------------------
drop policy if exists order_items_select_handled on public.order_items;
create policy order_items_select_handled on public.order_items
  for select to authenticated
  using (
    public.app_is_platform_admin()
    or exists (
      select 1 from public.orders o
       where o.id = order_items.order_id and o.user_id = (select auth.uid())
    )
    or public.app_has_org_perm(org_id, 'reports.read')
    or public.app_has_org_perm(org_id, 'attendees.read')
  );

-- ----------------------------------------------------------------------------
-- 7. public.tickets: isolate per event org & hide token_hash from clients
-- ----------------------------------------------------------------------------
drop policy if exists tickets_select_handled_or_checkin on public.tickets;
create policy tickets_select_handled_or_checkin on public.tickets
  for select to authenticated
  using (
    public.app_is_platform_admin()
    or exists (
      select 1 from public.orders o
       where o.id = tickets.order_id and o.user_id = (select auth.uid())
    )
    or public.app_has_org_perm(public.app_event_org_id(event_id), 'attendees.read')
    or public.app_has_org_perm(public.app_event_org_id(event_id), 'reports.read')
    or public.app_can_checkin_event(event_id)
  );

revoke select on table public.tickets from authenticated;
grant select (
  id,
  order_id,
  order_item_id,
  event_id,
  ticket_type_id,
  holder_name,
  status,
  issued_at,
  checked_in_at,
  checked_in_by,
  checked_in_event_id
) on table public.tickets to authenticated;

-- ----------------------------------------------------------------------------
-- 8. public.coupons: prevent unauthenticated/bulk enumeration of active codes
-- ----------------------------------------------------------------------------
drop policy if exists coupons_select_public_active on public.coupons;
revoke select on table public.coupons from anon;

commit;
