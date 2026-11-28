import { sanityFetch, hiddenProjectsQuery } from '@/lib/sanity'
import { canonicalProjectSlug } from '@/lib/project-links'

/**
 * Projects an editor turned off in Sanity ("Show on website" = false on a Project Entry).
 * Dynamic pages and lists already filter in GROQ; this covers the routes that live in code
 * (hand-authored project pages, 3D layouts, the sitemap) so one switch hides a project everywhere.
 * Fails open: if Sanity can't be reached, projects stay visible.
 */
export interface HiddenProject {
  name?: string | null
  slug?: string | null
}

const norm = (s?: string | null) => (s ?? '').trim().toLowerCase()

export async function getHiddenProjects(): Promise<HiddenProject[]> {
  try {
    const hidden = await sanityFetch<HiddenProject[] | null>({ query: hiddenProjectsQuery, tags: ['projects'] })
    return Array.isArray(hidden) ? hidden : []
  } catch {
    return []
  }
}

/** Match by slug (alias-aware) or by name prefix, like projectByNameQuery does. */
export function isHidden(hidden: HiddenProject[], ref: { slug?: string; name?: string }): boolean {
  const slug = ref.slug ? canonicalProjectSlug(ref.slug) : ''
  const name = norm(ref.name)
  return hidden.some((h) => {
    if (slug && h.slug && canonicalProjectSlug(h.slug) === slug) return true
    return Boolean(name && h.name && norm(h.name).startsWith(name))
  })
}

export async function isProjectHidden(ref: { slug?: string; name?: string }): Promise<boolean> {
  return isHidden(await getHiddenProjects(), ref)
}
