'use client'
import '@/app/globals.css'
import '@/app/public-theme.css'
import './crm-theme.css'
import './crm-mobile.css'

import { useState, useEffect } from 'react'
import { Sidebar } from "@/components/dashboard/Sidebar"
import { createClient } from "@/lib/supabase/client"
import { Menu, X } from "lucide-react"
import Link from "next/link"
import BackCloses, { PopupBackListener } from "@/components/BackCloses"
import { BrandLogo } from "@/components/branding/BrandLogo"
import { useBranding } from "@/components/branding/BrandingProvider"
import { DEFAULT_THEME, THEME_CACHE_KEY, THEME_EVENT, sanitizeTheme, themeVars, type ThemeSettings } from "@/lib/crm-theme"
import { getMyTheme } from "@/app/(CRM_SOFTWARE)/crm/settings/theme-actions"

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { branding } = useBranding()
  const [isCollapsed, setIsCollapsed] = useState(false)
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
  const [userRole, setUserRole] = useState<string>('Admin')
  const [userName, setUserName] = useState<string>('')
  const [userEmail, setUserEmail] = useState<string>('')
  // Personal theme colours (Settings → Theme Colours): cached for an instant first paint, then confirmed from the server
  const [theme, setTheme] = useState<ThemeSettings>(DEFAULT_THEME)
  useEffect(() => {
    try { const c = localStorage.getItem(THEME_CACHE_KEY); if (c) setTheme(sanitizeTheme(JSON.parse(c))) } catch {}
    getMyTheme().then(t => { setTheme(t); try { localStorage.setItem(THEME_CACHE_KEY, JSON.stringify(t)) } catch {} })
    const onTheme = (e: Event) => setTheme(sanitizeTheme((e as CustomEvent).detail))
    window.addEventListener(THEME_EVENT, onTheme)
    return () => window.removeEventListener(THEME_EVENT, onTheme)
  }, [])

  // The menu drawer (below 1024px) closes with Escape too
  useEffect(() => {
    if (!isMobileMenuOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setIsMobileMenuOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isMobileMenuOpen])

  // Phones and tablets: when the keyboard opens the page gets shorter (see interactiveWidget in
  // the layout above this one), so bring the box being typed in back into view
  useEffect(() => {
    let height = window.innerHeight
    const onResize = () => {
      const shorter = window.innerHeight < height
      height = window.innerHeight
      const box = document.activeElement
      if (shorter && window.innerWidth < 1024 && box?.matches('input, textarea')) box.scrollIntoView({ block: 'center' })
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  useEffect(() => {
    async function fetchRole() {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (user) {
        // The CRM's own record (what Users shows and saves), not the copy inside the login: that one often has no name
        const { data: profile } = await supabase.from('profiles').select('name, role').eq('id', user.id).maybeSingle()
        setUserRole(profile?.role || user.user_metadata?.role || 'Admin')
        setUserName(profile?.name?.trim() || user.user_metadata?.full_name || user.user_metadata?.name || '')
        setUserEmail(user.email || '')
      }
    }
    fetchRole()
  }, [])

  return (
    <div className="crm-themed flex h-[100dvh] min-h-[100dvh] w-full bg-[#f7f8fa] overflow-hidden" style={themeVars(theme) as React.CSSProperties}>
      <PopupBackListener />
      {/* Mobile Top Bar */}
      <div className="lg:hidden flex items-center justify-between bg-white border-b border-[#e8ecf2] h-16 px-4 shrink-0 absolute top-0 w-full z-20">
        <Link href="/crm" className="flex min-w-0 items-center gap-2 font-bold text-lg tracking-tight text-[#0f1d33]" onClick={() => setIsMobileMenuOpen(false)}>
          <BrandLogo size={32} priority />
          {/* The name saved in Settings → Company name */}
          {branding.name ? <span className="truncate">{branding.name}</span> : <span>Bhuwanta<span className="text-[#c4a55a]">CRM</span></span>}
        </Link>
        <button onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)} className="crm-tap shrink-0 p-2 -mr-2 text-[#5a6a82] hover:text-[#0f1d33] transition-colors" aria-label="Toggle navigation menu" aria-expanded={isMobileMenuOpen}>
          {isMobileMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </div>

      {/* Mobile Sidebar Overlay */}
      {isMobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-30 bg-[#0f1d33]/50 backdrop-blur-sm" onClick={() => setIsMobileMenuOpen(false)}>
          <BackCloses onBack={() => setIsMobileMenuOpen(false)} />
        </div>
      )}

      {/* Sidebar - hidden on mobile by default, absolute and shown when menu is open */}
      <div className={`
        fixed lg:static inset-y-0 left-0 z-40 transform transition-transform duration-300 ease-in-out
        ${isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
        w-72 max-w-[85vw] ${isCollapsed ? 'lg:w-20' : 'lg:w-64'}
        flex flex-col h-full bg-white lg:bg-transparent
      `}>
        <Sidebar 
          isCollapsed={isCollapsed} 
          toggleCollapse={() => setIsCollapsed(!isCollapsed)} 
          onNavigate={() => setIsMobileMenuOpen(false)}
          userRole={userRole}
          userName={userName}
          userEmail={userEmail}
        />
      </div>
      
      {/* Main Content Area */}
      <main className="flex-1 overflow-y-auto overflow-x-hidden p-4 pt-20 md:px-6 lg:p-8 w-full flex flex-col min-h-0">
        {/* On phones this grows with the page, so the space under the last card is kept */}
        <div className="mx-auto max-w-7xl w-full flex-1 flex flex-col min-h-fit lg:min-h-0">
          {children}
        </div>
      </main>
    </div>
  )
}
