import {
  BRANDING_DEFAULT_BG_COLOR,
  DEFAULT_LOGO_CROP,
  type LogoBgMode,
  type LogoCropSettings,
  type LogoFitMode,
  type LogoRotation,
} from './branding-types'

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const JPEG_SIG = [0xff, 0xd8, 0xff]
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i

/** Validates PNG / JPEG by actual magic bytes (never trusts client MIME type). */
export function detectImageMime(buffer: Uint8Array): 'image/png' | 'image/jpeg' | null {
  if (buffer.byteLength >= PNG_SIG.length && PNG_SIG.every((byte, idx) => buffer[idx] === byte)) {
    return 'image/png'
  }
  if (buffer.byteLength >= JPEG_SIG.length && JPEG_SIG.every((byte, idx) => buffer[idx] === byte)) {
    return 'image/jpeg'
  }
  return null
}

/** Validates and clamps a 6-digit hex color string. */
export function sanitizeHexColor(value: unknown, fallback = BRANDING_DEFAULT_BG_COLOR): string {
  const str = String(value || '').trim().toLowerCase()
  return HEX_COLOR_RE.test(str) ? str : fallback
}

/** Clamps and normalizes untrusted crop settings JSON from the client. */
export function sanitizeCropSettings(raw: unknown): LogoCropSettings {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}

  const num = (val: unknown, fallback: number, min: number, max: number): number => {
    const parsed = Number(val)
    if (!Number.isFinite(parsed)) return fallback
    return Math.max(min, Math.min(max, parsed))
  }

  const rawRot = Number(obj.rotation)
  const rotation: LogoRotation =
    rawRot === 90 || rawRot === 180 || rawRot === 270 ? rawRot : 0

  const fitMode: LogoFitMode = obj.fitMode === 'fill' ? 'fill' : 'fit'
  const bgMode: LogoBgMode = obj.bgMode === 'color' ? 'color' : 'transparent'

  return {
    zoom: Number(num(obj.zoom, DEFAULT_LOGO_CROP.zoom, 0.25, 4).toFixed(4)),
    panX: Number(num(obj.panX, DEFAULT_LOGO_CROP.panX, -1, 1).toFixed(5)),
    panY: Number(num(obj.panY, DEFAULT_LOGO_CROP.panY, -1, 1).toFixed(5)),
    rotation,
    paddingPct: Number(num(obj.paddingPct, DEFAULT_LOGO_CROP.paddingPct, 0, 30).toFixed(2)),
    fitMode,
    bgMode,
    bgColor: sanitizeHexColor(obj.bgColor, DEFAULT_LOGO_CROP.bgColor),
  }
}

/**
 * Selects every storage path that should be deleted after publishing a new version
 * (or clearing the logo completely when `keepPrefix` is null).
 */
export function selectStaleBrandingPaths(allPaths: string[], keepPrefix: string | null): string[] {
  const normalizedPrefix = keepPrefix ? (keepPrefix.endsWith('/') ? keepPrefix : `${keepPrefix}/`) : null
  const unique = new Set<string>()
  for (const raw of allPaths) {
    const clean = String(raw || '').replace(/^\/+/, '')
    if (!clean) continue
    if (!normalizedPrefix || !clean.startsWith(normalizedPrefix)) {
      unique.add(clean)
    }
  }
  return Array.from(unique)
}

/** Safely validates that a stored branding asset URL is an HTTPS URL (or empty). */
export function safeHttpsUrl(value: unknown): string {
  const str = String(value || '').trim()
  return /^https:\/\//i.test(str) ? str : ''
}
