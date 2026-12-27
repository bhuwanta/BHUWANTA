import { NextResponse } from 'next/server'
import { getCrmStaff } from '@/lib/auth/permissions'
import { DriveError, connectDrive } from '@/lib/google-drive'
import { verifyDirectState } from '@/lib/meta-direct-state'
import { resolveSiteUrl } from '@/lib/meta-config'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const url = new URL(request.url)
  const origin = resolveSiteUrl(request.headers.get('x-forwarded-host') || request.headers.get('host') || url.host, request.headers.get('x-forwarded-proto'))
  const back = (q: Record<string, string>) => NextResponse.redirect(`${origin}/crm/modules?${new URLSearchParams(q)}`)

  const started = verifyDirectState(url.searchParams.get('state'))
  const staff = await getCrmStaff()
  if (!started || !staff || staff.id !== started.userId || !staff.isSuperAdmin) {
    return back({ drive_error: 'The login expired or was not started from this CRM. Please press Connect Google Drive again.' })
  }
  const code = url.searchParams.get('code')
  if (!code) return back({ drive_error: 'Google login was cancelled.' })
  try {
    const { email } = await connectDrive(code, `${origin}/api/auth/google-drive/callback`, staff.id)
    return back({ drive_connected: email || 'yes' })
  } catch (e) {
    if (!(e instanceof DriveError)) console.error('Google Drive connect failed:', e)
    return back({ drive_error: e instanceof DriveError ? e.message : 'Could not connect Google Drive. Please try again.' })
  }
}
