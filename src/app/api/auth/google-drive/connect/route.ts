import { NextResponse } from 'next/server'
import { getCrmStaff } from '@/lib/auth/permissions'
import { driveConfigured, driveLoginUrl } from '@/lib/google-drive'
import { signDirectState } from '@/lib/meta-direct-state'
import { resolveSiteUrl } from '@/lib/meta-config'

export const dynamic = 'force-dynamic'

/** "Connect Google Drive": sends the signed-in Super Admin to Google to pick the account that keeps recordings. */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const origin = resolveSiteUrl(request.headers.get('x-forwarded-host') || request.headers.get('host') || url.host, request.headers.get('x-forwarded-proto'))
  const back = (msg: string) => NextResponse.redirect(`${origin}/crm/modules?drive_error=${encodeURIComponent(msg)}`)

  const staff = await getCrmStaff()
  if (!staff) return NextResponse.redirect(`${origin}/crm/login`)
  if (!staff.isSuperAdmin) return back('Only the Super Admin can connect Google Drive.')
  if (!driveConfigured()) return back('The Google Drive keys are not set in Vercel yet.')
  let state: string
  try { state = signDirectState(staff.id) } catch { return back('CRON_SECRET is not set in Vercel, so the login cannot be secured.') }
  return NextResponse.redirect(driveLoginUrl(`${origin}/api/auth/google-drive/callback`, state))
}
