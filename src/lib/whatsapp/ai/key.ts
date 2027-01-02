import { createClient } from '@supabase/supabase-js'
import { openSecret, sealSecret } from '@/lib/email/secret-box'
import { BOT_MODELS, chatRequest, isKeyRefused, PROVIDERS, type BotKeys, type Provider } from './providers'

/**
 * The AI keys the Super Admin saves in Modules → Smart Bot. Encrypted like the SMTP passwords; the browser only ever
 * sees the last four characters. Without a saved key, the one in the server settings (if any) is used.
 */
const ALL = Object.keys(PROVIDERS) as Provider[]

const db = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { autoRefreshToken: false, persistSession: false },
})

async function savedKeys(): Promise<BotKeys> {
  const keys: BotKeys = {}
  try {
    const { data, error } = await db().from('crm_settings').select('key, value').in('key', ALL.map(p => PROVIDERS[p].setting))
    if (error) throw error
    for (const provider of ALL) {
      const value = data?.find(row => row.key === PROVIDERS[provider].setting)?.value
      if (!value) continue
      try { keys[provider] = openSecret(value) } catch { console.error(`Could not open the saved ${PROVIDERS[provider].name} key`) }
    }
  } catch {
    console.error('Could not read the saved AI keys')
  }
  return keys
}

const serverKey = (provider: Provider) => process.env[PROVIDERS[provider].env] || undefined

export async function getBotKeys(): Promise<BotKeys> {
  const saved = await savedKeys()
  return Object.fromEntries(ALL.map(p => [p, saved[p] ?? serverKey(p)]))
}

export interface KeyInfo { from: 'modules' | 'server' | null; last4: string }
export type KeyInfos = Record<Provider, KeyInfo>

export async function getBotKeyInfo(): Promise<KeyInfos> {
  const saved = await savedKeys()
  return Object.fromEntries(ALL.map(p => {
    const key = saved[p] ?? serverKey(p)
    return [p, key ? { from: saved[p] ? 'modules' : 'server', last4: key.slice(-4) } : { from: null, last4: '' }]
  })) as KeyInfos
}

/** Saves a key only after its service accepts it. Returns what went wrong, or null. */
export async function saveBotKey(provider: Provider, input: string, fetchFn: typeof fetch = fetch): Promise<string | null> {
  const { name, baseUrl, keyFormat, keyHint, setting } = PROVIDERS[provider]
  const key = input.trim()
  if (!keyFormat.test(key)) return `That is not a full ${name} key. ${keyHint}`
  try {
    // Groq: listing the models checks the key without using a request. Google's list does not prove that the key may
    // chat, so Gemini gets one real question in the form the bot uses.
    const [url, init]: [string, RequestInit] = provider === 'groq'
      ? [`${baseUrl}/models`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8_000) }]
      : chatRequest(BOT_MODELS.find(m => m.provider === provider)!, key, [{ role: 'user', content: 'Reply with ok.' }], {
        type: 'json_schema', json_schema: { name: 'check', strict: true, schema: { type: 'object', additionalProperties: false, required: ['reply'], properties: { reply: { type: 'string' } } } },
      }, 15_000)
    const res = await fetchFn(url, init)
    const body = res.ok ? null : await res.json().catch(() => null)
    if (isKeyRefused(res.status, body)) return `${name} did not accept this key. Please copy it again.`
    // 429: the key is right, its requests are only used up for now.
    if (!res.ok && res.status !== 429) {
      console.error(`${name} key check: HTTP ${res.status}`)
      return `${name} could not check the key just now (error ${res.status}). Please try again.`
    }
  } catch {
    return `Could not reach ${name} to check the key. Please try again.`
  }
  const { error } = await db().from('crm_settings').upsert({ key: setting, value: sealSecret(key), updated_at: new Date().toISOString() }, { onConflict: 'key' })
  if (error) throw error
  return null
}

/** The bot then skips this service, unless the server settings hold a key for it. */
export async function removeBotKey(provider: Provider): Promise<void> {
  const { error } = await db().from('crm_settings').delete().eq('key', PROVIDERS[provider].setting)
  if (error) throw error
}
