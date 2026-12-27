-- Migration 025: walk a person's team inside the database.
--
-- The app used to collect every team member's id and send the whole list
-- back as an id filter. That list travels in the request URL, so a team of
-- several hundred was rejected with 400 Bad Request and User Management
-- showed a Governing Council member an empty table. These return the rows
-- themselves, so filters, sorting and paging work at any team size.
-- Read-only, service role only.

-- Everyone below `root` by parent_id. With include_assigned, also every
-- Director assigned to them in s_director_gc and everyone under those.
-- `root` itself is returned only with include_self. UNION (not UNION ALL)
-- drops repeats, so a loop in parent_id cannot run forever.
create or replace function public.s_team_members(root uuid, include_self boolean default false, include_assigned boolean default false)
returns setof public.s_realestate_users
language sql
stable
set search_path = ''
as $$
  with recursive team(id) as (
    (
      select root
      union
      select d.director_id from public.s_director_gc d where include_assigned and d.gc_id = root
    )
    union
    select c.id from team t join public.s_realestate_users c on c.parent_id = t.id
  )
  select u.* from public.s_realestate_users u
  where u.id in (select t.id from team t) and (include_self or u.id <> root);
$$;

-- Every registration submitted by `root` or anyone below them, with the
-- same include_assigned meaning as above.
drop function if exists public.s_team_registrations(uuid);
create or replace function public.s_team_registrations(root uuid, include_assigned boolean default false)
returns setof public.s_new_registrations
language sql
stable
set search_path = ''
as $$
  select r.* from public.s_new_registrations r
  where r.submitted_by in (select m.id from public.s_team_members(root, true, include_assigned) m);
$$;

revoke all on function public.s_team_members(uuid, boolean, boolean) from public, anon, authenticated;
revoke all on function public.s_team_registrations(uuid, boolean) from public, anon, authenticated;
grant execute on function public.s_team_members(uuid, boolean, boolean) to service_role;
grant execute on function public.s_team_registrations(uuid, boolean) to service_role;

notify pgrst, 'reload schema';
