/**
 * Allow only explicit HTTPS document links, returned as-is.
 *
 * PDFs are deliberately NOT routed through the Google Docs viewer: that viewer
 * refuses large files ("file is too large"), which broke big brochures such as
 * Collaborate County's. A direct link lets the browser open or download the
 * file itself, with no size limit.
 */
export function documentDownloadHref(value: string): string | null {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password) return null
    return url.href
  } catch {
    return null
  }
}
