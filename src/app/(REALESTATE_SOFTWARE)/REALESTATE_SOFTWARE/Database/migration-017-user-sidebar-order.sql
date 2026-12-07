-- Migration 017: per-user sidebar order.
--
-- Each person can reorder their own sidebar links from Settings (e.g.
-- put My Wallet second). Stored server-side, so it follows them to any
-- device and every login instead of living in one browser.
--
-- sidebar_order holds the links' page paths relative to the role's base
-- ('' = Dashboard, '/wallet', '/registrations', ...). It only ever
-- REORDERS: a link the person isn't allowed to see is never added by it,
-- and a link missing from it (e.g. a module switched on later) still
-- shows, after the saved ones. NULL / no row = the role's default order.
CREATE TABLE IF NOT EXISTS public.s_user_preferences (
  user_id uuid PRIMARY KEY REFERENCES public.s_realestate_users(id) ON DELETE CASCADE,
  sidebar_order text[],
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Read/written only through server actions with the service role.
ALTER TABLE public.s_user_preferences ENABLE ROW LEVEL SECURITY;
