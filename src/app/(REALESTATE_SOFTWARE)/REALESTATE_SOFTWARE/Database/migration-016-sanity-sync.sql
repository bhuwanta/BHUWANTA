-- Migration 016: link areas/projects to their Sanity source records.
--
-- Areas & Projects now sync automatically from the website's Sanity
-- content (areas = projectCategory documents, projects = entries of the
-- `projects` page document). sanity_id is the stable key that sync
-- matches on, so renaming something in Sanity updates the existing row
-- (keeping its prices, Director assignments and registrations) instead
-- of creating a duplicate. NULL = created by hand in the software.
ALTER TABLE public.s_areas    ADD COLUMN IF NOT EXISTS sanity_id text;
ALTER TABLE public.s_projects ADD COLUMN IF NOT EXISTS sanity_id text;
CREATE UNIQUE INDEX IF NOT EXISTS s_areas_sanity_id_key    ON public.s_areas (sanity_id)    WHERE sanity_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS s_projects_sanity_id_key ON public.s_projects (sanity_id) WHERE sanity_id IS NOT NULL;

-- Areas/projects deliberately deleted in the software. Sync skips these
-- Sanity ids so a deletion sticks instead of being re-imported on the
-- next load. Written by deleteAreaAction / deleteProjectAction.
CREATE TABLE IF NOT EXISTS public.s_sanity_sync_ignored (
  sanity_id text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('area', 'project')),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.s_sanity_sync_ignored ENABLE ROW LEVEL SECURITY;
