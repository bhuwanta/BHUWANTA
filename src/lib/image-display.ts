/**
 * Display corrections for specific uploaded images. sanityFetch (src/lib/sanity.ts) applies them to every CMS
 * result, so pages, link previews (og:image) and structured data all use the corrected image.
 *
 * The Collaborate County listing image (a 1428 × 728 marketing graphic) was uploaded with its bottom row of
 * stat cards already cut through: the labels under "296", "150 – 731" and "HMDA + RERA" are sliced off in the
 * file itself, so every page that showed it showed half-cut text. Sanity's `rect` parameter trims that strip
 * off; the same facts are printed as text beside the image. Uploading the full, uncut graphic in Sanity
 * replaces the asset, and its trim below then no longer applies.
 *
 * `position` is where a frame narrower (or wider) than the picture crops it, as a CSS object-position. That
 * graphic is more than twice as wide as it is tall and the family stands in its left half, so the default
 * centred crop showed half a person in the square location tiles; anchoring the crop near the left keeps
 * the whole family in view.
 */
const ASSET_DISPLAY: Record<
  string,
  { trim?: { left: number; top: number; width: number; height: number }; position?: string }
> = {
  '13576863588442c05ff826aa0dc97e4ba6092ed7': {
    trim: { left: 0, top: 0, width: 1428, height: 640 },
    position: '5% 40%',
  },
}

/** A whole Sanity image URL: its file name is `<asset id>-<width>x<height>.<ext>`, optionally followed by a query. */
const SANITY_IMAGE = /^https:\/\/cdn\.sanity\.io\/images\/[^/?#]+\/[^/?#]+\/([a-f0-9]+)-(\d+)x(\d+)\.[a-z]+(?:[?#]|$)/i

/** The URL to display: the original, or the trimmed version for an asset listed above. */
export function displayImageUrl(url: string): string
export function displayImageUrl(url: string | null | undefined): string | undefined
export function displayImageUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined
  const match = url.match(SANITY_IMAGE)
  const trim = match ? ASSET_DISPLAY[match[1]]?.trim : undefined
  if (!trim) return url
  const out = new URL(url)
  out.searchParams.set('rect', `${trim.left},${trim.top},${trim.width},${trim.height}`)
  return out.href
}

/** Width and height of a Sanity image as displayed (after any trim), or null for other URLs. */
export function displayImageSize(url: string | null | undefined): { width: number; height: number } | null {
  const match = url?.match(SANITY_IMAGE)
  if (!match) return null
  const trim = ASSET_DISPLAY[match[1]]?.trim
  if (trim) return { width: trim.width, height: trim.height }
  return { width: Number(match[2]), height: Number(match[3]) }
}

/** The CSS object-position for showing a picture in a frame that crops it: set for a listed asset, else undefined (centred). */
export function displayImagePosition(url: string | null | undefined): string | undefined {
  const match = url?.match(SANITY_IMAGE)
  return match ? ASSET_DISPLAY[match[1]]?.position : undefined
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

/** A Sanity image URL resized to `width`, keeping any parameters it already has (such as a trim). */
export function sanityImageAtWidth(url: string, width: number): string {
  if (!SANITY_IMAGE.test(url)) return url
  const out = new URL(url)
  out.searchParams.set('w', String(width))
  out.searchParams.set('auto', 'format')
  return out.href
}
