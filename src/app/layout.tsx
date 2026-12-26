import type { Metadata, Viewport } from 'next'

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  themeColor: '#00291e',
}

import { Inter } from 'next/font/google'
// Stylesheets are loaded per section: public.css for public pages, globals.css elsewhere.
import { PostHogProvider } from '@/lib/posthog'
import { Toaster } from 'sonner'
import { SpeedInsights } from '@vercel/speed-insights/next'
import { Analytics } from '@vercel/analytics/next'
import { getSiteUrl } from '@/lib/site-url'
import { getPublicBranding } from '@/lib/branding-public'
import { buildIconUrls } from '@/lib/branding-types'
import { BrandingProvider } from '@/components/branding/BrandingProvider'

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
})

export async function generateMetadata(): Promise<Metadata> {
  const branding = await getPublicBranding()
  const icons = buildIconUrls(branding.version)

  return {
    title: {
      default: 'Bhuwanta | Open Plots near Hyderabad',
      template: '%s | Bhuwanta',
    },
    description:
      'Explore open plots in Shabad, Sangareddy, Sadashivpet and Yadagirigutta with Bhuwanta. Request project details, current prices and a site visit.',
    metadataBase: new URL(getSiteUrl()),
    openGraph: {
      type: 'website',
      siteName: 'Bhuwanta',
      locale: 'en_IN',
    },
    twitter: {
      card: 'summary_large_image',
    },
    icons: {
      icon: [
        { url: icons.faviconIco, sizes: '16x16 32x32 48x48', type: 'image/x-icon' },
        { url: icons.icon32, sizes: '32x32', type: 'image/png' },
        { url: icons.icon192, sizes: '192x192', type: 'image/png' },
      ],
      apple: [{ url: icons.appleTouchIcon, sizes: '180x180', type: 'image/png' }],
      shortcut: icons.faviconIco,
    },
  }
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const branding = await getPublicBranding()

  return (
    <html lang="en" data-scroll-behavior="smooth" className="scroll-pt-20 sm:scroll-pt-24">
      <head>
        <link rel="preconnect" href="https://byroxiesodeyxxsalgsf.supabase.co" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://byroxiesodeyxxsalgsf.supabase.co" />
        <link rel="preconnect" href="https://cdn.sanity.io" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://cdn.sanity.io" />
        <link rel="preconnect" href="https://us.i.posthog.com" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://us.i.posthog.com" />
        <link rel="preconnect" href="https://www.googletagmanager.com" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://www.googletagmanager.com" />
      </head>
      <body className={`${inter.variable} font-sans antialiased flex flex-col min-h-screen overflow-x-hidden`}>
        <BrandingProvider initialBranding={branding}>
          <PostHogProvider>
            {children}
            <Toaster richColors position="top-right" />
            <SpeedInsights />
            <Analytics />
          </PostHogProvider>
        </BrandingProvider>
      </body>
    </html>
  )
}
