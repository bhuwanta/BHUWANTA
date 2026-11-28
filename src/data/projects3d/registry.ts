import type { LayoutProjectConfig } from '@/lib/layout3d/types'
import { VIAN_VALLEY_LAYOUT } from '@/data/projects3d/vianValley'
import { OTHER_LAYOUTS } from '@/data/projects3d/otherProjects'

/** Every project with a 3D layout, keyed by every slug it is reachable under. */
const LAYOUTS: Record<string, LayoutProjectConfig> = {
  'vian-vally': VIAN_VALLEY_LAYOUT,
  'vian-valley': VIAN_VALLEY_LAYOUT,
  'shabad-open-plots': VIAN_VALLEY_LAYOUT,
}
for (const p of OTHER_LAYOUTS) {
  LAYOUTS[p.slug] = p
  if (p.sanitySlug) LAYOUTS[p.sanitySlug] = p
}

export function getLayoutProject(slug: string): LayoutProjectConfig | null {
  return LAYOUTS[slug.toLowerCase().trim()] ?? null
}

/** Path of the 3D page for a project slug, or null when the project has no 3D layout yet. */
export function layout3dHref(slug: string | null | undefined): string | null {
  if (!slug) return null
  const p = getLayoutProject(slug)
  return p ? `/projects/${p.slug}/3d` : null
}
