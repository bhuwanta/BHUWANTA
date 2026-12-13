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

/**
 * Where the site-wide "Free Site Visit" button goes on a project whose own
 * enquiry form is switched off. Without this it pointed at #book-visit on a
 * page that has no such form, so the button did nothing. The Shabad page's
 * booking form lists Collaborate County and has no WhatsApp button.
 */
const VISIT_FORM_FALLBACK: Record<string, string> = {
  'collaborate-county': '/shabad-open-plots#book-visit',
}

export function visitFormFallback(slug?: string | null): string | null {
  if (!slug || !contactButtonsOff(slug)) return null
  return VISIT_FORM_FALLBACK[slug] ?? '/#book-visit'
}
