import '@/app/public.css'
import { LeadAttributionCapture } from '@/components/ui/LeadAttributionCapture'
import { PublicMotion } from '@/components/ui/PublicMotion'
import { Navbar } from '@/components/layout/Navbar'
import { Footer } from '@/components/layout/Footer'
import { DynamicClientComponents } from '@/components/ui/DynamicClientComponents'
import { JsonLd, buildWebSiteSchema, buildLocalBusinessSchema } from '@/components/seo/JsonLd'
import Script from 'next/script'
import { getSiteUrl } from '@/lib/site-url'
import { getPublicBranding } from '@/lib/branding-public'
import { SITE_CONFIG } from '@/lib/site-config'

export default async function PublicLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const siteUrl = getSiteUrl()
  const branding = await getPublicBranding()

  const websiteSchema = buildWebSiteSchema({
    name: branding.name || 'Bhuwanta',
    url: siteUrl,
  })

  const localBusinessSchema = buildLocalBusinessSchema({
    // Project listings reference this @id as their provider, tying each project to the company.
    id: `${siteUrl}/#organization`,
    name: branding.name || SITE_CONFIG.siteName,
    description:
      'Hyderabad real estate company selling HMDA and DTCP approved, RERA registered open plots near Hyderabad, including Collaborate County in Shabad.',
    type: 'RealEstateAgent',
    streetAddress: SITE_CONFIG.schemaStreetAddress,
    city: 'Hyderabad',
    state: 'Telangana',
    postalCode: '500072',
    country: 'IN',
    website: siteUrl,
    logoUrl: branding.logoUrl || undefined,
    sameAsLinks: [
      SITE_CONFIG.socialLinks.linkedin,
      SITE_CONFIG.socialLinks.facebook,
      SITE_CONFIG.socialLinks.instagram,
      SITE_CONFIG.socialLinks.youtube,
    ],
    areaServed: [
      { type: 'State', name: 'Telangana' },
      { type: 'Place', name: 'Shabad, Telangana' },
      { type: 'Place', name: 'Kothur, Telangana' },
      { type: 'Place', name: 'Yadagirigutta, Telangana' },
      { type: 'Place', name: 'Sangareddy, Telangana' },
      { type: 'Place', name: 'Sadashivpet, Telangana' },
    ],
    knowsAbout: [
      'HMDA approved open plots',
      'DTCP approved plots',
      'RERA registered real estate',
      'Open plot investment Telangana',
      'Regional Ring Road growth corridors',
    ],
  })

  return (
    <>
      <JsonLd data={[websiteSchema, localBusinessSchema]} />

      {/* Google Analytics + Google Ads — one gtag.js loader shared by both IDs. */}
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${SITE_CONFIG.googleAnalyticsId}`}
        strategy="afterInteractive"
      />
      <Script id="google-analytics" strategy="afterInteractive">
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){window.dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', '${SITE_CONFIG.googleAnalyticsId}');
          gtag('config', '${SITE_CONFIG.googleAdsId}');
        `}
      </Script>

      {SITE_CONFIG.googleTagManagerId && (
        <Script id="google-tag-manager" strategy="lazyOnload">
          {`
            (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
            new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
            j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
            'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
            })(window,document,'script','dataLayer','${SITE_CONFIG.googleTagManagerId}');
          `}
        </Script>
      )}

      {SITE_CONFIG.metaPixelId && (
        <Script id="meta-pixel" strategy="lazyOnload">
          {`
            !function(f,b,e,v,n,t,s)
            {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
            n.callMethod.apply(n,arguments):n.queue.push(arguments)};
            if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
            n.queue=[];t=b.createElement(e);t.async=!0;
            t.src=v;s=b.getElementsByTagName(e)[0];
            s.parentNode.insertBefore(t,s)}(window, document,'script',
            'https://connect.facebook.net/en_US/fbevents.js');
            fbq('init', '${SITE_CONFIG.metaPixelId}');
            fbq('track', 'PageView');
          `}
        </Script>
      )}

      <div className="public-site flex min-h-screen flex-1 flex-col">
        <a href="#main-content" className="skip-link">Skip to content</a>
        <LeadAttributionCapture />
        <Navbar />
        <PublicMotion />
        <main id="main-content" className="flex-1 flex flex-col">{children}</main>
        <Footer />
        <DynamicClientComponents />
      </div>
    </>
  )
}
