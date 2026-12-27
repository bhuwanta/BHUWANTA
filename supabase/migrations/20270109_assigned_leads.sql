-- Leads can be given to logins, and a role can be limited to the leads it was given (Users → Directors).
-- The limit is enforced here, not only on the screen: the browser talks to these tables directly.

alter table public.roles add column if not exists own_leads_only boolean not null default false;
comment on column public.roles.own_leads_only is 'People with this role see only the leads assigned to them';

create table if not exists public.lead_assignments (
  lead_id uuid not null references public.leads(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  assigned_by uuid references public.profiles(id) on delete set null,
  assigned_at timestamptz not null default now(),
  -- Made by the lead's agent name being linked to this login, not by hand
  via_agent boolean not null default false,
  primary key (lead_id, user_id)
);
create index if not exists lead_assignments_user on public.lead_assignments (user_id);
alter table public.lead_assignments enable row level security;
revoke all on public.lead_assignments from anon, authenticated;
grant select on public.lead_assignments to authenticated;

-- Fails closed: a person whose role no longer exists does not see everything.
create or replace function public.crm_sees_all_leads() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (
    select 1 from public.profiles p left join public.roles r on r.name = p.role
    where p.id = auth.uid() and (p.role = 'Super Admin' or r.own_leads_only = false)
  )
$$;

drop policy if exists "See own or all assignments" on public.lead_assignments;
create policy "See own or all assignments" on public.lead_assignments for select to authenticated
  using (user_id = (select auth.uid()) or (select public.crm_sees_all_leads()));

-- Leads: everyone else as before; limited roles read their own and change them only through the CRM's actions.
drop policy if exists "CRM staff read leads" on public.leads;
create policy "CRM staff read leads" on public.leads for select to authenticated using (
  (select public.crm_sees_all_leads())
  or id in (select a.lead_id from public.lead_assignments a where a.user_id = (select auth.uid()))
);
drop policy if exists "CRM staff add leads" on public.leads;
create policy "CRM staff add leads" on public.leads for insert to authenticated with check ((select public.crm_sees_all_leads()));
drop policy if exists "CRM staff change leads" on public.leads;
create policy "CRM staff change leads" on public.leads for update to authenticated
  using ((select public.crm_sees_all_leads())) with check ((select public.crm_sees_all_leads()));

drop policy if exists "CRM staff only" on public.lead_activities;
create policy "CRM staff only" on public.lead_activities for all to authenticated
  using ((select public.crm_sees_all_leads())) with check ((select public.crm_sees_all_leads()));
drop policy if exists "Read activity of own leads" on public.lead_activities;
create policy "Read activity of own leads" on public.lead_activities for select to authenticated
  using (lead_id in (select a.lead_id from public.lead_assignments a where a.user_id = (select auth.uid())));

-- Lists that would leak leads or contacts (adding yourself to the daily report, for example).
do $$ declare t text; begin
  foreach t in array array['report_recipients','whatsapp_report_recipients','system_alert_recipients','subscribers','meta_forms'] loop
    execute format('drop policy if exists "CRM staff only" on public.%I', t);
    execute format('create policy "CRM staff only" on public.%I for all to authenticated using ((select public.crm_sees_all_leads())) with check ((select public.crm_sees_all_leads()))', t);
  end loop;
  -- Needed on screen by everyone, changed only by roles that are not limited.
  foreach t in array array['lead_statuses','areas','project_areas','projects','crm_modules'] loop
    execute format('drop policy if exists "CRM staff only" on public.%I', t);
    execute format('create policy "CRM staff only" on public.%I for all to authenticated using ((select public.crm_sees_all_leads())) with check ((select public.crm_sees_all_leads()))', t);
    execute format('drop policy if exists "CRM staff read" on public.%I', t);
    execute format('create policy "CRM staff read" on public.%I for select to authenticated using ((select public.is_crm_staff()))', t);
  end loop;
end $$;

-- An agent name (Modules → Agent Names) can belong to a login: its leads then appear in that login by themselves.
alter table public.lead_agents add column if not exists user_id uuid references public.profiles(id) on delete set null;

create or replace function public.lead_follows_agent() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_op = 'UPDATE' then
    if new.referred_by is not distinct from old.referred_by then return new; end if;
    delete from public.lead_assignments a using public.lead_agents g
      where a.lead_id = new.id and a.via_agent and g.name = old.referred_by and a.user_id = g.user_id;
  end if;
  insert into public.lead_assignments (lead_id, user_id, via_agent)
    select new.id, g.user_id, true from public.lead_agents g where g.name = new.referred_by and g.user_id is not null
    on conflict do nothing;
  return new;
end $$;
drop trigger if exists lead_follows_agent on public.leads;
create trigger lead_follows_agent after insert or update of referred_by on public.leads
  for each row execute function public.lead_follows_agent();

create or replace function public.agent_login_changed() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if new.user_id is not distinct from old.user_id then return new; end if;
  if old.user_id is not null then
    delete from public.lead_assignments a using public.leads l
      where l.id = a.lead_id and a.user_id = old.user_id and a.via_agent and l.referred_by = old.name;
  end if;
  if new.user_id is not null then
    insert into public.lead_assignments (lead_id, user_id, via_agent)
      select l.id, new.user_id, true from public.leads l where l.referred_by = new.name on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists agent_login_changed on public.lead_agents;
create trigger agent_login_changed after update of user_id on public.lead_agents
  for each row execute function public.agent_login_changed();

-- One step, so a failure never leaves leads with nobody. No people = take the leads back.
create or replace function public.crm_assign_leads(p_leads uuid[], p_users uuid[], p_split boolean, p_move boolean, p_by uuid) returns integer
language plpgsql security definer set search_path to 'public' as $$
declare n integer := coalesce(array_length(p_users, 1), 0); done integer;
begin
  if p_move or n = 0 then delete from public.lead_assignments where lead_id = any(p_leads); end if;
  if n > 0 then
    insert into public.lead_assignments (lead_id, user_id, assigned_by)
      select x.id, u.id, p_by
      from (select l.id, row_number() over (order by t.nr) nr from unnest(p_leads) with ordinality t(id, nr) join public.leads l on l.id = t.id) x
      join unnest(p_users) with ordinality u(id, nr) on not p_split or u.nr = ((x.nr - 1) % n) + 1
      on conflict (lead_id, user_id) do update set via_agent = false, assigned_by = excluded.assigned_by, assigned_at = now();
  end if;
  select count(*) into done from public.leads where id = any(p_leads);
  return done;
end $$;
revoke all on function public.crm_assign_leads(uuid[], uuid[], boolean, boolean, uuid) from public, anon, authenticated;
grant execute on function public.crm_assign_leads(uuid[], uuid[], boolean, boolean, uuid) to service_role;
revoke all on function public.crm_sees_all_leads() from public, anon;
grant execute on function public.crm_sees_all_leads() to authenticated, service_role;

-- The Directors role, as asked: own leads only, and Leads access so they can call and update the status.
update public.roles set own_leads_only = true where name = 'Directors';
insert into public.role_permissions (role_id, module_name, access_level)
  select id, 'leads', 'edit' from public.roles where name = 'Directors' on conflict (role_id, module_name) do nothing;

-- New leads appear on the person's open Leads page by themselves
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'lead_assignments') then
    alter publication supabase_realtime add table public.lead_assignments;
  end if;
end $$;

notify pgrst, 'reload schema';
