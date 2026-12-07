'use server'

import { createServiceClient } from '@/lib/supabase/server'
import { sendRecoveryEmail } from '@/lib/emails/resend'
import { getSetPasswordUrl } from '@/lib/site-url'
import { Ratelimit } from '@upstash/ratelimit'
import { redis } from '@/lib/redis'

// Unauthenticated by necessity, so it is the one public door that sends
// email: rate-limited per address (3 / hour) so it can't be used to
// email-bomb someone or burn the daily Resend quota. Same Upstash setup
// as the login limiter; no limiting when Redis isn't configured.
const recoveryRateLimiter = redis
  ? new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(3, '1 h'), analytics: true, prefix: 'ratelimit:realestate-recovery' })
  : null

export async function sendRecoveryEmailAction(rawEmail: string) {
  try {
    const email = (rawEmail || '').trim().toLowerCase()
    // Same "pretend it worked" answer for every non-delivery case below,
    // so this can't be used to discover which emails have accounts.
    if (!email || email.length > 254 || !email.includes('@')) return { success: true }

    if (recoveryRateLimiter) {
      const { success } = await recoveryRateLimiter.limit(email)
      if (!success) return { success: false, error: 'Too many reset requests for this email. Please wait an hour and try again.' }
    }

    const supabaseAdmin = createServiceClient()

    // generateLink resolves the account itself — no listUsers() scan,
    // which only ever saw the first 1,000 accounts and silently skipped
    // everyone after.
    const { data: linkData, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
      type: 'recovery',
      email,
      options: {
        redirectTo: getSetPasswordUrl()
      }
    })

    // Unknown email -> pretend success (don't reveal account existence).
    if (linkError || !linkData?.user) {
      if (linkError && !/not found|no user/i.test(linkError.message)) {
        console.error('Error generating recovery link:', linkError)
      }
      return { success: true }
    }

    // Only real-estate-software accounts that are still active get a
    // link that points at this software — not website/CRM-only logins,
    // and not someone IT has deactivated.
    const { data: profile } = await supabaseAdmin
      .from('s_realestate_users')
      .select('is_active')
      .eq('id', linkData.user.id)
      .maybeSingle()
    if (!profile || profile.is_active === false) return { success: true }

    const actionLink = linkData.properties?.action_link
    if (!actionLink) {
      return { success: false, error: 'Action link missing' }
    }

    // 3. Send email
    const { success, error } = await sendRecoveryEmail(email, actionLink)
    if (!success) {
      return { success: false, error: error || 'Failed to send recovery email' }
    }

    return { success: true }
  } catch (error: any) {
    console.error('Server action error:', error)
    return { success: false, error: 'An unexpected error occurred' }
  }
}
