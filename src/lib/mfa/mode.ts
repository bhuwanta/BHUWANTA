import type { SupabaseClient } from '@supabase/supabase-js'
import { redis } from '@/lib/redis'
import { isMfaMode, type MfaMode } from './policy.mjs'

const CACHE_KEY = 'bdcp:mfa-mode'
const CACHE_SECONDS = 30
// Same value with no expiry: the fallback when the database can't be read
// right after a server start (before this process has its own lastKnown).
const LAST_GOOD_KEY = 'bdcp:mfa-mode:last-good'
// In-process copy, so most requests cost no network call at all (not even
// Redis). Short, because another server instance may have just changed it.
const MEMORY_MS = 10_000

// Last mode successfully read in this process, used only if a later read
// fails, so a database blip doesn't silently switch MFA off.
let lastKnown: MfaMode | null = null
let memory: { mode: MfaMode; at: number } | null = null

function remember(mode: MfaMode) {
  lastKnown = mode
  memory = { mode, at: Date.now() }
}

/**
 * The MFA mode IT picked ('off' | 'optional' | 'required'). Cached in Redis
 * for a few seconds so it costs no database call on most requests.
 * `supabase` is any client that may read s_security_settings (the visitor's
 * own signed-in client works — signed-in users can read it).
 */
export async function getMfaMode(supabase: SupabaseClient): Promise<MfaMode> {
  if (memory && Date.now() - memory.at < MEMORY_MS) return memory.mode
  try {
    if (redis) {
      const cached = await redis.get<string>(CACHE_KEY)
      if (isMfaMode(cached)) {
        remember(cached)
        return cached
      }
    }
  } catch {
    // cache trouble is not a reason to fail a request
  }

  const read = () => supabase.from('s_security_settings').select('mfa_mode').eq('id', 1).maybeSingle()
  let { data, error } = await read()
  if (error && error.code !== '42P01' && error.code !== 'PGRST205') ({ data, error } = await read()) // one retry for a blip
  if (error) {
    // Table not created yet (migration 018 not applied): MFA doesn't exist yet.
    if (error.code === '42P01' || error.code === 'PGRST205') return 'off'
    // Any other failure: last mode this process saw, else the last good mode
    // stored in Redis, and only with neither do we fail CLOSED.
    if (lastKnown) return lastKnown
    try {
      const lastGood = redis ? await redis.get<string>(LAST_GOOD_KEY) : null
      if (isMfaMode(lastGood)) return lastGood
    } catch {
      // ignore
    }
    return 'required'
  }
  const mode: MfaMode = isMfaMode(data?.mfa_mode) ? data.mfa_mode : 'off'
  await cacheMode(mode)
  return mode
}

async function cacheMode(mode: MfaMode) {
  remember(mode)
  try {
    if (redis) await Promise.all([redis.set(CACHE_KEY, mode, { ex: CACHE_SECONDS }), redis.set(LAST_GOOD_KEY, mode)])
  } catch {
    // ignore
  }
}

/** Store the new mode everywhere right after IT changes it. */
export async function setCachedMfaMode(mode: MfaMode) {
  await cacheMode(mode)
}
