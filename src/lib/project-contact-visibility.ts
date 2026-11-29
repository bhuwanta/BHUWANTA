/**
 * Projects whose WhatsApp and Enquire Now buttons are switched off for now.
 * Remove a slug from this list to bring the buttons back.
 */
const CONTACT_BUTTONS_OFF = new Set(['collaborate-county'])

export function contactButtonsOff(slug?: string | null): boolean {
  return Boolean(slug && CONTACT_BUTTONS_OFF.has(slug))
}

/** True on the project's own pages (/projects/<slug>, its 3D view, videos, ...) */
export function contactButtonsOffForPath(pathname?: string | null): boolean {
  if (!pathname) return false
  return [...CONTACT_BUTTONS_OFF].some((s) => pathname === `/projects/${s}` || pathname.startsWith(`/projects/${s}/`))
}
