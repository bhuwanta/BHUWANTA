-- Payment receipts issued from /crm/receipt. Service role only (RLS on, no policies).
create table if not exists public.payment_receipts (
  id uuid primary key default gen_random_uuid(),
  receipt_no text not null unique,
  first_name text not null,
  surname text not null,
  mobile text not null,
  email text not null,
  plot_size text not null,
  amount numeric(14,2) not null check (amount > 0),
  created_by uuid,
  email_status text,
  whatsapp_status text,
  created_at timestamptz not null default now()
);
alter table public.payment_receipts enable row level security;
