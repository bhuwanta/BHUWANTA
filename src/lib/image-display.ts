/**
 * Display corrections for specific uploaded images. sanityFetch (src/lib/sanity.ts) applies them to every CMS
 * result, so pages, link previews (og:image) and structured data all use the corrected image.
 *
 * The Collaborate County listing image (a 1428 × 728 family-and-house graphic, uploaded with its bottom row of
 * stat cards sliced through) is replaced everywhere by Bhuwanta's Shabad poster about the planned Isha Yoga
 * centre, at the user's request. Uploading a new listing image in Sanity gives a new asset id, and this
 * replacement then no longer applies.
 */
const REPLACEMENTS: Record<string, string> = {
  '13576863588442c05ff826aa0dc97e4ba6092ed7': '/images/shabad-isha-yoga-centre.jpg',
}

/** Size and crop anchor (CSS object-position) of local images used above. */
const LOCAL_IMAGES: Record<string, { width: number; height: number; position: string }> = {
  '/images/shabad-isha-yoga-centre.jpg': { width: 1122, height: 1402, position: '50% 30%' },
}

/** A whole Sanity image URL: its file name is `<asset id>-<width>x<height>.<ext>`, optionally followed by a query. */
const SANITY_IMAGE = /^https:\/\/cdn\.sanity\.io\/images\/[^/?#]+\/[^/?#]+\/([a-f0-9]+)-(\d+)x(\d+)\.[a-z]+(?:[?#]|$)/i

/** The URL to display: the original, or the replacement for an asset listed above. */
export function displayImageUrl(url: string): string
export function displayImageUrl(url: string | null | undefined): string | undefined
export function displayImageUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined
  const match = url.match(SANITY_IMAGE)
  return (match && REPLACEMENTS[match[1]]) || url
}

/** Width and height of an image as displayed, or null when unknown. */
export function displayImageSize(url: string | null | undefined): { width: number; height: number } | null {
  if (!url) return null
  const shown = displayImageUrl(url)
  const local = LOCAL_IMAGES[shown]
  if (local) return { width: local.width, height: local.height }
  const match = shown.match(SANITY_IMAGE)
  return match ? { width: Number(match[2]), height: Number(match[3]) } : null
}

/** The CSS object-position for showing a picture in a frame that crops it, or undefined (centred). */
export function displayImagePosition(url: string | null | undefined): string | undefined {
  return url ? LOCAL_IMAGES[displayImageUrl(url)]?.position : undefined
}

/** A copy of a CMS query result in which every Sanity image URL has been passed through displayImageUrl. */
export function correctImageUrls<T>(data: T): T {
  if (typeof data === 'string') return (SANITY_IMAGE.test(data) ? displayImageUrl(data) : data) as T
  if (Array.isArray(data)) return data.map(item => correctImageUrls(item)) as T
  if (data !== null && typeof data === 'object') {
    return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, correctImageUrls(value)])) as T
  }
  return data
}

/** A Sanity image URL resized to `width`, keeping any parameters it already has. Other URLs are returned as is. */
export function sanityImageAtWidth(url: string, width: number): string {
  if (!SANITY_IMAGE.test(url)) return url
  const out = new URL(url)
  out.searchParams.set('w', String(width))
  out.searchParams.set('auto', 'format')
  return out.href
}
