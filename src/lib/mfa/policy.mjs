// MFA rules, kept as plain JS (no imports) so the Next.js proxy, the server
// code and the node:test suite all share exactly one implementation.
//
// Modes (set by IT in the Modules page, stored in s_security_settings):
//   off      – nobody is asked for a code, even people who set up an app.
//   optional – only people who set up an app are asked for a code.
//   required – every staff role must have an app and give a code. Customers
//              are not forced to enrol, but are asked if they chose to.

export const MFA_MODES = ['off', 'optional', 'required']

/** @param {unknown} v @returns {v is 'off'|'optional'|'required'} */
export function isMfaMode(v) {
  return typeof v === 'string' && MFA_MODES.includes(v)
}

/**
 * What this person must do before they may use the software.
 * @param {{ mode: 'off'|'optional'|'required', role: string, hasVerifiedFactor: boolean }} input
 * @returns {'none'|'verify'|'enroll'}
 */
export function mfaRequirement({ mode, role, hasVerifiedFactor }) {
  if (mode === 'optional') return hasVerifiedFactor ? 'verify' : 'none'
  if (mode === 'required') {
    if (hasVerifiedFactor) return 'verify'
    return role === 'customer' ? 'none' : 'enroll'
  }
  return 'none'
}

/**
 * @param {{ mode: 'off'|'optional'|'required', role: string, hasVerifiedFactor: boolean, aal: string }} input
 * @returns {{ requirement: 'none'|'verify'|'enroll', satisfied: boolean }}
 */
export function mfaGate({ mode, role, hasVerifiedFactor, aal }) {
  const requirement = mfaRequirement({ mode, role, hasVerifiedFactor })
  return { requirement, satisfied: requirement === 'none' || aal === 'aal2' }
}

/** Reads the `aal` claim ("aal1" password only, "aal2" code verified) from a
 *  Supabase access token. Callers must already have validated the token
 *  (auth.getUser does); this only decodes it. */
export function aalFromAccessToken(token) {
  try {
    if (!token) return 'aal1'
    const part = token.split('.')[1]
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'))
    return JSON.parse(json).aal === 'aal2' ? 'aal2' : 'aal1'
  } catch {
    return 'aal1'
  }
}

/** True when the Supabase user has a verified authenticator-app factor. */
export function hasVerifiedTotp(user) {
  return (user?.factors || []).some((f) => f.factor_type === 'totp' && f.status === 'verified')
}
