-- Migration 021: sign a user out everywhere. Used when IT resets someone's
-- two-step sign-in (e.g. stolen phone), so browsers where they already
-- entered a code don't stay signed in. Deleting auth.sessions also removes
-- their refresh tokens (cascade); auth.getUser() then rejects the old
-- access token, so the app sends them to login. Service role only.
create or replace function public.s_revoke_user_sessions(target uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare n integer;
begin
  delete from auth.sessions where user_id = target;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.s_revoke_user_sessions(uuid) from public, anon, authenticated;
grant execute on function public.s_revoke_user_sessions(uuid) to service_role;
