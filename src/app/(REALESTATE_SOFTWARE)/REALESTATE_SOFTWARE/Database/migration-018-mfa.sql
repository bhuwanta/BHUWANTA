-- Migration 018: multi-factor authentication (authenticator app / TOTP).
--
-- s_security_settings holds ONE row: the MFA mode IT picked on the Modules
-- page — 'off' (nobody is asked), 'optional' (users decide; asked only if
-- they set up an app) or 'required' (every staff role must). Defaults to
-- 'off', so applying this migration changes nothing until IT switches it on.
-- Signed-in users may READ it (the proxy checks it with the visitor's own
-- session); only server actions with the service role may write it.
--
-- s_mfa_backup_codes holds one-time backup codes (hashed, never stored in
-- the clear). Using one removes the user's authenticator so they can sign in
-- and set a new one up. Service role only.
CREATE TABLE IF NOT EXISTS public.s_security_settings (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  mfa_mode text NOT NULL DEFAULT 'off' CHECK (mfa_mode IN ('off', 'optional', 'required')),
  updated_by uuid REFERENCES public.s_realestate_users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.s_security_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.s_security_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Signed-in users can read MFA mode" ON public.s_security_settings;
CREATE POLICY "Signed-in users can read MFA mode" ON public.s_security_settings FOR SELECT TO authenticated USING (true);

CREATE TABLE IF NOT EXISTS public.s_mfa_backup_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.s_realestate_users(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS s_mfa_backup_codes_user_idx ON public.s_mfa_backup_codes (user_id);
ALTER TABLE public.s_mfa_backup_codes ENABLE ROW LEVEL SECURITY;
