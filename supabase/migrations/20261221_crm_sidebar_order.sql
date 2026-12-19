-- Per-user CRM sidebar order (same idea as BDCP's s_user_preferences, migration 017).
--
-- Each CRM user can reorder their own sidebar menu from Settings. Stored server-side so it
-- follows them to any device. sidebar_order holds menu ids ('leads', 'meta', ...). It only
-- ever REORDERS: a menu the person isn't allowed to see is never added by it, and one missing
-- from the list (e.g. a new module) still shows, after the saved ones. NULL / no row = default.
CREATE TABLE IF NOT EXISTS public.crm_user_preferences (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  sidebar_order text[],
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Read/written only through server actions with the service role.
ALTER TABLE public.crm_user_preferences ENABLE ROW LEVEL SECURITY;
