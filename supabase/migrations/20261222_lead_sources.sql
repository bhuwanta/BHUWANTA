-- Managed list of lead sources (Modules → Lead Sources). Drives the "Filter by Source" pills and the
-- Source dropdown on /crm/leads. Website, WhatsApp, Meta and Unassigned are built in and can't be deleted;
-- deleting a custom source moves its leads to "Unassigned".
CREATE TABLE IF NOT EXISTS public.lead_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  key text NOT NULL UNIQUE,
  match_terms text[] NOT NULL DEFAULT '{}',   -- lead.source_page ILIKE %term% for the filter
  is_system boolean NOT NULL DEFAULT false,
  sort_order int NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.lead_sources ENABLE ROW LEVEL SECURITY;
INSERT INTO public.lead_sources (name, key, match_terms, is_system, sort_order) VALUES
  ('Meta', 'meta', ARRAY['meta','facebook','instagram'], true, 10),
  ('Website', 'website', ARRAY['website'], true, 20),
  ('WhatsApp', 'whatsapp', ARRAY['whatsapp'], true, 30),
  ('Unassigned', 'unassigned', ARRAY['unassigned'], true, 1000)
ON CONFLICT (key) DO NOTHING;
