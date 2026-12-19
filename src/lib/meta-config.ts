/**
 * Meta (Facebook) Lead Ads settings shared by the server and the /connect/meta page.
 * No Node-only imports: this file is also bundled for the browser.
 */

/** Meta Graph API version used for Lead Ads and Facebook Login. Change it here only. */
export const META_GRAPH_VERSION = 'v21.0'
export const META_GRAPH_BASE_URL = `https://graph.facebook.com/${META_GRAPH_VERSION}`

const CANONICAL = 'https://bhuwanta.com'

/**
 * The address Facebook sends people back to after login.
 * Production: always the live domain (never a localhost value copied into hosting).
 * Development: the address the request came in on, so login works on localhost too.
 */
export function resolveSiteUrl(host?: string | null, proto?: string | null): string {
  if (process.env.NODE_ENV === 'production') {
    const configured = (process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || '').trim().replace(/\/+$/, '')
    return configured && !/localhost|127\.0\.0\.1|0\.0\.0\.0/.test(configured) ? configured : CANONICAL
  }
  const h = (host || '').split(',')[0].trim()
  if (h) {
    const p = (proto || '').split(',')[0].trim() || (/^(localhost|127\.0\.0\.1)/.test(h) ? 'http' : 'https')
    return `${p}://${h}`
  }
  return 'http://localhost:3000'
}
