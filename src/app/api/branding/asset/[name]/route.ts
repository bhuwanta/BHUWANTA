import { NextRequest, NextResponse } from 'next/server'
import { getPublicBranding } from '@/lib/branding-public'
import { BRANDING_PUBLIC_ASSET_NAMES, type PublicBranding } from '@/lib/branding-types'
import { renderFallbackIco, renderFallbackPng } from '@/lib/branding-server'

export const dynamic = 'force-dynamic'

function pickTarget(name: string, branding: PublicBranding): {
  url: string
  contentType: string
  fallbackSize: number
  solid?: boolean
  isIco?: boolean
} {
  switch (name) {
    case 'favicon.ico':
      return {
        url: branding.faviconIcoUrl,
        contentType: 'image/vnd.microsoft.icon',
        fallbackSize: 48,
        isIco: true,
      }
    case 'icon-16.png':
      return { url: branding.icon16Url, contentType: 'image/png', fallbackSize: 16 }
    case 'icon-32.png':
      return { url: branding.icon32Url, contentType: 'image/png', fallbackSize: 32 }
    case 'favicon.png':
    case 'icon.png':
    case 'icon-192.png':
    case 'logo-192.png':
      return { url: branding.icon192Url, contentType: 'image/png', fallbackSize: 192 }
    case 'apple-touch-icon.png':
      return { url: branding.appleIconUrl, contentType: 'image/png', fallbackSize: 180, solid: true }
    case 'logo-512-solid.png':
    case 'logo-badge.png':
      return { url: branding.logoSolidUrl || branding.logoUrl, contentType: 'image/png', fallbackSize: 512, solid: true }
    case 'logo.png':
    case 'logo-512.png':
    case 'logo-icon.png':
    case 'logo-square.png':
    case 'Bg_Removed_bdcp.png':
    default:
      return { url: branding.logoUrl, contentType: 'image/png', fallbackSize: 512 }
  }
}

/**
 * Public, unauthenticated branding asset endpoint (also receives rewrites for legacy
 * `/favicon.ico`, `/logo.png`, `/apple-touch-icon.png`, etc.).
 * Never breaks old sent emails or crawlers: falls back to a crisp code-generated monogram.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ name: string }> }
) {
  const { name } = await context.params
  if (!name || !BRANDING_PUBLIC_ASSET_NAMES.has(name)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const branding = await getPublicBranding()
  const requestedVersion = request.nextUrl.searchParams.get('v')
  const isImmutable = Boolean(requestedVersion && requestedVersion === branding.version && branding.version !== 'default')

  const cacheControl = isImmutable
    ? 'public, max-age=31536000, immutable'
    : 'public, max-age=60, stale-while-revalidate=300'

  const target = pickTarget(name, branding)
  const etag = `"brand-${branding.version}-${name}"`

  if (request.headers.get('if-none-match') === etag) {
    return new NextResponse(null, { status: 304, headers: { ETag: etag, 'Cache-Control': cacheControl } })
  }

  let body: Buffer | null = null
  let contentType = target.contentType

  if (target.url && /^https:\/\//i.test(target.url)) {
    try {
      const upstream = await fetch(target.url, { signal: AbortSignal.timeout(8000) })
      if (upstream.ok) {
        body = Buffer.from(await upstream.arrayBuffer())
        contentType = target.isIco ? 'image/vnd.microsoft.icon' : (upstream.headers.get('content-type') || target.contentType)
      }
    } catch {
      body = null
    }
  }

  if (!body) {
    body = target.isIco
      ? await renderFallbackIco(branding.name)
      : await renderFallbackPng(target.fallbackSize, branding.name, { solid: target.solid })
    contentType = target.isIco ? 'image/vnd.microsoft.icon' : 'image/png'

    // A logo is uploaded but couldn't be fetched just now. Without an ETag and
    // uncached, browsers and the Android app don't keep the stand-in as the logo.
    if (target.url) {
      return new NextResponse(new Uint8Array(body), {
        status: 200,
        headers: { 'Content-Type': contentType, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
      })
    }
  }

  return new NextResponse(new Uint8Array(body), {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
      ETag: etag,
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
