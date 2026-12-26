/**
 * Canonical site configuration snapshotted from the removed Sanity Studio pages
 * (`siteSettings` and `autoresponder`). Brand name and logo always come dynamically
 * from CRM Settings → Branding & Appearance (`getPublicBranding()`).
 */

export const SITE_CONFIG = {
  siteName: 'Bhuwanta Developers',
  tagline: 'Land Today. Landmark Tomorrow.',
  navLinks: [
    { href: '/', label: 'Home' },
    { href: '/about', label: 'About' },
    { href: '/projects', label: 'Projects' },
    { href: '/gallery', label: 'Gallery' },
    { href: '/blog', label: 'Blog' },
  ],
  footerAddressLabel: 'Headquarters',
  footerAddress:
    'Alluri Trade Center, Floor #5, Unit #406, KPHB, Near KPHB Metro Station (opposite to pillar number #761), Hyderabad, Telangana - 500072',
  schemaStreetAddress:
    'Alluri Trade Center, Floor #5, Unit #406, KPHB, Near KPHB Metro Station',
  googleMapsUrl: 'https://maps.app.goo.gl/USjC2iYeGiXbZ5U16',
  footerEmail: 'info@bhuwanta.com',
  copyrightText: 'Bhuwanta. All rights reserved.',
  socialLinks: {
    linkedin: 'https://www.linkedin.com/in/bhuwanta-developer-043591405/',
    facebook: 'https://www.facebook.com/bhuwantadevelopers',
    instagram: 'https://www.instagram.com/bhuwanta_developers/',
    youtube: 'https://www.youtube.com/@BhuwantaDevelopers',
  },
  googleAnalyticsId: process.env.NEXT_PUBLIC_GA_ID || 'G-98QJJZ5DCG',
  googleAdsId: process.env.NEXT_PUBLIC_GOOGLE_ADS_ID || 'AW-18301435119',
  googleTagManagerId: process.env.NEXT_PUBLIC_GTM_ID || '',
  metaPixelId: process.env.NEXT_PUBLIC_META_PIXEL_ID || '',
} as const

export const AUTORESPONDER_CONFIG = {
  fromName: 'Bhuwanta Team',
  fromEmail: process.env.RESEND_FROM_EMAIL || 'info@bhuwanta.com',
  subjectLine: 'Thank you for your interest in Bhuwanta',
  // Stable public URL so previously sent emails never break when old versioned storage assets are purged.
  logoUrl: 'https://bhuwanta.com/api/branding/asset/logo.png',
  messageBody:
    'We have received your inquiry and our team will get back to you shortly.\n\nIn the meantime, feel free to explore our premium open plot projects on our website.',
} as const
