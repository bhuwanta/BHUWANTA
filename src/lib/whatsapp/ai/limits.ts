/**
 * How much one customer may use the AI bot. Past a limit the ordinary menu answers, so nobody is left without a
 * reply and one person cannot use up the day's AI requests. The AI services themselves say when an account runs out.
 */
export const PER_MINUTE = 6
export const PER_DAY = 30

/** The part of a Redis client this needs. */
export interface Counter {
  incr(key: string): Promise<number>
  expire(key: string, seconds: number): Promise<unknown>
}

export type LimitResult = 'ok' | 'customer minute' | 'customer day' | 'unavailable'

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
    return 'ok'
  } catch {
    return 'unavailable'
  }
}
