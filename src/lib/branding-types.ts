/** Shared branding types & constants safe for both browser and server modules. */

export type LogoFitMode = 'fit' | 'fill'
export type LogoBgMode = 'transparent' | 'color'
export type LogoRotation = 0 | 90 | 180 | 270

export interface LogoCropSettings {
  /** Scale multiplier relative to base fit scale (0.25 .. 4.0). */
  zoom: number
  /** Horizontal offset normalized to viewport size (-1 .. 1). */
  panX: number
  /** Vertical offset normalized to viewport size (-1 .. 1). */
  panY: number
  /** Quarter-turn clockwise rotation in degrees. */
  rotation: LogoRotation
  /** Inner circular safe padding percentage (0 .. 30). */
  paddingPct: number
  fitMode: LogoFitMode
  bgMode: LogoBgMode
  /** Valid 6-digit hex color used when bgMode === 'color' and for Apple touch icon flattening. */
  bgColor: string
}

export interface BrandingAssets {
  version: string
  logoUrl: string
  logoSolidUrl: string
  icon192Url: string
  icon32Url: string
  icon16Url: string
  appleIconUrl: string
  faviconIcoUrl: string
  sourceUrl?: string
  crop?: LogoCropSettings
}

/** Public-safe branding payload hydrated into RootLayout and client components. */
export interface PublicBranding {
  name: string
  version: string
  logoUrl: string
  logoSolidUrl: string
  icon192Url: string
  icon32Url: string
  icon16Url: string
  appleIconUrl: string
  faviconIcoUrl: string
}

export interface AdminBranding {
  name: string
  logoUrl: string
  assets: BrandingAssets | null
  crop: LogoCropSettings
  sourceUrl: string
}

export const BRANDING_BUCKET = 'crm-branding'
export const BRANDING_MAX_BYTES = 5 * 1024 * 1024
/** Keep combined multipart request safely under Vercel's 4.5 MB serverless body cap. */
export const BRANDING_MAX_REQUEST_BYTES = 4 * 1024 * 1024
export const BRANDING_ALLOWED_UPLOAD_MIMES = ['image/png', 'image/jpeg', 'image/jpg'] as const
export const BRANDING_STORAGE_ALLOWED_MIMES = [
  'image/png',
  'image/jpeg',
  'image/x-icon',
  'image/vnd.microsoft.icon',
] as const

export const BRANDING_KEY_NAME = 'company_name'
export const BRANDING_KEY_LOGO_URL = 'company_logo_url'
export const BRANDING_KEY_ASSETS = 'company_branding_assets'

export const BRANDING_DEFAULT_BG_COLOR = '#00291e'
export const BRANDING_ACCENT_COLOR = '#c4a55a'

export const DEFAULT_LOGO_CROP: LogoCropSettings = {
  zoom: 1,
  panX: 0,
  panY: 0,
  rotation: 0,
  paddingPct: 0,
  fitMode: 'fit',
  bgMode: 'transparent',
  bgColor: BRANDING_DEFAULT_BG_COLOR,
}

export const EMPTY_PUBLIC_BRANDING: PublicBranding = {
  name: '',
  version: 'default',
  logoUrl: '',
  logoSolidUrl: '',
  icon192Url: '',
  icon32Url: '',
  icon16Url: '',
  appleIconUrl: '',
  faviconIcoUrl: '',
}

export const BRANDING_ASSET_FILES = {
  logo512: 'logo-512.png',
  logo512Solid: 'logo-512-solid.png',
  logo192: 'logo-192.png',
  icon32: 'icon-32.png',
  icon16: 'icon-16.png',
  appleTouchIcon: 'apple-touch-icon.png',
  faviconIco: 'favicon.ico',
  source: 'source.png',
} as const

export const BRANDING_PUBLIC_ASSET_NAMES = new Set<string>([
  'logo.png',
  'logo-badge.png',
  'logo-icon.png',
  'logo-square.png',
  'logo-512.png',
  'logo-512-solid.png',
  'Bg_Removed_bdcp.png',
  'favicon.ico',
  'favicon.png',
  'icon.png',
  'icon-16.png',
  'icon-32.png',
  'icon-192.png',
  'logo-192.png',
  'apple-touch-icon.png',
])

export const BRANDING_CACHE_TAG = 'branding'
export const BRANDING_REDIS_KEY = 'branding:public'
export const BRANDING_BROADCAST_CHANNEL = 'bhuwanta-branding'

/** Extracts 1–2 uppercase initials for the code-generated monogram fallback. */
export function getBrandInitials(name?: string | null): string {
  const cleaned = String(name || '').trim()
  if (!cleaned) return 'B'
  const words = cleaned.split(/\s+/).filter(Boolean)
  if (words.length >= 2) {
    return `${words[0][0] || ''}${words[1][0] || ''}`.toUpperCase() || 'B'
  }
  return cleaned.slice(0, 1).toUpperCase() || 'B'
}

/** Builds the canonical versioned URL map for browser `<link>` icons & manifest. */
export function buildIconUrls(version?: string | null) {
  const v = version && version !== 'default' ? `?v=${encodeURIComponent(version)}` : ''
  return {
    faviconIco: `/api/branding/asset/favicon.ico${v}`,
    icon16: `/api/branding/asset/icon-16.png${v}`,
    icon32: `/api/branding/asset/icon-32.png${v}`,
    icon192: `/api/branding/asset/icon-192.png${v}`,
    logo512: `/api/branding/asset/logo.png${v}`,
    appleTouchIcon: `/api/branding/asset/apple-touch-icon.png${v}`,
  }
}
