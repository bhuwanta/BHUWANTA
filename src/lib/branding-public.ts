import { revalidatePath, revalidateTag, unstable_cache } from 'next/cache'
import { createServiceClient } from '@/lib/supabase/server'
import { redis } from '@/lib/redis'
import {
  BRANDING_CACHE_TAG,
  BRANDING_KEY_ASSETS,
  BRANDING_KEY_LOGO_URL,
  BRANDING_KEY_NAME,
  BRANDING_REDIS_KEY,
  EMPTY_PUBLIC_BRANDING,
  type BrandingAssets,
  type PublicBranding,
} from './branding-types'
import { detectImageMime, safeHttpsUrl } from './branding-validation'

const REDIS_TTL_SECONDS = 300

function parseAssetsJson(raw: string | undefined | null): BrandingAssets | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<BrandingAssets>
    if (!parsed || typeof parsed !== 'object') return null
    const logoUrl = safeHttpsUrl(parsed.logoUrl)
    if (!logoUrl) return null
    return {
      version: String(parsed.version || '1'),
      logoUrl,
      logoSolidUrl: safeHttpsUrl(parsed.logoSolidUrl) || logoUrl,
      icon192Url: safeHttpsUrl(parsed.icon192Url) || logoUrl,
      icon32Url: safeHttpsUrl(parsed.icon32Url) || logoUrl,
      icon16Url: safeHttpsUrl(parsed.icon16Url) || logoUrl,
      appleIconUrl: safeHttpsUrl(parsed.appleIconUrl) || logoUrl,
      faviconIcoUrl: safeHttpsUrl(parsed.faviconIcoUrl),
      sourceUrl: safeHttpsUrl(parsed.sourceUrl) || undefined,
      crop: parsed.crop,
    }
  } catch {
    return null
  }
}

/** Converts raw `crm_settings` rows into a public-safe branding object (strips `sourceUrl`/`crop`). */
export function buildPublicBrandingFromRows(rows: { key: string; value: string }[]): PublicBranding {
  const map = new Map<string, string>()
  for (const row of rows) map.set(row.key, String(row.value || ''))

  const name = (map.get(BRANDING_KEY_NAME) || '').trim()
  const assets = parseAssetsJson(map.get(BRANDING_KEY_ASSETS))
  if (assets) {
    return {
      name,
      version: assets.version,
      logoUrl: assets.logoUrl,
      logoSolidUrl: assets.logoSolidUrl,
      icon192Url: assets.icon192Url,
      icon32Url: assets.icon32Url,
      icon16Url: assets.icon16Url,
      appleIconUrl: assets.appleIconUrl,
      faviconIcoUrl: assets.faviconIcoUrl,
    }
  }

  // Backwards compatibility with legacy single `company_logo_url` row during rollout.
  const legacyUrl = safeHttpsUrl(map.get(BRANDING_KEY_LOGO_URL))
  if (legacyUrl) {
    const tMatch = legacyUrl.match(/[?&]t=(\d+)/)
    return {
      name,
      version: tMatch?.[1] || 'legacy',
      logoUrl: legacyUrl,
      logoSolidUrl: legacyUrl,
      icon192Url: legacyUrl,
      icon32Url: legacyUrl,
      icon16Url: legacyUrl,
      appleIconUrl: legacyUrl,
      faviconIcoUrl: '',
    }
  }

  return { ...EMPTY_PUBLIC_BRANDING, name }
}

async function fetchPublicBrandingFresh(): Promise<PublicBranding> {
  if (redis) {
    try {
      const cached = await redis.get<PublicBranding | string>(BRANDING_REDIS_KEY)
      if (cached) {
        const obj = typeof cached === 'string' ? JSON.parse(cached) : cached
        if (obj && typeof obj === 'object' && 'logoUrl' in obj) {
          return obj as PublicBranding
        }
      }
    } catch {
      // Redis errors fall through cleanly to Supabase.
    }
  }

  try {
    const db = createServiceClient()
    const { data, error } = await db
      .from('crm_settings')
      .select('key, value')
      .in('key', [BRANDING_KEY_NAME, BRANDING_KEY_LOGO_URL, BRANDING_KEY_ASSETS])

    if (error || !data) return { ...EMPTY_PUBLIC_BRANDING }
    const branding = buildPublicBrandingFromRows(data as { key: string; value: string }[])

    if (redis) {
      redis.set(BRANDING_REDIS_KEY, JSON.stringify(branding), { ex: REDIS_TTL_SECONDS }).catch(() => {})
    }
    return branding
  } catch {
    return { ...EMPTY_PUBLIC_BRANDING }
  }
}

/**
 * Cached public branding reader safe for `generateMetadata()`, root layout, ISR pages,
 * Route Handlers, emails, and OG images. Never reads cookies() or headers().
 */
export const getPublicBranding = unstable_cache(
  fetchPublicBrandingFresh,
  ['public-branding-v1'],
  {
    tags: [BRANDING_CACHE_TAG],
    revalidate: 3600,
  }
)

/** Uncached direct read for admin mutations / immediate post-write verification. */
export async function readBrandingSettingsRaw(): Promise<{
  name: string
  legacyLogoUrl: string
  assets: BrandingAssets | null
}> {
  try {
    const db = createServiceClient()
    const { data } = await db
      .from('crm_settings')
      .select('key, value')
      .in('key', [BRANDING_KEY_NAME, BRANDING_KEY_LOGO_URL, BRANDING_KEY_ASSETS])

    const map = new Map<string, string>()
    for (const row of (data || []) as { key: string; value: string }[]) {
      map.set(row.key, String(row.value || ''))
    }
    return {
      name: (map.get(BRANDING_KEY_NAME) || '').trim(),
      legacyLogoUrl: safeHttpsUrl(map.get(BRANDING_KEY_LOGO_URL)),
      assets: parseAssetsJson(map.get(BRANDING_KEY_ASSETS)),
    }
  } catch {
    return { name: '', legacyLogoUrl: '', assets: null }
  }
}

/**
 * Returns the active company logo encoded as a base64 data URL (for jsPDF receipts and OG images),
 * or null when no logo is set or fetching fails.
 */
export async function getActiveLogoDataUrl(options?: { preferSolid?: boolean }): Promise<string | null> {
  try {
    const branding = await getPublicBranding()
    const targetUrl = options?.preferSolid
      ? branding.logoSolidUrl || branding.logoUrl
      : branding.logoUrl
    if (!targetUrl || !/^https:\/\//i.test(targetUrl)) return null

    const res = await fetch(targetUrl, {
      signal: AbortSignal.timeout(8000),
      next: { tags: [BRANDING_CACHE_TAG], revalidate: 3600 },
    })
    if (!res.ok) return null
    const buf = Buffer.from(await res.arrayBuffer())
    const mime = detectImageMime(buf)
    return mime ? `data:${mime};base64,${buf.toString('base64')}` : null
  } catch {
    return null
  }
}

/** Immediately purges Redis, Next.js data cache tag, and layout caches across the entire app. */
export async function invalidateBrandingCache(): Promise<void> {
  if (redis) {
    try {
      await redis.del(BRANDING_REDIS_KEY)
    } catch {
      // Non-fatal: Next.js cache still revalidates immediately.
    }
  }
  try {
    revalidateTag(BRANDING_CACHE_TAG, { expire: 0 })
    revalidatePath('/', 'layout')
    revalidatePath('/manifest.webmanifest')
  } catch {
    // Safe when called from standalone CLI/migration scripts outside Next.js request context.
  }
}
