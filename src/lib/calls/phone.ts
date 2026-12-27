import { createHash, randomBytes, randomInt } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'

/** The company phone's own login. Server only. The phone never gets a CRM session. */

export const hashSecret = (s: string) => createHash('sha256').update(s).digest('hex')
export const newDeviceToken = () => randomBytes(32).toString('base64url')

// No 0/O, 1/I/L: a telecaller may have to type it.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const PAIRING_MINUTES = 5
export const newPairingCode = () => Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
export const cleanPairingCode = (v: unknown) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20)

export interface PhoneDevice { id: string; user_id: string; push_token: string | null; health: any }

/** The phone making this request, or null when its token is unknown or it was removed. */
export async function phoneFromRequest(request: Request): Promise<PhoneDevice | null> {
  const token = /^Bearer ([A-Za-z0-9_-]{40,60})$/.exec(request.headers.get('authorization') || '')?.[1]
  if (!token) return null
  const { data } = await createServiceClient().from('call_devices')
    .select('id, user_id, push_token, health').eq('token_hash', hashSecret(token)).is('revoked_at', null).maybeSingle()
  return data ?? null
}

/** The phone just spoke to us, so it is on and online. */
export async function phoneSeen(id: string) {
  await createServiceClient().from('call_devices').update({ last_seen_at: new Date().toISOString() }).eq('id', id)
}

/** 401 tells the app it was removed, so it must be paired again. */
export const phoneRefused = () => NextResponse.json({ error: 'unpaired' }, { status: 401 })

export async function readJson(request: Request): Promise<Record<string, any>> {
  try {
    const text = await request.text()
    const j = text.length > 20_000 ? null : JSON.parse(text)
    return j && typeof j === 'object' && !Array.isArray(j) ? j : {}
  } catch { return {} }
}

export const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
