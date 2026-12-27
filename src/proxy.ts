import { NextResponse, type NextRequest } from 'next/server'
import { updateSession } from '@/lib/supabase/middleware'
import { REDIRECT_HOSTS, STANDALONE_HOSTS } from '@/lib/standalone-hosts'
import { getSiteUrl } from '@/lib/site-url'

// Only the CRM, the real-estate software and the API need the Supabase
// session: every auth rule in updateSession is for those paths. Running it for
// public pages added a round trip to Supabase Auth before every page view,
// including pages served straight from the cache.
const SESSION_PREFIXES = ['/crm', '/REALESTATE_SOFTWARE', '/api']

function toMainSite(request: NextRequest, pathname: string) {
  // Set the path on the main address instead of joining text: "//other.com" would otherwise leave our site.
  const target = new URL(getSiteUrl())
  target.pathname = pathname
  target.search = request.nextUrl.search
  return NextResponse.redirect(target)
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  // leads. and receipt.bhuwanta.com each open one page. Any other page opened there goes to the
  // main website, so the site and the CRM never appear twice under a second address.
  const host = request.headers.get('host')?.toLowerCase().split(':')[0] ?? ''
  if (REDIRECT_HOSTS[host]) return toMainSite(request, pathname === '/' ? REDIRECT_HOSTS[host] : pathname)
  const page = STANDALONE_HOSTS[host]
  if (page) {
    if (pathname === '/') return NextResponse.rewrite(new URL(page + request.nextUrl.search, request.url))
    if (pathname !== page && request.headers.get('accept')?.includes('text/html')) {
      return toMainSite(request, pathname)
    }
  }
  // Public branding assets (logos, favicons, apple touch icon) must never trigger a Supabase Auth round-trip.
  if (pathname.startsWith('/api/branding')) {
    return NextResponse.next()
  }
  if (!SESSION_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return NextResponse.next()
  }
  return await updateSession(request)
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public folder assets
     * - studio (Sanity Studio)
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$|studio).*)',
  ],
}
