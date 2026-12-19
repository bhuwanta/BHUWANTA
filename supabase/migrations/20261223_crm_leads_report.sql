-- Exact lead aggregates for /crm/reports, computed in Postgres over ALL leads in range (no row cap).
-- p_start / p_end are UTC bounds (null = unbounded). Days are bucketed in IST.
-- Source matching mirrors the Leads page filter: a lead counts for a source if its source_page
-- contains any of the source's match_terms (so one lead can count under more than one source).
CREATE OR REPLACE FUNCTION public.crm_leads_report(p_start timestamptz, p_end timestamptz, p_source_keys text[] DEFAULT '{}')
RETURNS jsonb LANGUAGE sql STABLE AS $$
  WITH scoped AS (
    SELECT lower(coalesce(nullif(trim(status), ''), 'new')) AS status,
           coalesce(source_page, '') AS source_page,
           coalesce(nullif(trim(project), ''), 'Unspecified') AS project,
           (created_at AT TIME ZONE 'Asia/Kolkata')::date AS day
    FROM public.leads
    WHERE (p_start IS NULL OR created_at >= p_start) AND (p_end IS NULL OR created_at <= p_end)
  ),
  src AS (
    SELECT key, match_terms FROM public.lead_sources WHERE key = ANY(p_source_keys)
  ),
  src_hit AS (
    SELECT s.key, count(*) AS n
    FROM src s JOIN scoped l ON (
      EXISTS (SELECT 1 FROM unnest(s.match_terms) t WHERE l.source_page ILIKE '%' || t || '%')
      OR (s.key = 'unassigned' AND (l.source_page = '' OR l.source_page ILIKE 'contact'))
    )
    GROUP BY s.key
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM scoped),
    'by_status', coalesce((SELECT jsonb_agg(jsonb_build_object('key', status, 'count', c) ORDER BY c DESC) FROM (SELECT status, count(*) c FROM scoped GROUP BY status) x), '[]'::jsonb),
    'by_source', coalesce((SELECT jsonb_agg(jsonb_build_object('key', s.key, 'count', coalesce(h.n, 0)) ORDER BY coalesce(h.n,0) DESC) FROM src s LEFT JOIN src_hit h ON h.key = s.key), '[]'::jsonb),
    'unmatched_source', (SELECT count(*) FROM scoped l WHERE NOT EXISTS (
        SELECT 1 FROM src s WHERE EXISTS (SELECT 1 FROM unnest(s.match_terms) t WHERE l.source_page ILIKE '%' || t || '%')
          OR (s.key = 'unassigned' AND (l.source_page = '' OR l.source_page ILIKE 'contact')))),
    'by_project', coalesce((SELECT jsonb_agg(jsonb_build_object('name', project, 'count', c) ORDER BY c DESC) FROM (SELECT project, count(*) c FROM scoped GROUP BY project) x), '[]'::jsonb),
    'daily', coalesce((SELECT jsonb_agg(jsonb_build_object('day', day::text, 'count', c) ORDER BY day) FROM (SELECT day, count(*) c FROM scoped GROUP BY day) x), '[]'::jsonb)
  );
$$;
REVOKE ALL ON FUNCTION public.crm_leads_report(timestamptz, timestamptz, text[]) FROM PUBLIC, anon, authenticated;
