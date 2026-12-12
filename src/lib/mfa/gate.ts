import type { SupabaseClient, User } from '@supabase/supabase-js'
import { getMfaMode } from './mode'
import type { MfaMode } from './policy.mjs'
import { aalFromAccessToken, hasVerifiedTotp, mfaGate } from './policy.mjs'

/**
 * Does this signed-in person still owe a second factor?
 * `user` must already be validated (auth.getUser). The session's `aal`
 * claim says whether the code step was passed: "aal1" = password only.
 */
export async function evaluateMfaGate(supabase: SupabaseClient, user: User, role: string, knownMode?: MfaMode) {
  const mode = knownMode ?? (await getMfaMode(supabase))
  if (mode === 'off') return { mode, requirement: 'none' as const, satisfied: true, aal: 'aal1' as const }
  const {
    data: { session },
  } = await supabase.auth.getSession()
  const aal = aalFromAccessToken(session?.access_token)
  const gate = mfaGate({ mode, role, hasVerifiedFactor: hasVerifiedTotp(user), aal })
  return { mode, aal, ...gate }
}
