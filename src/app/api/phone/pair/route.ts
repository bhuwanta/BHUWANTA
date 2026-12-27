import { NextResponse } from 'next/server'
import { Ratelimit } from '@upstash/ratelimit'
import { createServiceClient } from '@/lib/supabase/server'
import { redis } from '@/lib/redis'
import { androidFirebaseConfig } from '@/lib/fcm'
import { cleanPairingCode, hashSecret, newDeviceToken, readJson } from '@/lib/calls/phone'
import { staffName } from '@/lib/calls/server'

export const dynamic = 'force-dynamic'

const limiter = redis ? new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(10, '10 m'), prefix: 'ratelimit:phone-pair' }) : null

/** A new phone trades the code from "Pair phone" for its own token. One use, five minutes. */
export async function POST(request: Request) {
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown'
  // A Redis outage must not block pairing: codes are single use and expire on their own.
  const within = limiter ? await limiter.limit(ip).then((r) => r.success, () => true) : true
  if (!within) return NextResponse.json({ error: 'Too many tries. Please wait 10 minutes.' }, { status: 429 })

  const body = await readJson(request)
  const code = cleanPairingCode(body.code)
  const firebase = androidFirebaseConfig()
  if (!firebase) return NextResponse.json({ error: 'Phone calling is not set up on the server yet.' }, { status: 503 })

  const db = createServiceClient()
  const now = new Date().toISOString()
  const { data: pairing } = await db.from('call_pairing_codes').update({ used_at: now })
    .eq('code_hash', hashSecret(code)).is('used_at', null).gt('expires_at', now).select('user_id').maybeSingle()
  if (!pairing) return NextResponse.json({ error: 'This code is wrong or has expired. Make a new one in the CRM.' }, { status: 400 })

  // One phone per person: the new one replaces the old one.
  await db.from('call_devices').update({ revoked_at: now, push_token: null }).eq('user_id', pairing.user_id).is('revoked_at', null)
  const token = newDeviceToken()
  const text = (v: unknown) => String(v || '').replace(/[^\w .()+-]/g, '').slice(0, 80)
  const { error } = await db.from('call_devices').insert({
    user_id: pairing.user_id, token_hash: hashSecret(token), model: text(body.model), android_version: text(body.androidVersion), app_version: text(body.appVersion),
  })
  if (error) return NextResponse.json({ error: 'Could not pair this phone. Please try again.' }, { status: 500 })
  return NextResponse.json({ token, firebase, name: await staffName(db, pairing.user_id) })
}
