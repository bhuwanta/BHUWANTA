-- Migration 024: get_ancestor_chain (migration 015) is SECURITY DEFINER and
-- was only ever meant for the server. Postgres grants EXECUTE to everyone by
-- default, so anyone holding the public anon key could read the names and
-- roles above any user id. Service role only from here on.
revoke all on function public.get_ancestor_chain(uuid) from public, anon, authenticated;
grant execute on function public.get_ancestor_chain(uuid) to service_role;
