'use server'

import { createClient, createServiceClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { Ratelimit } from '@upstash/ratelimit'
import { redis } from '@/lib/redis'
import { crmAccountEmail, crmSender } from '@/lib/emails/crm-account'

// Same limit as the Real Estate login: 10 tries per email per 15 minutes,
// so a password can't be guessed by brute force.
const crmLoginRateLimiter = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(10, '15 m'),
      analytics: true,
      prefix: 'ratelimit:crm-login',
    })
  : null

export async function login(formData: FormData) {
  const email = formData.get('email') as string
  const password = formData.get('password') as string

  if (!email || !password) {
    return { error: 'Email and password are required' }
  }

  if (crmLoginRateLimiter) {
    const { success } = await crmLoginRateLimiter.limit(email.trim().toLowerCase())
    if (!success) {
      return { error: 'Too many login attempts. Please wait a few minutes and try again.' }
    }
  }

  const supabase = await createClient()

  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  })

  if (error) {
    return { error: error.message }
  }

  if (data?.user?.app_metadata?.crm_disabled === true || data?.user?.user_metadata?.is_disabled) {
    await supabase.auth.signOut()
    return { error: 'This account has been disabled by the administrator.' }
  }

  // CRM membership is the `profiles` table, not "has an auth account".
  //
  // Both portals sign in against the same Supabase auth project on purpose —
  // one person may legitimately hold both a CRM and a BDCP account on the same
  // email, and which portal they land in is decided by where they logged in.
  // But that only works if each portal checks its OWN membership table.
  //
  // Without this check any of the ~1,000 BDCP accounts could sign in here with
  // their normal password, and because BDCP profiles carry no
  // user_metadata.role, the `user_metadata?.role || 'Admin'` default further
  // down would hand them CRM Admin.
  const supabaseAdmin = createServiceClient()
  const { data: crmProfile } = await supabaseAdmin
    .from('profiles')
    .select('role')
    .eq('id', data.user.id)
    .maybeSingle()

  if (!crmProfile) {
    await supabase.auth.signOut()
    return { error: 'This account does not have CRM access.' }
  }

  const { cookies } = await import('next/headers')
  const cookieStore = await cookies()
  cookieStore.set('crm_access_granted', '1', {
    path: '/crm',
    maxAge: 60 * 60 * 24 * 7,
    secure: process.env.NODE_ENV === 'production',
    httpOnly: true,
    sameSite: 'lax',
  })

  if (data?.user?.user_metadata?.role === 'Telecaller') {
    redirect('/crm/leads')
  } else {
    redirect('/crm')
  }
}

export async function logout() {
  const supabase = await createClient()
  await supabase.auth.signOut()

  const { cookies } = await import('next/headers')
  const cookieStore = await cookies()
  cookieStore.delete('crm_access_granted')

  redirect('/crm')
}

export async function resetPassword(formData: FormData) {
  const email = formData.get('email') as string

  if (!email) {
    return { error: 'Email is required' }
  }

  const supabaseAdmin = createServiceClient()
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'
  
  // 1. Generate recovery link (bypasses Supabase email rate limits)
  const { data: linkData, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
    type: 'recovery',
    email: email,
    options: {
      redirectTo: `${siteUrl}/crm/update-password`,
    }
  })

  if (linkError) {
    console.error('Error generating recovery link:', linkError)
    // Pretend it succeeded if user doesn't exist for security
    if (linkError.message.includes('User not found')) {
      return { success: true }
    }
    return { error: linkError.message }
  }

  const actionLink = linkData.properties?.action_link
  if (!actionLink) {
    return { error: 'Failed to generate reset link' }
  }

  // 2. Send email via Resend
  const { Resend } = await import('resend')
  const resend = new Resend(process.env.RESEND_API_KEY)

  try {
    const { error: resendError } = await resend.emails.send({
      from: crmSender(),
      to: email,
      subject: 'Reset your Bhuwanta CRM Password',
      html: crmAccountEmail({
        title: 'Password Reset Request',
        paragraphs: ['We received a request to reset the password for your **Bhuwanta CRM** account.'],
        button: 'Reset My Password',
        link: actionLink,
        note: "The link works once, for 1 hour. If you didn't request a password reset, you can safely ignore this email. Your password will not be changed.",
      }),
    })

    if (resendError) {
      console.error('Error sending reset email:', resendError)
      return { error: 'Failed to send reset email' }
    }

    return { success: true }
  } catch (err: any) {
    console.error('Email error:', err)
    return { error: 'Failed to send reset email' }
  }
}
