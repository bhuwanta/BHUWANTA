import { redis } from '@/lib/redis'
import { getGroqKey } from './key'
import { BOT_MODELS } from './reply'

/**
 * How much of the Groq allowance is used, for Modules → Smart Bot. Groq has no page to ask; it reports the numbers
 * with every answer, so the last answer of each model is kept. Requests are per day, tokens are per minute.
 */

const QUOTA_KEY = 'wa_ai:quota'
const DAY_MS = 24 * 60 * 60 * 1000

interface SavedQuota { limit: number; left: number; tokensPerMinute: number; at: number }

export interface ModelQuota {
  model: string
  /** Null until this model has answered once. */
  requests: { limit: number; used: number; left: number; fullInMinutes: number } | null
  tokensPerMinute: number | null
  /** Tokens the WhatsApp bot used since midnight, India time. */
  tokensToday: number
  checkedAt: string | null
}

const tokensKey = (now: number) => `wa_ai:tokens:${new Date(now + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10)}`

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
export async function saveUsage(usage: { model: string; headers: Headers; tokens: number }[]): Promise<void> {
  if (!redis || !usage.length) return
  try {
    const now = Date.now()
    const key = tokensKey(now)
    for (const { model, headers, tokens } of usage) {
      const quota = readQuotaHeaders(headers, now)
      if (quota) await redis.hset(QUOTA_KEY, { [model]: quota })
      if (tokens > 0) await redis.hincrby(key, model, tokens)
    }
    await redis.expire(key, 3 * 24 * 60 * 60)
  } catch {
    console.error('Could not save the Groq usage numbers')
  }
}

export async function getQuota(): Promise<ModelQuota[]> {
  let saved: Record<string, SavedQuota> = {}, tokens: Record<string, number> = {}
  try {
    if (redis) {
      const [quota, used] = await Promise.all([
        redis.hgetall<Record<string, SavedQuota>>(QUOTA_KEY), redis.hgetall<Record<string, number>>(tokensKey(Date.now())),
      ])
      saved = quota ?? {}
      tokens = used ?? {}
    }
  } catch {
    console.error('Could not read the Groq usage numbers')
  }
  return BOT_MODELS.map(model => ({
    model,
    requests: saved[model] ? quotaNow(saved[model]) : null,
    tokensPerMinute: saved[model]?.tokensPerMinute || null,
    tokensToday: Number(tokens[model]) || 0,
    checkedAt: saved[model] ? new Date(saved[model].at).toISOString() : null,
  }))
}

/** After a new key: the old numbers may belong to another Groq account. */
export async function forgetQuota(): Promise<void> {
  try { await redis?.del(QUOTA_KEY, 'wa_ai:quota_check') } catch { console.error('Could not clear the Groq usage numbers') }
}

/** Asks Groq for fresh numbers. Costs one request per model, so at most once a minute for everyone together. */
export async function checkQuota(fetchFn: typeof fetch = fetch): Promise<'ok' | 'wait' | 'failed'> {
  const apiKey = await getGroqKey()
  if (!redis || !apiKey) return 'failed'
  if (!await redis.set('wa_ai:quota_check', 1, { nx: true, ex: 60 })) return 'wait'
  const usage = await Promise.all(BOT_MODELS.map(async model => {
    try {
      const res = await fetchFn('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(8_000),
        body: JSON.stringify({ model, messages: [{ role: 'user', content: 'hi' }], max_completion_tokens: 1 }),
      })
      return readQuotaHeaders(res.headers) ? { model, headers: res.headers, tokens: 0 } : null
    } catch {
      return null
    }
  }))
  const fresh = usage.filter(item => item !== null)
  await saveUsage(fresh)
  return fresh.length ? 'ok' : 'failed'
}
