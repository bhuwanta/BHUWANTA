import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { cleanHealth } from '@/lib/calls/shared'
import { phoneFromRequest, phoneRefused, readJson } from '@/lib/calls/phone'

export const dynamic = 'force-dynamic'

/** The phone checks in: still here, still set up, and where to send dial signals. */
export async function POST(request: Request) {
  const phone = await phoneFromRequest(request)
  if (!phone) return phoneRefused()
  const body = await readJson(request)
  const pushToken = typeof body.pushToken === 'string' && /^[\w:.-]{20,1000}$/.test(body.pushToken) ? body.pushToken : null
  const db = createServiceClient()
  // The app keeps one login. A phone paired again with another login leaves the earlier one, so nobody sees a phone that is not theirs.
  if (pushToken) {
    await db.from('call_devices').update({ revoked_at: new Date().toISOString(), push_token: null }).eq('push_token', pushToken).is('revoked_at', null).neq('id', phone.id)
  }
  const { error } = await db.from('call_devices').update({
    health: cleanHealth(body.health), last_seen_at: new Date().toISOString(),
    ...(pushToken ? { push_token: pushToken } : {}), ...(body.appVersion ? { app_version: String(body.appVersion).slice(0, 20) } : {}),
  }).eq('id', phone.id)
  return error ? NextResponse.json({ error: 'try_again' }, { status: 500 }) : NextResponse.json({ ok: true })
}
