-- TiketKu Pro — initial schema (PostgreSQL / Supabase)
-- Money: integer IDR cents-free rupiah (numeric(19,0)) — never float.

create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null,
  customer_id uuid,
  status text not null default 'pending' check (status in
    ('pending','awaiting_payment','paid','processing','partially_fulfilled','completed',
     'cancelled','expired','refund_pending','partially_refunded','refunded','failed')),
  subtotal numeric(19,0) not null check (subtotal >= 0),
  discount numeric(19,0) not null default 0 check (discount >= 0),
  platform_fee numeric(19,0) not null default 0 check (platform_fee >= 0),
  total numeric(19,0) not null check (total >= 0),
  idempotency_key text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists ticket_inventory (
  ticket_type_id uuid primary key,
  quota int not null check (quota >= 0),
  sold int not null default 0 check (sold >= 0),
  reserved int not null default 0 check (reserved >= 0),
  constraint sold_plus_reserved_lte_quota check (sold + reserved <= quota)
);

create table if not exists tickets (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id),
  event_id uuid not null,
  token_hash text not null unique,  -- SHA-256 of QR token; raw token never stored
  checked_in_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists payment_transactions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id),
  provider text not null check (provider in ('midtrans','xendit','manual')),
  provider_ref text not null unique,
  amount numeric(19,0) not null check (amount >= 0),
  status text not null default 'pending',
  created_at timestamptz not null default now()
);

create table if not exists payment_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  provider_event_id text not null unique,  -- dedupe: duplicate webhooks are ignored
  payload jsonb not null,
  received_at timestamptz not null default now()
);

-- Atomic reservation: locks the inventory row, prevents overselling under concurrency.
create or replace function reserve_ticket(p_ticket_type uuid, p_qty int)
returns boolean language plpgsql as $$
declare avail int;
begin
  select quota - sold - reserved into avail from ticket_inventory
   where ticket_type_id = p_ticket_type for update;
  if avail is null or avail < p_qty then return false; end if;
  update ticket_inventory set reserved = reserved + p_qty where ticket_type_id = p_ticket_type;
  return true;
end $$;

alter table orders enable row level security;
alter table ticket_inventory enable row level security;
alter table tickets enable row level security;
alter table payment_transactions enable row level security;
alter table payment_webhook_events enable row level security;
-- Policies are created per-role in the Supabase dashboard / later migrations.
-- Tenant isolation rule: every organizer-owned row carries organizer_id and
-- policies compare it to the caller's organization membership. Service-role
-- key is server-only and bypasses RLS intentionally; never expose it client-side.
