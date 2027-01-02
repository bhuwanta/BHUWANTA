'use client'

import { useState, useRef, useEffect } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Loader2, Key, Eye, EyeOff, PanelLeft, X } from 'lucide-react'
import SidebarOrderCard from './SidebarOrderCard'
import BrandingSettings from './BrandingSettings'
import CompanyNameSettings from './CompanyNameSettings'
import BackCloses from '@/components/BackCloses'

export default function SettingsClient({ isSuperAdmin = false }: { isSuperAdmin?: boolean }) {
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const isSubmittingRef = useRef(false)
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [message, setMessage] = useState<{ type: 'success' | 'error', text: string } | null>(null)

  const supabase = createClient()
  useEffect(() => {
    if (!sidebarOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setSidebarOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sidebarOpen])

  async function handleUpdatePassword(e: React.FormEvent) {
    e.preventDefault()
    if (isSubmittingRef.current) return
    setMessage(null)
    
    if (newPassword.length < 6) {
      setMessage({ type: 'error', text: 'Password must be at least 6 characters long.' })
      return
    }

    if (newPassword !== confirmPassword) {
      setMessage({ type: 'error', text: 'Passwords do not match.' })
      return
    }

    isSubmittingRef.current = true
    setIsSubmitting(true)
    
    try {
      const { error } = await supabase.auth.updateUser({
        password: newPassword
      })

      if (error) {
        setMessage({ type: 'error', text: error.message })
      } else {
        setMessage({ type: 'success', text: 'Password updated successfully!' })
        setNewPassword('')
        setConfirmPassword('')
      }
    } finally {
      isSubmittingRef.current = false
      setIsSubmitting(false)
    }
  }

  return (
    <div className="space-y-6 max-w-7xl">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-[#0f1d33]">Settings</h1>
        <p className="mt-2 text-sm text-[#5a6a82]">
          Manage your brand appearance, company logo, color palette, and account security.
        </p>
      </div>
      
      {/* Side-by-side: Branding on the left, company name / password / sidebar order on the right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-7">
          <BrandingSettings canManageLogo={isSuperAdmin} />
        </div>
        <div className="lg:col-span-5 space-y-6">
          {isSuperAdmin && <CompanyNameSettings />}

      <div className="rounded-xl border border-[#e8ecf2] bg-white shadow-sm overflow-hidden">
        <div className="border-b border-[#e8ecf2] px-6 py-5">
          <div className="flex items-center gap-2">
            <Key className="h-5 w-5 text-[#c4a55a]" />
            <h2 className="text-lg font-medium text-[#0f1d33]">Change Password</h2>
          </div>
          <p className="mt-1 text-sm text-[#5a6a82]">Update the password used to log in to your account.</p>
        </div>
        
        <div className="px-6 py-6">
          <form onSubmit={handleUpdatePassword} className="space-y-4">
            {message && (
              <div className={`p-3 rounded-md text-sm ${message.type === 'success' ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-600'}`}>
                {message.text}
              </div>
            )}
            
            <div>
              <label className="block text-sm font-medium text-[#0f1d33] mb-1">
                New Password
              </label>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-md border border-[#e8ecf2] px-3 py-2 pr-10 text-sm focus:border-[#c4a55a] focus:outline-none focus:ring-1 focus:ring-[#c4a55a]"
                  placeholder="Enter new password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 flex min-w-11 items-center justify-end pr-3 text-[#5a6a82] hover:text-[#0f1d33]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            
            <div>
              <label className="block text-sm font-medium text-[#0f1d33] mb-1">
                Confirm New Password
              </label>
              <div className="relative">
                <input
                  type={showConfirmPassword ? "text" : "password"}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full rounded-md border border-[#e8ecf2] px-3 py-2 pr-10 text-sm focus:border-[#c4a55a] focus:outline-none focus:ring-1 focus:ring-[#c4a55a]"
                  placeholder="Confirm new password"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 flex min-w-11 items-center justify-end pr-3 text-[#5a6a82] hover:text-[#0f1d33]"
                >
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={isSubmitting || !newPassword || !confirmPassword}
                className="inline-flex items-center justify-center rounded-md bg-[#1e3a5f] px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-[#0f1d33] focus:outline-none focus:ring-2 focus:ring-[#1e3a5f] focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none"
              >
                {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Update Password
              </button>
            </div>
          </form>
        </div>
      </div>

          {/* Tile like the BDCP Settings page: its controls open in a popup */}
          <div className="bg-white border border-[#e8ecf2] shadow-sm rounded-xl p-6 flex flex-col">
            <div className="bg-[#f7f8fa] p-2.5 rounded-lg border border-[#e8ecf2] mb-4 self-start"><PanelLeft className="w-5 h-5 text-[#1e3a5f]" /></div>
            <h2 className="text-base font-bold text-[#0f1d33] mb-1">Sidebar Order</h2>
            <p className="text-sm text-[#5a6a82] mb-5">Put your most-used pages first. Saved to your account, so it applies every time you sign in.</p>
            <button type="button" onClick={() => setSidebarOpen(true)}
              className="w-full py-2 bg-white border border-[#e8ecf2] text-[#0f1d33] font-semibold rounded-lg text-sm hover:bg-[#f3f5f8] transition-colors shadow-sm">Customize</button>
          </div>
        </div>
      </div>

      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0f1d33]/40 backdrop-blur-sm" onClick={() => setSidebarOpen(false)}>
          <BackCloses onBack={() => setSidebarOpen(false)} />
          <div className="relative w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl animate-in fade-in zoom-in-95 duration-200" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Sidebar order">
            <button type="button" onClick={() => setSidebarOpen(false)} aria-label="Close"
              className="crm-tap absolute top-2 right-2 z-10 text-[#5a6a82] hover:bg-[#f3f5f8] p-1.5 rounded-lg transition-colors"><X className="w-5 h-5" /></button>
            <SidebarOrderCard />
          </div>
        </div>
      )}
    </div>
  )
}
