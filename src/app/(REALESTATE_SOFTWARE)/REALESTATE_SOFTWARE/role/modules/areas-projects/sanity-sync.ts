import { client } from '@/lib/sanity'
import { createServiceClient } from '@/lib/supabase/server'

/**
 * Keeps S_areas / S_projects in step with the website's Sanity content
 * (migration 016). Runs automatically before Areas & Projects are read
 * (getAreasAction / getProjectsAction), so editing Sanity is enough —
 * there is no button.
 *
 *   Sanity projectCategory              -> S_areas    (matched on sanity_id)
 *   projects page document's entries[]  -> S_projects (matched on sanity_id)
 *
 * Sanity owns: name, location, Google Maps link, and which area a project
 * is in. The software owns everything else — base price, MRP, Director
 * assignments, registrations — and sync never touches those.
 *
 * Deliberately one-way and additive:
 * - New in Sanity -> created here (a new project is auto-assigned to every
 *   active Director, same as createProjectAction).
 * - Changed in Sanity -> the Sanity-owned fields above are updated.
 * - Removed from Sanity -> left alone here: a project may already carry
 *   registrations and payouts, so deleting it is a manual decision.
 * - Deleted here -> stays deleted (S_sanity_sync_ignored), not re-imported.
 * - Rows created by hand here (sanity_id NULL) are never touched.
 */

const QUERY = `{
  "areas": *[_type == "projectCategory"] { _id, title },
  "projects": *[_type == "projects"][0].projectEntries[] {
    _key, name, location, googleMapsUrl, "areaSanityId": category._ref
  }
}`

// Several reads land together when the page opens (areas + projects in
// parallel), and serverless instances are short-lived — so sync at most
// once per window per instance, and share one in-flight run.
const MIN_INTERVAL_MS = 30_000
let lastRun = 0
let inFlight: Promise<void> | null = null

const clean = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

export function syncAreasProjectsFromSanity(): Promise<void> {
  if (inFlight) return inFlight
  if (Date.now() - lastRun < MIN_INTERVAL_MS) return Promise.resolve()
  inFlight = runSync()
    .catch((error) => {
      // A Sanity outage must never break the page — it just shows what's
      // already in the database.
      console.error('Sanity -> Areas/Projects sync failed:', error)
    })
    .finally(() => {
      lastRun = Date.now()
      inFlight = null
    })
  return inFlight
}

async function runSync() {
  // Straight from the API, not the CDN, so a just-published edit shows
  // on the very next load.
  const data = await client.withConfig({ useCdn: false }).fetch<{
    areas: { _id: string; title?: string }[] | null
    projects: { _key: string; name?: string; location?: string; googleMapsUrl?: string; areaSanityId?: string }[] | null
  }>(QUERY, {}, { cache: 'no-store' })

  const supabaseAdmin = createServiceClient()

  const [{ data: ignoredRows }, { data: areaRows }, { data: projectRows }] = await Promise.all([
    supabaseAdmin.from('s_sanity_sync_ignored').select('sanity_id'),
    supabaseAdmin.from('s_areas').select('id, name, sanity_id').not('sanity_id', 'is', null),
    supabaseAdmin.from('s_projects').select('id, name, location, google_maps_url, area_id, sanity_id').not('sanity_id', 'is', null),
  ])
  const ignored = new Set((ignoredRows || []).map((r: any) => r.sanity_id as string))

  // ---------- Areas ----------
  const areaBySanityId = new Map<string, { id: string; name: string }>()
  ;(areaRows || []).forEach((a: any) => areaBySanityId.set(a.sanity_id as string, { id: a.id as string, name: a.name as string }))

  for (const sa of data.areas || []) {
    const name = clean(sa.title)
    if (!sa._id || !name || ignored.has(sa._id)) continue
    const existing = areaBySanityId.get(sa._id)
    if (!existing) {
      const { data: inserted, error } = await supabaseAdmin.from('s_areas').insert({ name, sanity_id: sa._id }).select('id').single()
      if (error) console.error(`Sanity sync: could not add area "${name}":`, error.message)
      else areaBySanityId.set(sa._id, { id: inserted.id as string, name })
    } else if (existing.name !== name) {
      const { error } = await supabaseAdmin.from('s_areas').update({ name }).eq('id', existing.id)
      if (error) console.error(`Sanity sync: could not rename area to "${name}":`, error.message)
    }
  }

  // ---------- Projects ----------
  const projectBySanityId = new Map<string, any>()
  ;(projectRows || []).forEach((p: any) => projectBySanityId.set(p.sanity_id as string, p))

  let activeDirectorIds: string[] | null = null

  for (const sp of data.projects || []) {
    const name = clean(sp.name)
    if (!sp._key || !name || ignored.has(sp._key)) continue
    // A project whose area isn't here (no category set in Sanity, or the
    // area was deleted in the software) has nowhere to live — skip it.
    const area = sp.areaSanityId ? areaBySanityId.get(sp.areaSanityId) : undefined
    if (!area) continue

    const fields = {
      name,
      location: clean(sp.location) || null,
      google_maps_url: clean(sp.googleMapsUrl) || null,
      area_id: area.id,
    }
    const existing = projectBySanityId.get(sp._key)

    if (!existing) {
      const { data: inserted, error } = await supabaseAdmin
        .from('s_projects')
        .insert({ ...fields, sanity_id: sp._key })
        .select('id')
        .single()
      if (error) {
        console.error(`Sanity sync: could not add project "${name}":`, error.message)
        continue
      }
      if (activeDirectorIds === null) {
        const { data: directors } = await supabaseAdmin.from('s_realestate_users').select('id').eq('role', 'director').eq('is_active', true)
        activeDirectorIds = (directors || []).map((d: any) => d.id as string)
      }
      const directorIds: string[] = activeDirectorIds ?? []
      if (directorIds.length > 0) {
        const { error: mapError } = await supabaseAdmin
          .from('s_director_projects')
          .insert(directorIds.map((directorId) => ({ project_id: inserted.id, director_id: directorId })))
        if (mapError) console.error(`Sanity sync: could not assign Directors to "${name}":`, mapError.message)
      }
    } else if (
      existing.name !== fields.name ||
      (existing.location || null) !== fields.location ||
      (existing.google_maps_url || null) !== fields.google_maps_url ||
      existing.area_id !== fields.area_id
    ) {
      const { error } = await supabaseAdmin.from('s_projects').update(fields).eq('id', existing.id)
      if (error) console.error(`Sanity sync: could not update project "${name}":`, error.message)
    }
  }
}

/** For deleteAreaAction / deleteProjectAction: read the row's Sanity id
 * BEFORE deleting it, then — only once the delete has actually succeeded
 * — record it, so a deliberate deletion of a Sanity-sourced row isn't
 * undone by the next sync, and a failed delete doesn't leave it ignored.
 * Returns null for hand-made rows (no sanity_id). */
export async function getSanityId(table: 's_areas' | 's_projects', id: string): Promise<string | null> {
  const supabaseAdmin = createServiceClient()
  const { data } = await supabaseAdmin.from(table).select('sanity_id').eq('id', id).maybeSingle()
  return (data?.sanity_id as string) || null
}

export async function rememberSanityDeletion(sanityId: string, kind: 'area' | 'project') {
  const supabaseAdmin = createServiceClient()
  await supabaseAdmin.from('s_sanity_sync_ignored').upsert({ sanity_id: sanityId, kind }, { onConflict: 'sanity_id' })
}
