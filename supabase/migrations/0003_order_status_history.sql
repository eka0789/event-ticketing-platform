-- ============================================================================
-- 0003_order_status_history.sql — status transition audit trail (Postgres parity
-- with the SQLite implementation in src/lib/schema.ts)
-- ----------------------------------------------------------------------------
-- Apply ONCE, AFTER 0002_platform_hardening.sql, on the Supabase project.
-- Every order status change is appended here (from_status -> to_status) with the
-- actor and a reason. Clients may read history only for orders they handle
-- (own order or organizer/team scope), via app_handles_order(order_id).
-- ============================================================================

begin;

create table if not exists public.order_status_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  from_status text,
  to_status text not null,
  actor_user_id uuid,
  actor_role text not null default 'system',
  reason text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_order_status_history_order
  on public.order_status_history (order_id, created_at);

alter table public.order_status_history enable row level security;

drop policy if exists order_status_history_select_handled on public.order_status_history;
create policy order_status_history_select_handled on public.order_status_history
  for select to authenticated
  using (public.app_handles_order(order_id));

-- Client roles never write history directly; server-side RPCs (service_role /
-- SECURITY DEFINER functions) append rows inside the same transaction as the
-- status change.
revoke all on table public.order_status_history from anon, authenticated;
grant select on table public.order_status_history to authenticated;
grant all on table public.order_status_history to service_role;

commit;
