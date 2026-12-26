import sharp from 'sharp'
import { createServiceClient } from '@/lib/supabase/server'
import { buildIcoFromPngs } from './ico'
import {
  BRANDING_ACCENT_COLOR,
  BRANDING_ASSET_FILES,
  BRANDING_BUCKET,
  BRANDING_DEFAULT_BG_COLOR,
  BRANDING_KEY_ASSETS,
  BRANDING_KEY_LOGO_URL,
  BRANDING_MAX_BYTES,
  BRANDING_STORAGE_ALLOWED_MIMES,
  getBrandInitials,
  type BrandingAssets,
  type LogoCropSettings,
  type PublicBranding,
} from './branding-types'
import {
  detectImageMime,
  sanitizeCropSettings,
  sanitizeHexColor,
  selectStaleBrandingPaths,
} from './branding-validation'
import { invalidateBrandingCache, readBrandingSettingsRaw } from './branding-public'

const MAX_INPUT_PIXELS = 40_000_000
const MASTER_SIZE = 512

export interface GeneratedBrandingBundle {
  version: string
  logo512: Buffer
  logo512Solid: Buffer
  logo192: Buffer
  icon32: Buffer
  icon16: Buffer
  appleTouchIcon: Buffer
  faviconIco: Buffer
  sourcePng?: Buffer
  crop: LogoCropSettings
}

function circleMaskSvg(size: number): Buffer {
  const r = size / 2
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${r}" cy="${r}" r="${r}" fill="#ffffff"/></svg>`
  )
}

function hexToRgba(hex: string) {
  const clean = sanitizeHexColor(hex, BRANDING_DEFAULT_BG_COLOR).slice(1)
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
    alpha: 1,
  }
}

/**
 * Validates and generates every PNG/ICO/Apple Touch Icon asset from the cropped master PNG.
 * Strips all EXIF/metadata and guards against decompression bombs via `limitInputPixels`.
 */
