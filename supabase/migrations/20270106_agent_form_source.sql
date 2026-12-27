-- Leads sent by agents from leads.bhuwanta.com get their own source, so Leads can be filtered by it.
-- Built in (is_system) because the form writes this exact name; see AGENT_LEAD_SOURCE in src/lib/agent-lead.ts.
insert into public.lead_sources (name, key, match_terms, is_system, sort_order)
select 'Agent Form', 'agent_form', array['agent form'], true, 40
where not exists (select 1 from public.lead_sources where key = 'agent_form');
