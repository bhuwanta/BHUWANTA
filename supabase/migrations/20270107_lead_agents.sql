-- Agent names offered in the dropdown on leads.bhuwanta.com. Managed in Modules → Agent Names.
-- A lead keeps the name itself (leads.referred_by), so removing an agent never changes old leads.
create table if not exists public.lead_agents (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 100),
  created_at timestamptz not null default now()
);
create unique index if not exists lead_agents_name_key on public.lead_agents (lower(name));
-- No policies on purpose: only the server reads and writes this table.
alter table public.lead_agents enable row level security;
revoke all on public.lead_agents from anon, authenticated;
notify pgrst, 'reload schema';
