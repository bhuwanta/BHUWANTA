-- Migration 019: staff MFA counts for the IT "Multi-factor Authentication" card,
-- in one query instead of paging through every auth user from the app.
-- Staff = every s_realestate_users row except customers; TEST accounts
-- (@bhuwanta-test.local) are left out. Service role only.
create or replace function public.s_mfa_staff_counts()
returns table (staff_total bigint, staff_enrolled bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select
    count(*) as staff_total,
    count(*) filter (where exists (
      select 1 from auth.mfa_factors f
      where f.user_id = u.id and f.factor_type = 'totp' and f.status = 'verified'
    )) as staff_enrolled
  from public.s_realestate_users u
  join auth.users a on a.id = u.id
  where u.role <> 'customer'
    and coalesce(a.email, '') not ilike '%@bhuwanta-test.local';
$$;

revoke all on function public.s_mfa_staff_counts() from public, anon, authenticated;
grant execute on function public.s_mfa_staff_counts() to service_role;
