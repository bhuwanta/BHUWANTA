import type { MetadataRoute } from 'next'
import { getPublicBranding } from '@/lib/branding-public'
import { buildIconUrls } from '@/lib/branding-types'

export const dynamic = 'force-dynamic'

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const branding = await getPublicBranding()
  const icons = buildIconUrls(branding.version)
  const displayName = branding.name || 'Bhuwanta'

  return {
    name: displayName,
    short_name: displayName.slice(0, 12),
    description: 'Open plots and real estate platform by Bhuwanta.',
    start_url: '/',
    display: 'standalone',
    background_color: '#00291e',
    theme_color: '#00291e',
    icons: [
      {
        src: icons.icon192,
        sizes: '192x192',
        type: 'image/png',
      },
      {
        src: icons.logo512,
        sizes: '512x512',
        type: 'image/png',
      },
      {
        src: icons.appleTouchIcon,
        sizes: '180x180',
        type: 'image/png',
      },
    ],
  }
}
