import { createSign } from 'node:crypto'
import { DIAL_SECONDS } from '@/lib/calls/shared'

/**
 * Sends the "dial" signal to a company phone through Firebase Cloud Messaging (HTTP v1).
 * Server only. FIREBASE_SERVICE_ACCOUNT = the service account JSON, plain or base64.
 */

interface ServiceAccount { project_id: string; client_email: string; private_key: string }

function serviceAccount(): ServiceAccount | null {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT || '').trim()
  if (!raw) return null
  try {
    const j = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'))
    if (!j.project_id || !j.client_email || !j.private_key) return null
    return { ...j, private_key: String(j.private_key).replace(/\\n/g, '\n') }
  } catch { return null }
}

/** What the phone app needs to receive signals. These are public identifiers, not secrets. */
export function androidFirebaseConfig() {
  const sa = serviceAccount()
  const appId = (process.env.FIREBASE_ANDROID_APP_ID || '').trim()
  const apiKey = (process.env.FIREBASE_ANDROID_API_KEY || process.env.NEXT_PUBLIC_FIREBASE_API_KEY || '').trim()
  // An Android app id is 1:<sender id>:android:<hash>
  const senderId = /^\d+:(\d+):android:[0-9a-f]+$/.exec(appId)?.[1]
  if (!sa || !apiKey || !senderId) return null
  return { projectId: sa.project_id, appId, apiKey, senderId }
}
export const pushConfigured = () => androidFirebaseConfig() !== null

let cached: { token: string; until: number; account: string } | null = null

async function accessToken(sa: ServiceAccount): Promise<string> {
  if (cached && cached.account === sa.client_email && cached.until > Date.now()) return cached.token
  const now = Math.floor(Date.now() / 1000)
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  })}`
  const assertion = `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(sa.private_key).toString('base64url')}`
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    signal: AbortSignal.timeout(8000),
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok || !j.access_token) throw new Error(`Firebase login failed (${res.status}).`)
  cached = { token: j.access_token, until: Date.now() + (Number(j.expires_in || 3600) - 300) * 1000, account: sa.client_email }
  return j.access_token
}

/**
 * Only the call id travels in the signal. The phone must claim it from our server to learn the
 * number, so an old, repeated or forged signal can never make it dial.
 */
export async function sendDialSignal(pushToken: string, callId: string): Promise<{ ok: true } | { ok: false; gone: boolean }> {
  const sa = serviceAccount()
  if (!sa) return { ok: false, gone: false }
  try {
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await accessToken(sa)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: { token: pushToken, data: { type: 'dial', callId }, android: { priority: 'HIGH', ttl: `${DIAL_SECONDS}s` } } }),
      signal: AbortSignal.timeout(8000),
    })
    if (res.ok) return { ok: true }
    const text = await res.text()
    console.error('Dial signal refused by Firebase:', res.status, text.slice(0, 300))
    return { ok: false, gone: res.status === 404 || text.includes('UNREGISTERED') }
  } catch (e) {
    console.error('Dial signal failed:', e instanceof Error ? e.message : e)
    return { ok: false, gone: false }
  }
}
