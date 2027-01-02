/**
 * How much one customer, and everyone together, may use the AI bot. Past a limit the ordinary menu answers,
 * so nobody is left without a reply and one person cannot use up the day's Groq requests.
 */
export const PER_MINUTE = 6
export const PER_DAY = 30
/** Groq allows 100 requests a day per model on the current plan; this keeps a few in reserve. */
export const TOTAL_PER_DAY = 90

/** The part of a Redis client this needs. */
export interface Counter {
  incr(key: string): Promise<number>
  expire(key: string, seconds: number): Promise<unknown>
}

export type LimitResult = 'ok' | 'customer minute' | 'customer day' | 'total day' | 'unavailable'

/** Counts one message. If the counter cannot be reached the AI stays off: a limit that fails open is no limit. */
export async function checkLimits(counter: Counter, phone: string, now = new Date()): Promise<LimitResult> {
  const minute = Math.floor(now.getTime() / 60_000)
  const day = now.toISOString().slice(0, 10)
  const count = async (key: string, seconds: number) => {
    const used = await counter.incr(key)
    if (used === 1) await counter.expire(key, seconds)
    return used
  }
  try {
    if (await count(`wa_ai:min:${phone}:${minute}`, 120) > PER_MINUTE) return 'customer minute'
    if (await count(`wa_ai:day:${phone}:${day}`, 90_000) > PER_DAY) return 'customer day'
    if (await count(`wa_ai:all:${day}`, 90_000) > TOTAL_PER_DAY) return 'total day'
    return 'ok'
  } catch {
    return 'unavailable'
  }
}
