-- Leads can now be given to an agent by hand, from any source. A removed agent is kept here (hidden from
-- the form and the Edit popup) so the Agent filter can still find the leads they have.
alter table public.lead_agents add column if not exists removed_at timestamptz;
comment on column public.lead_agents.removed_at is 'Set = taken off the list; the name is still used to filter old leads';
notify pgrst, 'reload schema';
