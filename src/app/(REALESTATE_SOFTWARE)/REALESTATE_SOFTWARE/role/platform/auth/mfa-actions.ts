'use server'

import { Ratelimit } from '@upstash/ratelimit'
import { createClient, createServiceClient } from '@/lib/supabase/server'
import { redis } from '@/lib/redis'
import { getMfaMode } from '@/lib/mfa/mode'
import { aalFromAccessToken, hasVerifiedTotp, mfaRequirement } from '@/lib/mfa/policy.mjs'
import { roleHomePath } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/role-home'

// Code guesses: 5 per 5 minutes per person. Supabase also rate-limits
// verification on its side; this is the application's own brake.
const mfaRateLimiter = redis
  ? new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(5, '5 m'), analytics: true, prefix: 'ratelimit:bdcp-mfa' })
  : null

/** Who is calling, from the real session — never from the client. Works
 *  for a password-only (aal1) session too: that is exactly who needs the
 *  MFA screens. */
async function mfaSubject() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null
  const admin = createServiceClient()
  const { data: profile } = await admin.from('s_realestate_users').select('role, is_active').eq('id', user.id).maybeSingle()
  if (!profile || profile.is_active === false) return null
  const {
    data: { session },
  } = await supabase.auth.getSession()
  return {
    supabase,
    admin,
    user,
    role: profile.role as string,
    aal: aalFromAccessToken(session?.access_token),
    mode: await getMfaMode(supabase),
    hasFactor: hasVerifiedTotp(user),
  }
}

async function overLimit(userId: string) {
  if (!mfaRateLimiter) return false
  const { success } = await mfaRateLimiter.limit(userId)
  return !success
}

const TOO_MANY = 'Too many attempts. Please wait a few minutes and try again.'
const BAD_CODE = 'That code is not correct. Check your authenticator app and try again.'

function verifiedFactorId(user: { factors?: { id: string; factor_type: string; status: string }[] | null }) {
  return (user.factors || []).find((f) => f.factor_type === 'totp' && f.status === 'verified')?.id ?? null
}

/** What the MFA screen and the Settings card need to know. */
export async function getMyMfaStatusAction() {
  const s = await mfaSubject()
  if (!s) return { success: false as const, error: 'Not signed in.' }
  const requirement = mfaRequirement({ mode: s.mode, role: s.role, hasVerifiedFactor: s.hasFactor })
  return {
    success: true as const,
    mode: s.mode,
    enrolled: s.hasFactor,
    requirement,
    satisfied: requirement === 'none' || s.aal === 'aal2',
    // Turning MFA off yourself is blocked while IT requires it for staff.
    canDisable: s.mode !== 'required' || s.role === 'customer',
    homePath: roleHomePath(s.role),
  }
}

/** Starts authenticator setup: returns the QR code and the typed-in secret. */
export async function startMfaEnrollAction() {
  try {
    const s = await mfaSubject()
    if (!s) return { success: false as const, error: 'Not signed in.' }
    if (s.mode === 'off') return { success: false as const, error: 'Multi-factor authentication is turned off.' }
    if (s.hasFactor) return { success: false as const, error: 'An authenticator app is already set up.' }

    // An abandoned earlier attempt leaves an unverified factor behind; clear it.
    for (const f of s.user.factors || []) {
      if (f.factor_type === 'totp' && f.status !== 'verified') await s.supabase.auth.mfa.unenroll({ factorId: f.id })
    }
    const { data, error } = await s.supabase.auth.mfa.enroll({
      factorType: 'totp',
      issuer: 'Bhuwanta',
      friendlyName: `Authenticator ${new Date().toISOString()}`,
    })
    if (error || !data) return { success: false as const, error: error?.message || 'Could not start setup.' }
    return { success: true as const, factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret }
  } catch (e: any) {
    console.error('startMfaEnrollAction', e)
    return { success: false as const, error: 'Could not start setup.' }
  }
}

/** Confirms setup with a first code. No backup codes by design: a lost
 *  phone is handled only by IT ("Reset two-step sign-in"). */
export async function verifyMfaEnrollAction(factorId: string, code: string) {
  try {
    const s = await mfaSubject()
    if (!s) return { success: false as const, error: 'Not signed in.' }
    if (await overLimit(s.user.id)) return { success: false as const, error: TOO_MANY }
    const owns = (s.user.factors || []).some((f) => f.id === factorId && f.factor_type === 'totp')
    if (!owns) return { success: false as const, error: 'Setup expired. Please start again.' }

    const { error } = await s.supabase.auth.mfa.challengeAndVerify({ factorId, code: code.replace(/\s/g, '') })
    if (error) return { success: false as const, error: BAD_CODE }

    return { success: true as const, homePath: roleHomePath(s.role) }
  } catch (e: any) {
    console.error('verifyMfaEnrollAction', e)
    return { success: false as const, error: 'Could not verify the code.' }
  }
}

/** Sign-in step: the 6-digit code from the authenticator app. */
export async function verifyMfaLoginAction(code: string) {
  try {
    const s = await mfaSubject()
    if (!s) return { success: false as const, error: 'Your session expired. Please sign in again.' }
    const factorId = verifiedFactorId(s.user as any)
    if (!factorId) return { success: false as const, error: 'No authenticator app is set up for this account.' }
    if (await overLimit(s.user.id)) return { success: false as const, error: TOO_MANY }

    const { error } = await s.supabase.auth.mfa.challengeAndVerify({ factorId, code: code.replace(/\s/g, '') })
    if (error) return { success: false as const, error: BAD_CODE }
    return { success: true as const, redirectPath: roleHomePath(s.role) }
  } catch (e: any) {
    console.error('verifyMfaLoginAction', e)
    return { success: false as const, error: 'Could not verify the code.' }
  }
}

/** Settings: turn your own authenticator off (needs a current code). */
export async function disableMyMfaAction(code: string) {
  try {
    const s = await mfaSubject()
    if (!s) return { success: false as const, error: 'Not signed in.' }
    if (s.aal !== 'aal2') return { success: false as const, error: 'Please verify with your authenticator first.' }
    if (s.mode === 'required' && s.role !== 'customer') return { success: false as const, error: 'IT requires multi-factor authentication, so it cannot be turned off.' }
    const factorId = verifiedFactorId(s.user as any)
    if (!factorId) return { success: false as const, error: 'No authenticator app is set up.' }
    if (await overLimit(s.user.id)) return { success: false as const, error: TOO_MANY }

    const { error: vErr } = await s.supabase.auth.mfa.challengeAndVerify({ factorId, code: code.replace(/\s/g, '') })
    if (vErr) return { success: false as const, error: BAD_CODE }
    const { error } = await s.supabase.auth.mfa.unenroll({ factorId })
    if (error) return { success: false as const, error: error.message }
    return { success: true as const }
  } catch (e: any) {
    console.error('disableMyMfaAction', e)
    return { success: false as const, error: 'Could not turn off authenticator.' }
  }
}

