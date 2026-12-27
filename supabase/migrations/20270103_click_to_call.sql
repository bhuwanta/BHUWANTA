-- Click to call from the CRM, with the phone's own call recordings stored in Google Drive.
-- Every table here is server-only: RLS on, no policies, no grants. The app reads and writes
-- them with the service role, after its own permission check.

-- Same rule as phoneMatchKey() in src/lib/lead-phone.ts. Keep the two in step.
create or replace function public.lead_phone_key(p text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select case
    when length(d) < 10 then ''
    when length(d) = 10 then '+91' || d
    else '+' || d
  end
  from (select regexp_replace(regexp_replace(coalesce(p, ''), '\D', '', 'g'), '^0+', '') as d) x
$$;
create index if not exists leads_phone_key_idx on public.leads (public.lead_phone_key(phone));

-- One company phone per CRM user. The phone holds the token; only its hash is stored here.
create table if not exists public.call_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  token_hash text not null unique,
  model text not null default '',
  android_version text not null default '',
  app_version text not null default '',
  push_token text,
  health jsonb not null default '{}'::jsonb,
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists call_devices_one_active on public.call_devices (user_id) where revoked_at is null;

-- "Pair phone" codes: single use, five minutes.
create table if not exists public.call_pairing_codes (
  code_hash text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.lead_calls (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references public.leads(id) on delete set null,
  -- '' = hidden number
  phone_key text not null default '',
  user_id uuid references public.profiles(id) on delete set null,
  user_name text not null default '',
  device_id uuid references public.call_devices(id) on delete set null,
  -- The phone's own id for the call, so a retried report never makes a second row.
  device_call_key text,
  direction text not null check (direction in ('outgoing', 'incoming')),
  source text not null default 'phone' check (source in ('crm', 'phone')),
  -- requested: signal sent. dialing: the phone took it. ended: finished. failed: never dialled.
  status text not null default 'requested' check (status in ('requested', 'dialing', 'ended', 'failed')),
  fail_reason text,
  requested_at timestamptz not null default now(),
  expires_at timestamptz,
  started_at timestamptz,
  ended_at timestamptz,
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  result text check (result in ('answered', 'interested', 'call_later', 'no_answer', 'busy_off', 'not_interested', 'wrong_number')),
  note text,
  noted_at timestamptz,
  -- none: nobody spoke. pending: waiting for the phone. missing: the phone found no file.
  recording_status text not null default 'none'
    check (recording_status in ('none', 'pending', 'uploading', 'saved', 'missing', 'needs_check', 'deleted')),
  recording_name text,
  recording_mime text,
  recording_size bigint,
  drive_file_id text,
  recording_saved_at timestamptz,
  recording_deleted_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists lead_calls_device_key on public.lead_calls (device_id, device_call_key) where device_call_key is not null;
-- A double click or a second tab cannot send two dial signals to one phone.
create unique index if not exists lead_calls_one_request on public.lead_calls (device_id) where status = 'requested';
create index if not exists lead_calls_phone_idx on public.lead_calls (phone_key, requested_at desc);
create index if not exists lead_calls_lead_idx on public.lead_calls (lead_id) where lead_id is not null;
create index if not exists lead_calls_user_idx on public.lead_calls (user_id, requested_at desc);
create index if not exists lead_calls_recording_idx on public.lead_calls (recording_status, requested_at);

-- Who played, downloaded or deleted a recording, and when.
create table if not exists public.call_recording_access_log (
  id bigint generated always as identity primary key,
  call_id uuid not null references public.lead_calls(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  user_name text not null default '',
  action text not null check (action in ('play', 'download', 'delete')),
  created_at timestamptz not null default now()
);
create index if not exists call_recording_access_log_call_idx on public.call_recording_access_log (call_id, created_at desc);

-- The one connected Google account. The refresh token is encrypted by the app (secret-box.ts).
create table if not exists public.google_drive_connection (
  id boolean primary key default true check (id),
  email text not null default '',
  refresh_token_enc text not null,
  root_folder_id text,
  last_error text,
  connected_by uuid references public.profiles(id) on delete set null,
  connected_at timestamptz not null default now()
);

-- Drive ids are reserved before the folder is made, so two phones can never create the same day twice.
create table if not exists public.call_recording_folders (
  day date primary key,
  folder_id text not null,
  ready boolean not null default false
);

alter table public.call_devices enable row level security;
alter table public.call_pairing_codes enable row level security;
alter table public.lead_calls enable row level security;
alter table public.call_recording_access_log enable row level security;
alter table public.google_drive_connection enable row level security;
alter table public.call_recording_folders enable row level security;
revoke all on public.call_devices, public.call_pairing_codes, public.lead_calls,
  public.call_recording_access_log, public.google_drive_connection, public.call_recording_folders from anon, authenticated;

-- Recordings page: one row per phone number, latest call first. A number that becomes a lead later
-- moves to the Leads tab by itself, because the lead is looked up by number each time.
create or replace function public.crm_call_groups(
  p_leads boolean, p_search text default null, p_from timestamptz default null, p_to timestamptz default null,
  p_user uuid default null, p_result text default null, p_lead_status text default null,
  p_direction text default null, p_limit integer default 50, p_offset integer default 0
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
      l.source_page as l_source, l.status as l_status, l.follow_up_at as l_follow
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
    and (p_search is null or p_search = ''
      or position(lower(p_search) in lower(coalesce(j.l_name, ''))) > 0
      or (regexp_replace(p_search, '\D', '', 'g') <> '' and position(regexp_replace(p_search, '\D', '', 'g') in j.phone_key) > 0))
  order by c.at desc, j.phone_key
  limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)
$$;
revoke all on function public.crm_call_groups(boolean, text, timestamptz, timestamptz, uuid, text, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.crm_call_groups(boolean, text, timestamptz, timestamptz, uuid, text, text, text, integer, integer) to service_role;

-- Only the Super Admin deletes leads. The buttons and actions already say so, but the old
-- "CRM staff only" policy let any CRM login delete them by calling the database directly.
create or replace function public.is_crm_super_admin() returns boolean
language sql stable security definer set search_path = 'public' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'Super Admin')
$$;
drop policy if exists "CRM staff only" on public.leads;
drop policy if exists "CRM staff read leads" on public.leads;
drop policy if exists "CRM staff add leads" on public.leads;
drop policy if exists "CRM staff change leads" on public.leads;
drop policy if exists "Super Admin deletes leads" on public.leads;
create policy "CRM staff read leads" on public.leads for select to authenticated using (public.is_crm_staff());
create policy "CRM staff add leads" on public.leads for insert to authenticated with check (public.is_crm_staff());
create policy "CRM staff change leads" on public.leads for update to authenticated using (public.is_crm_staff()) with check (public.is_crm_staff());
create policy "Super Admin deletes leads" on public.leads for delete to authenticated using (public.is_crm_super_admin());

notify pgrst, 'reload schema';