export async function generateBrandingBundle(params: {
  croppedPng: Buffer
  sourceImage?: Buffer | null
  cropInput: unknown
  version?: string
}): Promise<GeneratedBrandingBundle> {
  const crop = sanitizeCropSettings(params.cropInput)
  const mime = detectImageMime(params.croppedPng)
  if (!mime) {
    throw new Error('Invalid image format. Only PNG and JPEG images are allowed.')
  }

  const meta = await sharp(params.croppedPng, { limitInputPixels: MAX_INPUT_PIXELS }).metadata()
  if (!meta.width || !meta.height) {
    throw new Error('Could not read image dimensions.')
  }

  const version = params.version || String(Date.now())
  const bgRgba = hexToRgba(crop.bgColor)

  // Normalized 512×512 square base from the cropped circle output.
  const baseResize = sharp(params.croppedPng, { limitInputPixels: MAX_INPUT_PIXELS })
    .rotate()
    .resize(MASTER_SIZE, MASTER_SIZE, { fit: 'cover' })
    .ensureAlpha()

  const baseBuffer =
    crop.bgMode === 'color'
      ? await baseResize.flatten({ background: bgRgba }).ensureAlpha().png().toBuffer()
      : await baseResize.png().toBuffer()

  // Guarantee exact transparent circular mask on every circular emblem & browser icon.
  const logo512 = await sharp(baseBuffer)
    .composite([{ input: circleMaskSvg(MASTER_SIZE), blend: 'dest-in' }])
    .png({ compressionLevel: 9 })
    .toBuffer()

  // Solid flattened 512×512 for jsPDF receipts / legacy email clients that mishandle alpha.
  const logo512Solid = await sharp(logo512)
    .flatten({ background: bgRgba })
    .png({ compressionLevel: 9 })
    .toBuffer()

  // iOS turns transparent apple-touch-icon backgrounds black — always flatten cleanly onto bgColor.
  const appleTouchIcon = await sharp(logo512)
    .resize(156, 156, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .extend({
      top: 12,
      bottom: 12,
      left: 12,
      right: 12,
      background: bgRgba,
    })
    .flatten({ background: bgRgba })
    .png({ compressionLevel: 9 })
    .toBuffer()

  const makeCircularPng = async (size: number) =>
    sharp(logo512)
      .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .composite([{ input: circleMaskSvg(size), blend: 'dest-in' }])
      .png({ compressionLevel: 9 })
      .toBuffer()

  const [logo192, icon48, icon32, icon16] = await Promise.all([
    makeCircularPng(192),
    makeCircularPng(48),
    makeCircularPng(32),
    makeCircularPng(16),
  ])

  const faviconIco = buildIcoFromPngs([
    { size: 16, png: icon16 },
    { size: 32, png: icon32 },
    { size: 48, png: icon48 },
  ])

  let sourcePng: Buffer | undefined
  if (params.sourceImage && params.sourceImage.length > 0) {
    const srcMime = detectImageMime(params.sourceImage)
    if (!srcMime) {
      throw new Error('Source image must be a valid PNG or JPEG.')
    }
    sourcePng = await sharp(params.sourceImage, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
      .png({ compressionLevel: 8 })
      .toBuffer()
  }

  return {
    version,
    logo512,
    logo512Solid,
    logo192,
    icon32,
    icon16,
    appleTouchIcon,
    faviconIco,
    sourcePng,
    crop,
  }
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** Generates a crisp circular monogram PNG when no custom logo is currently uploaded. */
export async function renderFallbackPng(
  size: number,
  companyName?: string | null,
  options?: { solid?: boolean; bgColor?: string }
): Promise<Buffer> {
  const safeSize = Math.max(16, Math.min(512, Math.round(size)))
  const initials = escapeXml(getBrandInitials(companyName))
  const bg = sanitizeHexColor(options?.bgColor, BRANDING_DEFAULT_BG_COLOR)
  const r = safeSize / 2
  const fontSize = Math.round(safeSize * (initials.length > 1 ? 0.38 : 0.48))
  const strokeWidth = Math.max(1, Math.round(safeSize * 0.045))
  const ringR = Math.max(1, r - strokeWidth)

  const rectBg = options?.solid
    ? `<rect width="${safeSize}" height="${safeSize}" fill="${bg}" />`
    : ''

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${safeSize}" height="${safeSize}" viewBox="0 0 ${safeSize} ${safeSize}">
    ${rectBg}
    <circle cx="${r}" cy="${r}" r="${ringR}" fill="${bg}" stroke="${BRANDING_ACCENT_COLOR}" stroke-width="${strokeWidth}" />
    <text x="50%" y="53%" dominant-baseline="middle" text-anchor="middle" fill="${BRANDING_ACCENT_COLOR}" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="${fontSize}">${initials}</text>
  </svg>`

  return sharp(Buffer.from(svg)).resize(safeSize, safeSize).png().toBuffer()
}

export async function renderFallbackIco(companyName?: string | null): Promise<Buffer> {
  const [p16, p32, p48] = await Promise.all([
    renderFallbackPng(16, companyName),
    renderFallbackPng(32, companyName),
    renderFallbackPng(48, companyName),
  ])
  return buildIcoFromPngs([
    { size: 16, png: p16 },
    { size: 32, png: p32 },
    { size: 48, png: p48 },
  ])
}

type StorageClientLike = ReturnType<typeof createServiceClient>

async function ensureBrandingBucket(db: StorageClientLike): Promise<void> {
  const { data: buckets } = await db.storage.listBuckets()
  const existing = (buckets || []).find((b: { id: string; allowed_mime_types?: string[] | null }) => b.id === BRANDING_BUCKET)
  const opts = {
    public: true,
    fileSizeLimit: BRANDING_MAX_BYTES,
    allowedMimeTypes: [...BRANDING_STORAGE_ALLOWED_MIMES],
  }
  if (!existing) {
    await db.storage.createBucket(BRANDING_BUCKET, opts)
    return
  }
  const allowed = existing.allowed_mime_types || []
  const missingMime = BRANDING_STORAGE_ALLOWED_MIMES.some((m) => !allowed.includes(m))
  if (missingMime) {
    await db.storage.updateBucket(BRANDING_BUCKET, opts)
  }
}

/** Recursively lists every object path inside a Supabase Storage bucket (paginated). */
export async function listAllBucketPaths(
  db: StorageClientLike,
  bucket = BRANDING_BUCKET,
  prefix = ''
): Promise<string[]> {
  const results: string[] = []
  const limit = 1000
  let offset = 0

  while (true) {
    const { data, error } = await db.storage.from(bucket).list(prefix, {
      limit,
      offset,
      sortBy: { column: 'name', order: 'asc' },
    })
    if (error || !data || data.length === 0) break

    for (const item of data as { name: string; id: string | null; metadata?: Record<string, unknown> | null }[]) {
      if (!item?.name || item.name === '.emptyFolderPlaceholder') continue
      const fullPath = prefix ? `${prefix}/${item.name}` : item.name
      const isFolder = item.id === null || item.metadata === null
      if (isFolder) {
        const nested = await listAllBucketPaths(db, bucket, fullPath)
        results.push(...nested)
      } else {
        results.push(fullPath)
      }
    }

    if (data.length < limit) break
    offset += limit
  }

  return results
}

async function removePathsInBatches(db: StorageClientLike, paths: string[]): Promise<number> {
  if (!paths.length) return 0
  let deleted = 0
  const batchSize = 100
  for (let i = 0; i < paths.length; i += batchSize) {
    const batch = paths.slice(i, i + batchSize)
    const { error } = await db.storage.from(BRANDING_BUCKET).remove(batch)
    if (!error) deleted += batch.length
  }
  return deleted
}

/**
 * Atomically uploads a new immutable branding version to Supabase Storage (`crm-branding`),
 * updates `public.crm_settings`, purges ALL previous logo objects, and invalidates caches.
 */
export async function saveBrandingLogoBundle(params: {
  croppedPng: Buffer
  sourceImage?: Buffer | null
  useExistingSource?: boolean
  cropInput: unknown
}): Promise<{
  branding: PublicBranding
  assets: BrandingAssets
  deletedOldCount: number
}> {
  const db = createServiceClient()
  await ensureBrandingBucket(db)

  const current = await readBrandingSettingsRaw()

  // Optionally reuse the current active source image when re-adjusting crop without re-uploading.
  let sourceBuffer = params.sourceImage || null
  if (!sourceBuffer && params.useExistingSource && current.assets?.sourceUrl) {
    try {
      const res = await fetch(current.assets.sourceUrl, { signal: AbortSignal.timeout(8000) })
      if (res.ok) sourceBuffer = Buffer.from(await res.arrayBuffer())
    } catch {
      sourceBuffer = null
    }
  }

  const bundle = await generateBrandingBundle({
    croppedPng: params.croppedPng,
    sourceImage: sourceBuffer,
    cropInput: params.cropInput,
  })

  const prefix = `branding/v-${bundle.version}`
  const uploads: { path: string; body: Buffer; contentType: string }[] = [
    { path: `${prefix}/${BRANDING_ASSET_FILES.logo512}`, body: bundle.logo512, contentType: 'image/png' },
    { path: `${prefix}/${BRANDING_ASSET_FILES.logo512Solid}`, body: bundle.logo512Solid, contentType: 'image/png' },
    { path: `${prefix}/${BRANDING_ASSET_FILES.logo192}`, body: bundle.logo192, contentType: 'image/png' },
    { path: `${prefix}/${BRANDING_ASSET_FILES.icon32}`, body: bundle.icon32, contentType: 'image/png' },
    { path: `${prefix}/${BRANDING_ASSET_FILES.icon16}`, body: bundle.icon16, contentType: 'image/png' },
    { path: `${prefix}/${BRANDING_ASSET_FILES.appleTouchIcon}`, body: bundle.appleTouchIcon, contentType: 'image/png' },
    { path: `${prefix}/${BRANDING_ASSET_FILES.faviconIco}`, body: bundle.faviconIco, contentType: 'image/vnd.microsoft.icon' },
  ]
  if (bundle.sourcePng) {
    uploads.push({ path: `${prefix}/${BRANDING_ASSET_FILES.source}`, body: bundle.sourcePng, contentType: 'image/png' })
  }

  const uploadedPaths: string[] = []
  try {
    for (const file of uploads) {
      const { error } = await db.storage.from(BRANDING_BUCKET).upload(file.path, file.body, {
        contentType: file.contentType,
        cacheControl: '31536000',
        upsert: true,
      })
      if (error) {
        throw new Error(`Storage upload failed (${file.path}): ${error.message}`)
      }
      uploadedPaths.push(file.path)
    }
  } catch (err) {
    // Roll back partial new upload so the previous active logo remains untouched.
    if (uploadedPaths.length) {
      await removePathsInBatches(db, uploadedPaths).catch(() => {})
    }
    throw err
  }

  const publicUrl = (fileName: string) =>
    db.storage.from(BRANDING_BUCKET).getPublicUrl(`${prefix}/${fileName}`).data.publicUrl

  const assets: BrandingAssets = {
    version: bundle.version,
    logoUrl: publicUrl(BRANDING_ASSET_FILES.logo512),
    logoSolidUrl: publicUrl(BRANDING_ASSET_FILES.logo512Solid),
    icon192Url: publicUrl(BRANDING_ASSET_FILES.logo192),
    icon32Url: publicUrl(BRANDING_ASSET_FILES.icon32),
    icon16Url: publicUrl(BRANDING_ASSET_FILES.icon16),
    appleIconUrl: publicUrl(BRANDING_ASSET_FILES.appleTouchIcon),
    faviconIcoUrl: publicUrl(BRANDING_ASSET_FILES.faviconIco),
    sourceUrl: bundle.sourcePng ? publicUrl(BRANDING_ASSET_FILES.source) : undefined,
    crop: bundle.crop,
  }

  const now = new Date().toISOString()
  const { error: dbError } = await db.from('crm_settings').upsert(
    [
      { key: BRANDING_KEY_LOGO_URL, value: assets.logoUrl, updated_at: now },
      { key: BRANDING_KEY_ASSETS, value: JSON.stringify(assets), updated_at: now },
    ],
    { onConflict: 'key' }
  )

  if (dbError) {
    await removePathsInBatches(db, uploadedPaths).catch(() => {})
    throw new Error(`Failed to save branding settings: ${dbError.message}`)
  }

  // Delete every previous logo object in the bucket (legacy logo/* and prior branding/v-*/*).
  const allPaths = await listAllBucketPaths(db, BRANDING_BUCKET)
  const stalePaths = selectStaleBrandingPaths(allPaths, `${prefix}/`)
  const deletedOldCount = await removePathsInBatches(db, stalePaths)

  await invalidateBrandingCache()

  const branding: PublicBranding = {
    name: current.name,
    version: assets.version,
    logoUrl: assets.logoUrl,
    logoSolidUrl: assets.logoSolidUrl,
    icon192Url: assets.icon192Url,
    icon32Url: assets.icon32Url,
    icon16Url: assets.icon16Url,
    appleIconUrl: assets.appleIconUrl,
    faviconIcoUrl: assets.faviconIcoUrl,
  }

  return { branding, assets, deletedOldCount }
}

/** Clears DB logo settings, deletes EVERY object in `crm-branding`, and invalidates caches. */
export async function deleteAllBrandingLogos(): Promise<{ deletedCount: number }> {
  const db = createServiceClient()
  const now = new Date().toISOString()

  const { error } = await db.from('crm_settings').upsert(
    [
      { key: BRANDING_KEY_LOGO_URL, value: '', updated_at: now },
      { key: BRANDING_KEY_ASSETS, value: '', updated_at: now },
    ],
    { onConflict: 'key' }
  )
  if (error) {
    throw new Error(`Failed to clear branding settings: ${error.message}`)
  }

  const allPaths = await listAllBucketPaths(db, BRANDING_BUCKET)
  const stalePaths = selectStaleBrandingPaths(allPaths, null)
  const deletedCount = await removePathsInBatches(db, stalePaths)

  await invalidateBrandingCache()
  return { deletedCount }
}
