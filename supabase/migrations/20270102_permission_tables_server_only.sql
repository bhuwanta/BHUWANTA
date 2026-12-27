-- Who may open what (Modules → Access Control) is changed only by the server, after its own
-- Super Admin check. The "CRM staff only" policies let ANY CRM login write these three tables
-- straight from the browser, so a Telecaller could give themselves edit access to everything.
-- The app reads and writes them with the service role only, so no policy is needed.
drop policy if exists "CRM staff only" on public.user_permissions;
drop policy if exists "CRM staff only" on public.role_permissions;
drop policy if exists "CRM staff only" on public.roles;
alter table public.user_permissions enable row level security;
alter table public.role_permissions enable row level security;
alter table public.roles enable row level security;
revoke all on public.user_permissions, public.role_permissions, public.roles from anon, authenticated;
