-- One list for giving leads: the agents in Modules → Agent Names. A lead is assigned to agents, and an agent's
-- login (if connected) sees those leads. Before this, leads were assigned to logins and "Agent" was a second filter.
begin;

alter table public.lead_assignments add column if not exists agent_id uuid references public.lead_agents(id) on delete cascade;
-- Nothing was assigned by hand yet. If a row has no agent, "set not null" below stops the whole change instead of losing it.
update public.lead_assignments a set agent_id = (select g.id from public.lead_agents g where g.user_id = a.user_id order by g.removed_at nulls first, g.created_at limit 1)
  where a.agent_id is null;
alter table public.lead_assignments drop constraint if exists lead_assignments_pkey;
alter table public.lead_assignments alter column agent_id set not null;
alter table public.lead_assignments add primary key (lead_id, agent_id);
create index if not exists lead_assignments_agent on public.lead_assignments (agent_id);

-- The agent's login, kept here by the triggers below, because every access rule asks for it. Empty = no login connected.
alter table public.lead_assignments alter column user_id drop not null;
alter table public.lead_assignments drop constraint if exists lead_assignments_user_id_fkey;
alter table public.lead_assignments add constraint lead_assignments_user_id_fkey foreign key (user_id) references public.profiles(id) on delete set null;
alter table public.lead_assignments drop column if exists via_agent;
comment on column public.lead_assignments.user_id is 'Login of the agent (lead_agents.user_id), kept by trigger agent_login_changed';

-- A lead sent from the agent form starts with that agent. Later changes are made only by crm_assign_leads:
-- leads.referred_by stays the name of who brought the lead.
create or replace function public.lead_follows_agent() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  insert into public.lead_assignments (lead_id, agent_id, user_id)
    select new.id, g.id, g.user_id from public.lead_agents g where g.name = new.referred_by
    on conflict do nothing;
  return new;
end $$;
drop trigger if exists lead_follows_agent on public.leads;
create trigger lead_follows_agent after insert on public.leads
  for each row execute function public.lead_follows_agent();

-- Connecting a login gives it all leads of the agent, old and new; disconnecting takes them away from that login.
create or replace function public.agent_login_changed() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if new.user_id is distinct from old.user_id then
    update public.lead_assignments set user_id = new.user_id where agent_id = new.id;
  end if;
  return new;
end $$;

-- One step, so a failure never leaves leads with nobody. No agents = take the leads back.
drop function if exists public.crm_assign_leads(uuid[], uuid[], boolean, boolean, uuid);
create function public.crm_assign_leads(p_leads uuid[], p_agents uuid[], p_split boolean, p_move boolean, p_by uuid) returns integer
language plpgsql security definer set search_path to 'public' as $$
declare n integer := coalesce(array_length(p_agents, 1), 0); done integer;
begin
  if p_move or n = 0 then delete from public.lead_assignments where lead_id = any(p_leads); end if;
  if n > 0 then
    insert into public.lead_assignments (lead_id, agent_id, user_id, assigned_by)
      select x.id, g.id, g.user_id, p_by
      from (select l.id, row_number() over (order by t.nr) nr from unnest(p_leads) with ordinality t(id, nr) join public.leads l on l.id = t.id) x
      join unnest(p_agents) with ordinality u(id, nr) on not p_split or u.nr = ((x.nr - 1) % n) + 1
      join public.lead_agents g on g.id = u.id
      on conflict (lead_id, agent_id) do update set assigned_by = excluded.assigned_by, assigned_at = now();
  end if;
  select count(*) into done from public.leads where id = any(p_leads);
  return done;
end $$;
revoke all on function public.crm_assign_leads(uuid[], uuid[], boolean, boolean, uuid) from public, anon, authenticated;
grant execute on function public.crm_assign_leads(uuid[], uuid[], boolean, boolean, uuid) to service_role;

-- Leads that came in with an agent's name before today
insert into public.lead_assignments (lead_id, agent_id, user_id)
  select l.id, g.id, g.user_id from public.leads l join public.lead_agents g on g.name = l.referred_by
  on conflict do nothing;

commit;
notify pgrst, 'reload schema';
