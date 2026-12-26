'use server'

import { createClient, createServiceClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { evaluateMfaGate } from '@/lib/mfa/gate'
import { roleHomePath } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/role-home'
import { Ratelimit } from '@upstash/ratelimit'
import { redis } from '@/lib/redis'

// 10 attempts per 15 minutes per email — generous for a real typo, tight
// enough to make password-guessing impractical. Keyed by email (not IP):
// this app's roles hold real payout authority, so the thing worth
// protecting is a specific account being brute-forced, not a shared
// office IP being penalized for one person's mistakes. Falls back to no
// limiting if Upstash isn't configured (redis is null), same as the
// existing contactRateLimiter in lib/redis.ts.
const loginRateLimiter = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(10, '15 m'),
      analytics: true,
      prefix: 'ratelimit:realestate-login',
    })
  : null

export async function loginAction(email: string, password: string) {
  try {
    const normalizedEmail = email.trim().toLowerCase()

    if (loginRateLimiter) {
      const { success } = await loginRateLimiter.limit(normalizedEmail)
      if (!success) {
        return { success: false, error: 'Too many login attempts. Please wait a few minutes and try again.' }
      }
    }

    const supabase = await createClient()
    const supabaseAdmin = createServiceClient()

    const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    })

    if (signInError || !signInData.user) {
      return { success: false, error: 'Invalid login credentials. Please try again.' }
    }

    // Now determine the redirect path
    let redirectPath = '/REALESTATE_SOFTWARE/login'

    // Role-based login
    const { data: userData } = await supabaseAdmin
      .from('s_realestate_users')
      .select('role, is_active')
      .eq('id', signInData.user.id)
      .single()
      
    if (userData && userData.is_active === false) {
      // Every page refuses a deactivated account, so without this the person
      // just landed back on this form with no explanation.
      await supabase.auth.signOut()
      return { success: false, error: 'Your account is deactivated. Please contact your administrator.' }
    }

    if (userData) {
      redirectPath = roleHomePath(userData.role)

      // Password accepted. If this person owes a second factor (a code from
      // their authenticator app, or first-time setup), send them to the MFA
      // step instead of the software. The session so far is password-only
      // and gets no access until the code is verified (see auth.ts).
      const mfa = await evaluateMfaGate(supabase, signInData.user, userData.role as string)
      if (!mfa.satisfied) redirectPath = '/REALESTATE_SOFTWARE/mfa'
    } else {
      // No S_realestate_users row means this account is not a BDCP user —
      // most likely a CRM-only account signing in at the wrong portal, since
      // both portals share one Supabase auth project by design.
      //
      // This used to fall through to '/REALESTATE_SOFTWARE/role/it', pointing
      // a non-member at the IT dashboard. requireRole('it') did bounce them
      // back, so nothing leaked — but the rejection was accidental rather than
      // intended. Refuse here instead, and say why.
      await supabase.auth.signOut()
      return { success: false, error: 'This account does not have BDCP access.' }
    }

    return { success: true, redirectPath }
  } catch (error: any) {
    console.error('Login action error:', error)
    return { success: false, error: error.message || 'An unexpected error occurred' }
  }
}
