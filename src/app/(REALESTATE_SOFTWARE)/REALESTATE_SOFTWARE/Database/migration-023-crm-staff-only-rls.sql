-- migration-023: CRM tables are for CRM staff only.
--
-- The CRM and the Real Estate software share one Supabase project and one
-- auth user pool. The CRM tables' policies only asked "is this request
-- signed in?" (auth.role() = 'authenticated'), so ANY Real Estate account —
-- a customer included — could read every lead and edit/delete leads,
-- projects, areas, recipients and CRM settings straight through the public
-- API. CRM membership is a row in public.profiles; that is now what every
-- policy checks.
--
-- Also closes:
--  * handle_new_user() made a CRM profile from raw_user_meta_data, which the
--    person signing up controls — so a public sign-up with
--    {app:'crm', role:'Super Admin'} produced a CRM Super Admin. It now reads
--    raw_app_meta_data, which only the service role can set.
--  * "Users can update their own profile" let a CRM user change their own
--    role column (Admin -> Super Admin). Role/email are now frozen for
--    anyone but the service role.
--  * role_permissions / user_permissions were readable by anonymous callers.
--  * Anonymous inserts into leads / lead_activities (every real write goes
--    through the service role or a signed-in staff member).
-- subscribers keeps its public INSERT: the newsletter form needs it.

create or replace function public.is_crm_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid())
$$;
revoke all on function public.is_crm_staff() from public;
grant execute on function public.is_crm_staff() to authenticated, service_role;

do $$
declare
  t text;
  p record;
  staff_tables text[] := array[
    'areas','crm_modules','lead_activities','lead_statuses','leads','meta_forms',
    'project_areas','projects','report_recipients','role_permissions','roles',
    'subscribers','system_alert_recipients','user_permissions','whatsapp_report_recipients'
  ];
begin
  foreach t in array staff_tables loop
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy "CRM staff only" on public.%I for all to authenticated using (public.is_crm_staff()) with check (public.is_crm_staff())',
      t
    );
  end loop;
end $$;

-- Newsletter sign-up form (anonymous visitors).
create policy "Public can subscribe" on public.subscribers for insert to anon, authenticated with check (true);

-- profiles: own row, or any row for CRM staff (the Users page lists them).
drop policy if exists "Authenticated users can view all profiles" on public.profiles;
drop policy if exists "Users can view their own profile" on public.profiles;
drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Own profile or CRM staff" on public.profiles for select to authenticated
  using (auth.uid() = id or public.is_crm_staff());
create policy "Update own profile" on public.profiles for update to authenticated
  using (auth.uid() = id) with check (auth.uid() = id);

create or replace function public.profiles_freeze_privileged_columns()
returns trigger
language plpgsql
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and current_user not in ('postgres', 'supabase_admin') then
    if new.role is distinct from old.role or new.email is distinct from old.email or new.id is distinct from old.id then
      raise exception 'role and email can only be changed by an administrator';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists profiles_freeze_privileged_columns on public.profiles;
create trigger profiles_freeze_privileged_columns before update on public.profiles
  for each row execute function public.profiles_freeze_privileged_columns();

-- Sign-up can no longer mint a CRM profile from self-supplied metadata.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
BEGIN
  -- Only create a CRM profile row if the user was explicitly created for CRM.
  -- raw_app_meta_data, NOT raw_user_meta_data: the latter is whatever the
  -- person signing up sends. (CRM users are created by the Users page, which
  -- writes the profiles row itself, so this is normally a no-op.)
  IF new.raw_app_meta_data->>'app' = 'crm' THEN
    INSERT INTO public.profiles (id, email, name, phone, role)
    VALUES (
      new.id,
      new.email,
      new.raw_app_meta_data->>'full_name',
      new.raw_app_meta_data->>'phone',
      COALESCE(new.raw_app_meta_data->>'role', 'Admin')
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;
  RETURN new;
END;
$$;

-- Carry the existing "disabled" flag over to app_metadata, which the app now
-- trusts (users can edit their own user_metadata).
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"crm_disabled": true}'::jsonb
where (raw_user_meta_data->>'is_disabled')::boolean is true;
