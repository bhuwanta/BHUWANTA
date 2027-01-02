-- Recordings can be filtered by lead source. Same function with one more optional setting, so the version
-- of the site that is live keeps working. Dropped first: two versions side by side would be ambiguous.
begin;
drop function if exists public.crm_call_groups(boolean, text, timestamptz, timestamptz, uuid, text, text, text, integer, integer);
create or replace function public.crm_call_groups(
  p_leads boolean, p_search text default null, p_from timestamptz default null, p_to timestamptz default null,
  p_user uuid default null, p_result text default null, p_lead_status text default null,
  p_direction text default null, p_limit integer default 50, p_offset integer default 0, p_source text default null
) returns table (
  phone_key text, lead_id uuid, lead_name text, lead_phone text, lead_project text, lead_source text, lead_status text,
  follow_up_at timestamptz, last_call_id uuid, last_at timestamptz, last_direction text, last_duration integer,
  last_result text, last_note text, last_user_name text, call_count bigint, recording_count bigint,
  latest_recording_id uuid, total_count bigint
)
language sql stable set search_path = '' as $$
  with calls as (
    select c.*, coalesce(c.started_at, c.requested_at) as at
    from public.lead_calls c
    where c.status in ('dialing', 'ended')
      and (p_from is null or coalesce(c.started_at, c.requested_at) >= p_from)
      and (p_to is null or coalesce(c.started_at, c.requested_at) <= p_to)
      and (p_user is null or c.user_id = p_user)
      and (p_result is null or c.result = p_result)
      and (p_direction is null or c.direction = p_direction)
  ), grouped as (
    select c.phone_key,
      (array_agg(c.id order by c.at desc))[1] as last_id,
      (array_agg(c.lead_id order by c.at desc) filter (where c.lead_id is not null))[1] as known_lead,
      count(*) as calls,
      count(*) filter (where c.recording_status = 'saved') as recordings,
      (array_agg(c.id order by c.at desc) filter (where c.recording_status = 'saved'))[1] as latest_recording,
      (array_agg(c.note order by c.at desc) filter (where c.note is not null))[1] as latest_note
    from calls c group by c.phone_key
  ), joined as (
    select g.*, l.id as l_id, l.name as l_name, l.phone as l_phone, l.project as l_project,
      l.source_page as l_source, l.status as l_status, l.follow_up_at as l_follow, l.whatsapp_at as l_whatsapp
    from grouped g
    left join lateral (
      select x.* from public.leads x
      where (g.phone_key <> '' and public.lead_phone_key(x.phone) = g.phone_key) or x.id = g.known_lead
      order by (public.lead_phone_key(x.phone) = g.phone_key) desc, x.created_at desc limit 1
    ) l on true
  )
  select j.phone_key, j.l_id, j.l_name, j.l_phone, j.l_project, j.l_source, j.l_status, j.l_follow,
    c.id, c.at, c.direction, c.duration_seconds, c.result, j.latest_note, c.user_name,
    j.calls, j.recordings, j.latest_recording, count(*) over ()
  from joined j join calls c on c.id = j.last_id
  where (j.l_id is not null) = p_leads
    and (p_lead_status is null or j.l_status = p_lead_status)
    -- Same rule as the source filter on the Leads page (sourceParts in crm/leads/actions.ts)
    and (p_source is null or exists (
      select 1 from public.lead_sources s where s.key = p_source and (
        exists (select 1 from unnest(s.match_terms) t where j.l_source ilike '%' || t || '%')
        or (s.key = 'whatsapp' and j.l_whatsapp is not null)
        or (s.key = 'unassigned' and (coalesce(j.l_source, '') = '' or j.l_source ilike 'contact')))))
    and (p_search is null or p_search = ''
      or position(lower(p_search) in lower(coalesce(j.l_name, ''))) > 0
      or (regexp_replace(p_search, '\D', '', 'g') <> '' and position(regexp_replace(p_search, '\D', '', 'g') in j.phone_key) > 0))
  order by c.at desc, j.phone_key
  limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)
$$;
revoke all on function public.crm_call_groups(boolean, text, timestamptz, timestamptz, uuid, text, text, text, integer, integer, text) from public, anon, authenticated;
grant execute on function public.crm_call_groups(boolean, text, timestamptz, timestamptz, uuid, text, text, text, integer, integer, text) to service_role;
commit;
notify pgrst, 'reload schema';
