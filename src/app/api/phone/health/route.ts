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
  const { error } = await createServiceClient().from('call_devices').update({
    health: cleanHealth(body.health), last_seen_at: new Date().toISOString(),
    ...(pushToken ? { push_token: pushToken } : {}), ...(body.appVersion ? { app_version: String(body.appVersion).slice(0, 20) } : {}),
  }).eq('id', phone.id)
  return error ? NextResponse.json({ error: 'try_again' }, { status: 500 }) : NextResponse.json({ ok: true })
}
