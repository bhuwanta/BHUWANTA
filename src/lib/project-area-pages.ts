/**
 * The area landing page for each project, keyed by every slug the project is reachable under.
 *
 * When a project is switched off in Sanity ("Show on website"), its own pages (/projects/<slug> and the 3D view)
 * send visitors here with a temporary (307) redirect instead of answering 404. Blog posts, guides and llms.txt link
 * to these project pages in many places; without the redirect every one of those links became a dead end. The
 * redirect is temporary, so switching the project back on restores its page with no other change.
 */
const AREA_PAGE_BY_PROJECT: Record<string, string> = {
  'collaborate-county': '/shabad-open-plots',
  'vian-vally': '/shabad-open-plots',
  'vian-valley': '/shabad-open-plots',
  'tjr-township': '/sangareddy-open-plots',
  'vaibhav-county': '/sadashivpet-open-plots',
  'sv-kanaka-maple-homes': '/yadagirigutta-open-plots',
  's-v-kanaka-maple-homes': '/yadagirigutta-open-plots',
}

/** Area page for a project slug; the projects list when the project has no area page. */
export function areaPageForProject(slug?: string | null): string {
  return (slug && AREA_PAGE_BY_PROJECT[slug.toLowerCase().trim()]) || '/projects'
}
