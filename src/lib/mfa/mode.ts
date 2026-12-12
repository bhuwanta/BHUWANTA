import type { SupabaseClient } from '@supabase/supabase-js'
import { redis } from '@/lib/redis'
import { isMfaMode, type MfaMode } from './policy.mjs'

const CACHE_KEY = 'bdcp:mfa-mode'
const CACHE_SECONDS = 30

// Last mode successfully read in this process, used only if a later read
// fails, so a database blip doesn't silently switch MFA off.
let lastKnown: MfaMode | null = null

/**
 * The MFA mode IT picked ('off' | 'optional' | 'required'). Cached in Redis
 * for a few seconds so it costs no database call on most requests.
 * `supabase` is any client that may read s_security_settings (the visitor's
 * own signed-in client works — signed-in users can read it).
 */
export async function getMfaMode(supabase: SupabaseClient): Promise<MfaMode> {
  try {
    if (redis) {
      const cached = await redis.get<string>(CACHE_KEY)
      if (isMfaMode(cached)) return cached
    }
  } catch {
    // cache trouble is not a reason to fail a request
  }

  const { data, error } = await supabase.from('s_security_settings').select('mfa_mode').eq('id', 1).maybeSingle()
  if (error) {
    // Table not created yet (migration 018 not applied): MFA doesn't exist yet.
    if (error.code === '42P01' || error.code === 'PGRST205') return 'off'
    // Any other failure: keep the last known mode; with none, fail CLOSED.
    return lastKnown ?? 'required'
  }
  const mode: MfaMode = isMfaMode(data?.mfa_mode) ? data.mfa_mode : 'off'
  lastKnown = mode
  try {
    if (redis) await redis.set(CACHE_KEY, mode, { ex: CACHE_SECONDS })
  } catch {
    // ignore
  }
  return mode
}

/** Drop the cached mode right after IT changes it. */
export async function clearMfaModeCache() {
  lastKnown = null
  try {
    if (redis) await redis.del(CACHE_KEY)
  } catch {
    // ignore
  }
}
