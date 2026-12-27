'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { Eye, EyeOff, Loader2, AlertCircle, CheckCircle2, XCircle } from 'lucide-react'
import { BrandLockup } from '@/components/layout/BrandLockup'
import { updatePassword } from './actions'
import { createClient } from '@/lib/supabase/client'

// Which account the link was opened for, so a page refresh keeps working
const LINK_USER_KEY = 'crm_set_password_user'
const INVALID_LINK = 'This link is invalid or has expired. Please ask your administrator for a new one, or use "Forgot password?" on the login page.'

export default function UpdatePasswordPage() {
  // The form appears only for the account in the link. Without this, an expired
  // link opened while signed in would change the signed-in person's password.
  const [account, setAccount] = useState<{ id: string; email: string } | null>(null)
  const [isChecking, setIsChecking] = useState(true)
  const [isUpdated, setIsUpdated] = useState(false)
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isPending, setIsPending] = useState(false)

  useEffect(() => {
    // The recovery link (admin.generateLink in login/actions.ts) lands here with
    // #access_token=...&refresh_token=... in the fragment. The @supabase/ssr
    // browser client runs in PKCE mode and refuses fragment tokens ("Not a valid
    // PKCE flow url"), so no session cookie was ever set and the server action
    // saw no user. Set the session from the fragment ourselves.
    const params = new URLSearchParams(window.location.hash.slice(1))
    const accessToken = params.get('access_token')
    const refreshToken = params.get('refresh_token')
    const linkError = params.get('error_description')

    async function openLink() {
      const auth = createClient().auth
      let user = null
      if (accessToken && refreshToken) {
        const { data, error: sessionError } = await auth.setSession({ access_token: accessToken, refresh_token: refreshToken })
        // Keep the tokens out of the address bar and browser history.
        window.history.replaceState(null, '', window.location.pathname)
        if (!sessionError) user = data.user
      } else if (!linkError) {
        // Refreshed after opening the link: carry on only for that same account
        const { data } = await auth.getUser()
        if (data.user && data.user.id === sessionStorage.getItem(LINK_USER_KEY)) user = data.user
      }
      if (user) {
        sessionStorage.setItem(LINK_USER_KEY, user.id)
        setAccount({ id: user.id, email: user.email || '' })
      } else {
        sessionStorage.removeItem(LINK_USER_KEY)
        setError(INVALID_LINK)
      }
    }
    openLink().catch(() => setError(INVALID_LINK)).finally(() => setIsChecking(false))
  }, [])

  async function handleSubmit(formData: FormData) {
    setIsPending(true)
    setError(null)
    try {
      const result = await updatePassword(formData)
      if (result.error) {
        setError(result.error)
      } else {
        sessionStorage.removeItem(LINK_USER_KEY)
        setIsUpdated(true)
      }
    } catch {
      setError('Something went wrong. Please try again.')
    } finally {
      setIsPending(false)
    }
  }

  const hasUpperCase = /[A-Z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSpecialChar = /[!@#$%^&*(),.?":{}|<>]/.test(password);
  const isLengthValid = password.length >= 8 && password.length <= 20;
  const passwordsMatch = password.length > 0 && password === confirmPassword;
  const confirmStarted = confirmPassword.length > 0;

  if (isUpdated) {
    return (
      <div className="relative flex min-h-screen flex-col items-center justify-center bg-[#f7f8fa] px-4 py-16">
        <div role="status" className="w-full max-w-md bg-white border border-[#e8ecf2] shadow-sm rounded-xl p-6 sm:p-8 text-center">
          <div className="flex justify-center mb-6">
            <BrandLockup priority />
          </div>
          <CheckCircle2 className="mx-auto h-12 w-12 text-green-600" />
          <h1 className="mt-4 text-2xl font-bold text-[#0f1d33]">Password updated</h1>
          <p className="mt-2 text-sm text-[#5a6a82]">
            You can now log in with <strong className="text-[#0f1d33] [overflow-wrap:anywhere]">{account?.email}</strong> and your new password.
          </p>
          <Link href="/crm/login" className="mt-6 flex min-h-[44px] w-full items-center justify-center rounded-lg gradient-gold font-semibold text-white shadow-lg shadow-[#c4a55a]/20">
            Go to Login
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-[#f7f8fa] px-4 pt-28 pb-16">
      <div className="w-full max-w-md bg-white border border-[#e8ecf2] shadow-sm rounded-xl p-6 sm:p-8">
        <div className="flex justify-center mb-6">
          <BrandLockup priority />
        </div>

        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold text-[#0f1d33] mb-2">
            Create New Password
          </h1>
          <p className="text-[#5a6a82] text-sm">
            {account ? <>Set a password for <strong className="text-[#0f1d33] [overflow-wrap:anywhere]">{account.email}</strong></> : isChecking ? 'Checking your link…' : 'We could not open this link.'}
          </p>
        </div>

        {error && (
          <div className="mb-6 bg-red-50 text-red-600 p-3 rounded-lg text-sm flex items-start gap-2">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <p>{error}</p>
          </div>
        )}

        {isChecking && <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#c4a55a]" aria-label="Checking your link" />}
        {!isChecking && !account && (
          <Link href="/crm/login" className="flex min-h-[44px] items-center justify-center text-sm font-medium text-[#c4a55a] hover:underline">Go to login</Link>
        )}

        {account && <form action={handleSubmit} className="space-y-5">
          <input type="hidden" name="userId" value={account.id} />
          <div>
            <label htmlFor="password" className="block text-sm font-medium text-[#0f1d33] mb-1.5">
              New Password
            </label>
            <div className="relative">
              <input
                name="password"
                type={showPassword ? "text" : "password"}
                id="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter new password"
                className="w-full bg-[#f3f5f8] border border-[#e8ecf2] rounded-lg px-3 py-2.5 pr-11 text-[#0f1d33] text-base lg:text-sm focus:outline-none focus:border-[#c4a55a] focus:ring-1 focus:ring-[#c4a55a]"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-0 top-0 flex h-full w-11 items-center justify-center text-[#5a6a82] hover:text-[#0f1d33]"
              >
                {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
            
            {/* Password Requirements Guide */}
            <div className="mt-3 space-y-1.5 bg-[#f7f8fa] p-3 rounded-lg border border-[#e8ecf2]">
              <p className="text-xs font-semibold text-[#0f1d33] mb-2">Password Requirements:</p>
              <div className="flex items-center gap-2 text-xs">
                <CheckCircle2 className={`w-3.5 h-3.5 ${isLengthValid ? 'text-emerald-500' : 'text-[#5a6a82]/40'}`} />
                <span className={isLengthValid ? 'text-emerald-700' : 'text-[#5a6a82]'}>8-20 characters long</span>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <CheckCircle2 className={`w-3.5 h-3.5 ${hasUpperCase ? 'text-emerald-500' : 'text-[#5a6a82]/40'}`} />
                <span className={hasUpperCase ? 'text-emerald-700' : 'text-[#5a6a82]'}>At least one uppercase letter</span>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <CheckCircle2 className={`w-3.5 h-3.5 ${hasNumber ? 'text-emerald-500' : 'text-[#5a6a82]/40'}`} />
                <span className={hasNumber ? 'text-emerald-700' : 'text-[#5a6a82]'}>At least one number</span>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <CheckCircle2 className={`w-3.5 h-3.5 ${hasSpecialChar ? 'text-emerald-500' : 'text-[#5a6a82]/40'}`} />
                <span className={hasSpecialChar ? 'text-emerald-700' : 'text-[#5a6a82]'}>At least one special character</span>
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="confirmPassword" className="block text-sm font-medium text-[#0f1d33] mb-1.5">
              Confirm New Password
            </label>
            <div className="relative">
              <input
                name="confirmPassword"
                type={showConfirmPassword ? "text" : "password"}
                id="confirmPassword"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Confirm your new password"
                className="w-full bg-[#f3f5f8] border border-[#e8ecf2] rounded-lg px-3 py-2.5 pr-11 text-[#0f1d33] text-base lg:text-sm focus:outline-none focus:border-[#c4a55a] focus:ring-1 focus:ring-[#c4a55a]"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                className="absolute right-0 top-0 flex h-full w-11 items-center justify-center text-[#5a6a82] hover:text-[#0f1d33]"
              >
                {showConfirmPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>

            {/* Live match check between the two password fields */}
            <div
              className="mt-3 bg-[#f7f8fa] p-3 rounded-lg border border-[#e8ecf2]"
              aria-live="polite"
            >
              <div className="flex items-center gap-2 text-xs">
                {confirmStarted && !passwordsMatch ? (
                  <XCircle className="w-3.5 h-3.5 text-red-500" />
                ) : (
                  <CheckCircle2 className={`w-3.5 h-3.5 ${passwordsMatch ? 'text-emerald-500' : 'text-[#5a6a82]/40'}`} />
                )}
                <span
                  className={
                    passwordsMatch
                      ? 'text-emerald-700'
                      : confirmStarted
                        ? 'text-red-600'
                        : 'text-[#5a6a82]'
                  }
                >
                  {confirmStarted && !passwordsMatch
                    ? 'Passwords do not match'
                    : 'Both passwords match'}
                </span>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={isPending || !isLengthValid || !hasUpperCase || !hasNumber || !hasSpecialChar || !passwordsMatch}
            className="w-full gradient-gold text-white font-semibold rounded-lg min-h-[44px] py-2.5 shadow-lg shadow-[#c4a55a]/20 hover:scale-[1.02] transition-transform disabled:opacity-70 flex items-center justify-center gap-2 mt-4"
          >
            {isPending && <Loader2 className="w-4 h-4 animate-spin" />}
            {isPending ? 'Updating...' : 'Update Password'}
          </button>
        </form>}
      </div>
    </div>
  )
}
