import { NextResponse } from 'next/server'
import { getCrmStaff } from '@/lib/auth/permissions'
import { whyNotConnectMeta } from '@/lib/auth/meta-access'
import { buildMetaOAuthDialogUrl } from '@/lib/meta-scopes'
import { signDirectState } from '@/lib/meta-direct-state'
import { resolveSiteUrl } from '@/lib/meta-config'

export const dynamic = 'force-dynamic'

/** "Connect to Meta" button: sends the Super Admin, or an agent with their own login, to Facebook to log in and pick what to share. */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || url.host
  const origin = resolveSiteUrl(host, request.headers.get('x-forwarded-proto'))
  const back = (msg: string) => NextResponse.redirect(`${origin}/crm/meta?meta_error=${encodeURIComponent(msg)}`)

  const staff = await getCrmStaff()
  if (!staff) return NextResponse.redirect(`${origin}/crm/login`)
  const no = await whyNotConnectMeta(staff)
  if (no) return back(no)

  const appId = (process.env.META_CRM_LEADS_APP_ID || process.env.META_APP_ID)
  if (!appId) return back('The Meta app is not set up yet (META_APP_ID in Vercel).')

  let state: string
  try { state = signDirectState(staff.id) } catch { return back('CRON_SECRET is not set in Vercel, so the login cannot be secured.') }
  return NextResponse.redirect(buildMetaOAuthDialogUrl(appId, `${origin}/api/auth/meta/callback`, state))
}
