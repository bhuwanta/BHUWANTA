import { redis } from '@/lib/redis'
import { getBotKeys } from './key'
import { BOT_MODELS, chatRequest, type Provider } from './providers'

/**
 * How much of each AI service's allowance is used, for Modules → Smart Bot.
 * Groq reports the numbers with every answer, so the last answer of each model is kept.
 * Google does not, so the bot counts its own Gemini answers; anything else using the same project is not in that count.
 */

const QUOTA_KEY = 'wa_ai:quota'
const DAY_MS = 24 * 60 * 60 * 1000
/** Google's free plan, per Flash Lite model (read in AI Studio on 2027-01-02). Paid plans allow more. */
export const GEMINI_FREE_PER_DAY = 500

interface SavedQuota { limit: number; left: number; tokensPerMinute: number; at: number }

export interface Usage { provider: Provider; model: string; headers: Headers; tokens: number; ok: boolean; dayUsedUp: boolean }

export interface ModelQuota {
  provider: Provider
  model: string
  /** Null until known. limit and left are null once Gemini goes past the free plan, as Google does not tell us more. */
  requests: { used: number; limit: number | null; left: number | null } | null
  /** Groq: minutes until every request is back. Gemini: minutes until Google's daily reset. */
  fullInMinutes: number
  /** Tokens the WhatsApp bot used since midnight, India time. */
  tokensToday: number
  /** When Groq last reported. */
  checkedAt: string | null
}

const tokensKey = (now: number) => `wa_ai:tokens:${new Date(now + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10)}`

/** Google's day runs from midnight to midnight in US Pacific time. */
export function googleDay(now = Date.now()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map(p => [p.type, p.value]))
  return { key: `wa_ai:gemini:${parts.year}-${parts.month}-${parts.day}`, resetInMinutes: 24 * 60 - (Number(parts.hour) * 60 + Number(parts.minute)) }
}

export function readQuotaHeaders(headers: Headers, now = Date.now()): SavedQuota | null {
  const number = (name: string) => {
    const value = headers.get(`x-ratelimit-${name}`)
    return value !== null && /^\d+$/.test(value) ? Number(value) : null
  }
  const limit = number('limit-requests'), left = number('remaining-requests')
  if (!limit || left === null) return null
  return { limit, left: Math.min(left, limit), tokensPerMinute: number('limit-tokens') ?? 0, at: now }
}

/** Groq gives requests back little by little (100 a day is one every 14 minutes), so an old number is brought up to date. */
export function quotaNow({ limit, left, at }: SavedQuota, now = Date.now()) {
  const current = Math.min(limit, left + Math.floor(Math.max(0, now - at) * limit / DAY_MS))
  return { limit, left: current, used: limit - current, fullInMinutes: Math.round((limit - current) * DAY_MS / limit / 60_000) }
}

/** Never stops a reply: the numbers are only for display. */
export async function saveUsage(usage: Usage[]): Promise<void> {
  if (!redis || !usage.length) return
  try {
    const now = Date.now()
    const key = tokensKey(now), google = googleDay(now).key
    for (const { provider, model, headers, tokens, ok, dayUsedUp } of usage) {
      if (provider === 'gemini') {
        if (ok) await redis.hincrby(google, model, 1)
        if (ok || dayUsedUp) await redis.hset(google, { [`${model}:used_up`]: dayUsedUp ? 1 : 0 })
      } else {
        const quota = readQuotaHeaders(headers, now)
        if (quota) await redis.hset(QUOTA_KEY, { [model]: quota })
      }
      if (tokens > 0) await redis.hincrby(key, model, tokens)
    }
    await Promise.all([key, google].map(k => redis!.expire(k, 3 * 24 * 60 * 60)))
  } catch {
    console.error('Could not save the AI usage numbers')
  }
}

/** One line per model, in the order the bot tries them. Services without a key are left out. */
export async function getQuota(): Promise<ModelQuota[]> {
  const keys = await getBotKeys()
  const { key: google, resetInMinutes } = googleDay()
  let saved: Record<string, SavedQuota> = {}, tokens: Record<string, number> = {}, gemini: Record<string, number> = {}
  let readable = false
  try {
    if (redis) {
      const [quota, used, counted] = await Promise.all([
        redis.hgetall<Record<string, SavedQuota>>(QUOTA_KEY), redis.hgetall<Record<string, number>>(tokensKey(Date.now())), redis.hgetall<Record<string, number>>(google),
      ])
      saved = quota ?? {}
      tokens = used ?? {}
      gemini = counted ?? {}
      readable = true
    }
  } catch {
    console.error('Could not read the AI usage numbers')
  }
  return BOT_MODELS.filter(m => keys[m.provider]).map(({ provider, id: model }) => {
    const base = { provider, model, tokensToday: Number(tokens[model]) || 0 }
    if (provider === 'gemini') {
      const used = Number(gemini[model]) || 0
      const usedUp = Number(gemini[`${model}:used_up`]) === 1
      const free = used <= GEMINI_FREE_PER_DAY
      return {
        ...base, fullInMinutes: resetInMinutes, checkedAt: null,
        requests: readable ? { used, limit: free ? GEMINI_FREE_PER_DAY : null, left: usedUp ? 0 : free ? GEMINI_FREE_PER_DAY - used : null } : null,
      }
    }
    const now = saved[model] ? quotaNow(saved[model]) : null
    return {
      ...base, fullInMinutes: now?.fullInMinutes ?? 0, checkedAt: saved[model] ? new Date(saved[model].at).toISOString() : null,
      requests: now && { used: now.used, limit: now.limit, left: now.left },
    }
  })
}

/** After a new Groq key: the old numbers may belong to another account. */
export async function forgetQuota(): Promise<void> {
  try { await redis?.del(QUOTA_KEY, 'wa_ai:quota_check') } catch { console.error('Could not clear the AI usage numbers') }
}

/** Asks Groq for fresh numbers. Costs one request per Groq model, so at most once a minute for everyone together. */
export async function checkQuota(fetchFn: typeof fetch = fetch): Promise<'ok' | 'wait' | 'failed'> {
  const { groq } = await getBotKeys()
  if (!redis || !groq) return 'failed'
  if (!await redis.set('wa_ai:quota_check', 1, { nx: true, ex: 60 })) return 'wait'
  const usage = await Promise.all(BOT_MODELS.filter(m => m.provider === 'groq').map(async model => {
    try {
      const [url, init] = chatRequest(model, groq, [{ role: 'user', content: 'hi' }], { type: 'text' }, 8_000)
      const res = await fetchFn(url, { ...init, body: JSON.stringify({ ...JSON.parse(String(init.body)), max_completion_tokens: 1 }) })
      return readQuotaHeaders(res.headers) ? { provider: model.provider, model: model.id, headers: res.headers, tokens: 0, ok: res.ok, dayUsedUp: false } : null
    } catch {
      return null
    }
  }))
  const fresh = usage.filter(item => item !== null)
  await saveUsage(fresh)
  return fresh.length ? 'ok' : 'failed'
}
