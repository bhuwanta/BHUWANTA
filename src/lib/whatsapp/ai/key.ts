import { createClient } from '@supabase/supabase-js'
import { openSecret, sealSecret } from '@/lib/email/secret-box'

/**
 * The Groq key the Super Admin saves in Modules → Smart Bot. Encrypted like the SMTP passwords; the browser only ever
 * sees its last four characters. Without a saved key, GROQ_API_KEY from the server settings is used.
 */
const SETTING = 'groq_api_key'

const db = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { autoRefreshToken: false, persistSession: false },
})

async function savedKey(): Promise<string | null> {
  try {
    const { data, error } = await db().from('crm_settings').select('value').eq('key', SETTING).maybeSingle()
    if (error) throw error
    return data?.value ? openSecret(data.value) : null
  } catch {
    console.error('Could not read the saved Groq key')
    return null
  }
}

export async function getGroqKey(): Promise<string | undefined> {
  return await savedKey() ?? (process.env.GROQ_API_KEY || undefined)
}

export interface GroqKeyInfo { from: 'modules' | 'server' | null; last4: string }

export async function getGroqKeyInfo(): Promise<GroqKeyInfo> {
  const saved = await savedKey()
  const key = saved ?? process.env.GROQ_API_KEY
  return key ? { from: saved ? 'modules' : 'server', last4: key.slice(-4) } : { from: null, last4: '' }
}

/** Saves a key only after Groq accepts it. Returns what went wrong, or null. */
export async function saveGroqKey(input: string, fetchFn: typeof fetch = fetch): Promise<string | null> {
  const key = input.trim()
  if (!/^gsk_[A-Za-z0-9]{20,200}$/.test(key)) return 'That is not a full Groq key. It starts with gsk_ and has no spaces.'
  try {
    // Listing the models checks the key without using any of its requests.
    const res = await fetchFn('https://api.groq.com/openai/v1/models', {
      headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8_000),
    })
    if (res.status === 401 || res.status === 403) return 'Groq did not accept this key. Please copy it again.'
    if (!res.ok) return 'Groq could not check the key just now. Please try again.'
  } catch {
    return 'Could not reach Groq to check the key. Please try again.'
  }
  const { error } = await db().from('crm_settings').upsert({ key: SETTING, value: sealSecret(key), updated_at: new Date().toISOString() }, { onConflict: 'key' })
  if (error) throw error
  return null
}
