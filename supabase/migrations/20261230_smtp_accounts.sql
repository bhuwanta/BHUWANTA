-- SMTP accounts: set up by the Super Admin in Modules, used by anyone with Bulk Sender access.
-- The password is encrypted in the app (AES-256-GCM, key SMTP_ENCRYPTION_KEY); only the server reads this table.
create table if not exists public.smtp_accounts (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  from_name text not null,
  from_email text not null,
  host text not null,
  port integer not null default 465 check (port between 1 and 65535),
  secure boolean not null default true,
  username text not null,
  password_enc text not null,
  daily_limit integer not null default 500 check (daily_limit > 0),
  sent_today integer not null default 0,
  sent_day date not null default (now() at time zone 'Asia/Kolkata')::date,
  is_active boolean not null default true,
  verified_at timestamptz,
  last_error text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (from_email)
);
alter table public.smtp_accounts enable row level security;
-- No policies on purpose: browsers never read this table; server actions use the service role.

-- Adds n to today's count (IST day), resetting it on a new day. Returns the new count.
create or replace function public.smtp_add_sent(p_id uuid, p_n integer)
returns integer language sql security definer set search_path = public as $$
  update public.smtp_accounts
     set sent_today = case when sent_day = (now() at time zone 'Asia/Kolkata')::date then sent_today + p_n else p_n end,
         sent_day = (now() at time zone 'Asia/Kolkata')::date
   where id = p_id
  returning sent_today;
$$;
revoke all on function public.smtp_add_sent(uuid, integer) from public, anon, authenticated;
