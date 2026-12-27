import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";

const nextConfig: NextConfig = {
  devIndicators: false,
  serverExternalPackages: ['sharp'],
  images: {
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    qualities: [75, 80],
    minimumCacheTTL: 31536000, // 1 year cache for optimized images
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'byroxiesodeyxxsalgsf.supabase.co',
        port: '',
        pathname: '/storage/v1/object/public/**',
      },
      {
        protocol: 'https',
        hostname: 'cdn.sanity.io',
        port: '',
        pathname: '/images/**',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'img.youtube.com',
        port: '',
        pathname: '/vi/**',
      },
    ],
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'Cross-Origin-Opener-Policy',
            value: 'same-origin',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            // Deliberately narrow: the public site loads GTM, Meta, YouTube
            // and Sanity, so a script-src allow-list needs its own rollout.
            // These directives block clickjacking, <base> hijacking and
            // plugin content without touching any third-party script.
            key: 'Content-Security-Policy',
            value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
          },
        ],
      },
      {
        // The staff calling app: opened as an Android app on phones, always the newest one, not for search engines
        source: '/downloads/bhuwanta-caller.apk',
        headers: [
          { key: 'Content-Type', value: 'application/vnd.android.package-archive' },
          { key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
      ...['/shabad-open-plots', '/projects/arudra'].map((source) => ({
        // Tag Assistant needs its opener connection on these public test pages.
        // Keep strict isolation for normal visits and all authenticated routes.
        source,
        has: [{ type: 'query' as const, key: 'tracking_debug', value: '1' }],
        headers: [
          { key: 'Cross-Origin-Opener-Policy', value: 'unsafe-none' },
        ],
      })),
    ];
  },
  async rewrites() {
    return [
      { source: '/favicon.ico', destination: '/api/branding/asset/favicon.ico' },
      { source: '/favicon.png', destination: '/api/branding/asset/favicon.png' },
      { source: '/icon.png', destination: '/api/branding/asset/icon.png' },
      { source: '/apple-touch-icon.png', destination: '/api/branding/asset/apple-touch-icon.png' },
      { source: '/logo.png', destination: '/api/branding/asset/logo.png' },
      { source: '/logo-badge.png', destination: '/api/branding/asset/logo-badge.png' },
      { source: '/logo-icon.png', destination: '/api/branding/asset/logo-icon.png' },
      { source: '/logo-square.png', destination: '/api/branding/asset/logo-square.png' },
      { source: '/Bg_Removed_bdcp.png', destination: '/api/branding/asset/Bg_Removed_bdcp.png' },
    ];
  },
  async redirects() {
    return [
      { source: '/projects/vian-valley', destination: '/projects/vian-vally', permanent: true },
      { source: '/projects/s-v-kanaka-maple-homes', destination: '/projects/sv-kanaka-maple-homes', permanent: true },
      // The WhatsApp Leads page was removed: those leads are on the Leads page (old bookmarks)
      { source: '/crm/whatsapp', destination: '/crm/leads', permanent: false },
      {
        source: '/login',
        destination: '/REALESTATE_SOFTWARE/login',
        permanent: false,
      },
    ];
  },
};

export default withSentryConfig(nextConfig, {
  // For all available options, see:
  // https://github.com/getsentry/sentry-webpack-plugin#options

  org: "bhuwanta",
  project: "website",

  // Only print logs for uploading source maps in CI
  silent: !process.env.CI,

  // For all available options, see:
  // https://docs.sentry.io/platforms/javascript/guides/nextjs/manual-setup/

  // Upload a larger set of source maps for prettier stack traces (increases build time)
  widenClientFileUpload: true,


  // Route browser requests to Sentry through a Next.js rewrite to circumvent ad-blockers.
  // This can increase your server load as well as your Sentry bill.
  tunnelRoute: "/monitoring",


  // Set the sourcemaps options
  sourcemaps: {
    // Deletes the source maps after they've been uploaded to Sentry
    deleteSourcemapsAfterUpload: true,
  },

});
