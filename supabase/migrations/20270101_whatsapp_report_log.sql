-- Audit log of the automated WhatsApp leads reports: one row per person per report, kept for 45 days.
-- Written by the report job, updated by WhatsApp's sent / delivered / read / failed webhooks.
create table if not exists public.whatsapp_report_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  report_date date not null,               -- IST day of the report
  slot_code text not null check (slot_code in ('6', '9', '12', '15', '18', '21')),
  report_period text not null,
  slot_leads integer not null default 0,
  today_leads integer,                     -- master reports only
  all_time_leads integer,                  -- master reports only
  is_test boolean not null default false,
  recipient_name text,                     -- as it was when the report was sent
  phone_number text not null,
  method text check (method in ('template', 'text')),
  wa_message_id text,
  sent_at timestamptz,
  delivered_at timestamptz,
  read_at timestamptz,
  failed_at timestamptz,
  error text,
  -- Worked out from the times, so updates arriving out of order cannot move a report backwards.
  status text not null generated always as (
    case when read_at is not null then 'read'
         when delivered_at is not null then 'delivered'
         when failed_at is not null then 'failed'
         when sent_at is not null then 'sent'
         else 'pending' end
  ) stored
);
create index if not exists whatsapp_report_log_created_at_idx on public.whatsapp_report_log (created_at desc);
alter table public.whatsapp_report_log enable row level security;
-- No policies on purpose: browsers never read this table; the server uses the service role.
revoke all on public.whatsapp_report_log from anon, authenticated;
