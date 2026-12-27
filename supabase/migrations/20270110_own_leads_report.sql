-- Reports for people who only see their own leads (Directors): the same counts, over the leads assigned to p_user.
-- p_user null = every lead, as before, so calls with three arguments keep working.
-- Dropped first: a second version with one more argument would make those calls ambiguous.
drop function if exists public.crm_leads_report(timestamptz, timestamptz, text[]);
drop function if exists public.crm_leads_report(timestamptz, timestamptz, text[], uuid);
CREATE FUNCTION public.crm_leads_report(p_start timestamp with time zone, p_end timestamp with time zone, p_source_keys text[] DEFAULT '{}'::text[], p_user uuid DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
AS $function$
  WITH mine AS (
    SELECT * FROM public.leads l
    WHERE p_user IS NULL OR l.id IN (SELECT a.lead_id FROM public.lead_assignments a WHERE a.user_id = p_user)
  ),
  scoped AS (
    SELECT lower(coalesce(nullif(trim(status), ''), 'new')) AS status,
           coalesce(source_page, '') AS source_page,
           coalesce(nullif(trim(project), ''), 'Unspecified') AS project,
           (created_at AT TIME ZONE 'Asia/Kolkata')::date AS day
    FROM mine
    WHERE (p_start IS NULL OR created_at >= p_start) AND (p_end IS NULL OR created_at <= p_end)
  ),
  src AS (SELECT key, match_terms FROM public.lead_sources WHERE key = ANY(p_source_keys)),
  src_hit AS (
    SELECT s.key, count(*) AS n
    FROM src s JOIN scoped l ON (
      EXISTS (SELECT 1 FROM unnest(s.match_terms) t WHERE l.source_page ILIKE '%' || t || '%')
      OR (s.key = 'unassigned' AND (l.source_page = '' OR l.source_page ILIKE 'contact'))
    )
    GROUP BY s.key
  ),
  fu AS (SELECT follow_up_at FROM mine WHERE follow_up_at IS NOT NULL)
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM scoped),
    'by_status', coalesce((SELECT jsonb_agg(jsonb_build_object('key', status, 'count', c) ORDER BY c DESC) FROM (SELECT status, count(*) c FROM scoped GROUP BY status) x), '[]'::jsonb),
    'by_source', coalesce((SELECT jsonb_agg(jsonb_build_object('key', s.key, 'count', coalesce(h.n, 0)) ORDER BY coalesce(h.n,0) DESC) FROM src s LEFT JOIN src_hit h ON h.key = s.key), '[]'::jsonb),
    'unmatched_source', (SELECT count(*) FROM scoped l WHERE NOT EXISTS (
        SELECT 1 FROM src s WHERE EXISTS (SELECT 1 FROM unnest(s.match_terms) t WHERE l.source_page ILIKE '%' || t || '%')
          OR (s.key = 'unassigned' AND (l.source_page = '' OR l.source_page ILIKE 'contact')))),
    'by_project', coalesce((SELECT jsonb_agg(jsonb_build_object('name', project, 'count', c) ORDER BY c DESC) FROM (SELECT project, count(*) c FROM scoped GROUP BY project) x), '[]'::jsonb),
    'daily', coalesce((SELECT jsonb_agg(jsonb_build_object('day', day::text, 'count', c) ORDER BY day) FROM (SELECT day, count(*) c FROM scoped GROUP BY day) x), '[]'::jsonb),
    'follow_up', jsonb_build_object(
      'total', (SELECT count(*) FROM fu),
      'overdue', (SELECT count(*) FROM fu WHERE follow_up_at < now()),
      'due_today', (SELECT count(*) FROM fu WHERE follow_up_at >= now() AND (follow_up_at AT TIME ZONE 'Asia/Kolkata')::date = (now() AT TIME ZONE 'Asia/Kolkata')::date),
      'upcoming', (SELECT count(*) FROM fu WHERE follow_up_at >= now() AND (follow_up_at AT TIME ZONE 'Asia/Kolkata')::date > (now() AT TIME ZONE 'Asia/Kolkata')::date)
    )
  );
$function$;
revoke all on function public.crm_leads_report(timestamptz, timestamptz, text[], uuid) from public, anon, authenticated;
grant execute on function public.crm_leads_report(timestamptz, timestamptz, text[], uuid) to service_role;

notify pgrst, 'reload schema';
