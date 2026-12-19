-- Company-wide CRM settings (key/value): company_name, company_logo_url. Set by the Super Admin in
-- Settings → Company branding; shown in the CRM sidebar. Read/written only via server actions (service role).
CREATE TABLE IF NOT EXISTS public.crm_settings (
  key text PRIMARY KEY,
  value text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.crm_settings ENABLE ROW LEVEL SECURITY;
