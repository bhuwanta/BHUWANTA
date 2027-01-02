import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { logout } from "@/app/(auth)/crm/login/actions";
import {
  LogOut,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
} from "lucide-react";

import { getEffectivePermissionsClient } from "@/app/(CRM_SOFTWARE)/crm/modules/actions";
import { getMySidebarOrder } from "@/app/(CRM_SOFTWARE)/crm/settings/sidebar-order-actions";
import { getLeadSources } from "@/app/(CRM_SOFTWARE)/crm/modules/lead-sources-actions";
import { useBranding } from "@/components/branding/BrandingProvider";
import { BrandLogo } from "@/components/branding/BrandLogo";
import { applySidebarOrder, LEAD_SOURCES_EVENT, SIDEBAR_ORDER_EVENT, visibleNavigation } from "./nav-items";
import { useEffect, useState } from "react";

interface SidebarProps {
  isCollapsed: boolean;
  toggleCollapse: () => void;
  onNavigate?: () => void;
  userRole?: string;
  userName?: string;
  userEmail?: string;
}

export function Sidebar({ isCollapsed, toggleCollapse, onNavigate, userRole = 'Admin', userName, userEmail }: SidebarProps) {
  const pathname = usePathname();

  const { branding } = useBranding()
  const [permissions, setPermissions] = useState<Record<string, string>>({})
  const [savedOrder, setSavedOrder] = useState<string[] | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    async function loadPerms() {
      try {
        // Permissions + the user's saved order load together so the menu never flashes the default order.
        const [perms, ord] = await Promise.all([getEffectivePermissionsClient(), getMySidebarOrder()])
        setPermissions(perms)
        setSavedOrder(ord.order)
      } finally {
        setIsLoading(false)
      }
    }
    loadPerms()
    // Settings → Sidebar Order saves, then tells us to re-read.
    const reload = () => { getMySidebarOrder().then(r => setSavedOrder(r.order)) }
    window.addEventListener(SIDEBAR_ORDER_EVENT, reload)
    return () => { window.removeEventListener(SIDEBAR_ORDER_EVENT, reload) }
  }, [])

  // The menu under Leads: one page per source in Modules → Lead Sources. Read again when a source is added or deleted there.
  const [leadSources, setLeadSources] = useState<{ key: string; name: string }[]>([])
  const seesLeads = !!permissions.leads && permissions.leads !== 'none'
  useEffect(() => {
    if (!seesLeads) return
    const load = () => { getLeadSources().then(r => { if (r.success) setLeadSources(r.data) }).catch(() => {}) }
    load()
    window.addEventListener(LEAD_SOURCES_EVENT, load)
    return () => window.removeEventListener(LEAD_SOURCES_EVENT, load)
  }, [seesLeads])
  const onLeads = pathname === '/crm/leads' || pathname.startsWith('/crm/leads/')
  // Open while on a Leads page, unless the person opened or closed it
  const [leadsToggled, setLeadsToggled] = useState<boolean | null>(null)
  const leadsOpen = (leadsToggled ?? onLeads) && !isCollapsed && leadSources.length > 0

  // Permissions decide what is visible (while loading nothing; skeletons show); the saved order only reorders.
  const filteredNavigation = isLoading ? [] : applySidebarOrder(visibleNavigation(permissions), savedOrder);

  const showName = !!branding.name && !isCollapsed;

  return (
    <div className="flex h-full flex-col overflow-hidden border-r border-[#e8ecf2] bg-white">
      {/* Brand header: centered circular logo (or monogram fallback) synced from Settings → Branding & Appearance */}
      <div className={cn("flex shrink-0 items-center justify-center", showName ? "" : "border-b border-[#e8ecf2]", isCollapsed ? "h-14 px-2 pt-3" : "h-[4.25rem] px-4 pt-4")}>
        <Link href="/crm" onClick={() => onNavigate?.()} title="Home" className="flex items-center justify-center transition-opacity hover:opacity-90 max-w-full">
          <BrandLogo size={isCollapsed ? 32 : 56} priority />
        </Link>
      </div>

      {/* Stays put: only the menu below scrolls */}
      <div className={cn("shrink-0 pt-0.5", isCollapsed ? "px-2" : "px-3")}>
        {/* Company name (Settings → Company Branding), line below only */}
        {showName && (
          <div className="mb-1.5 pb-1.5 border-b border-[#e8ecf2]/80">
            <div className="flex h-6 items-center justify-center px-2">
              <span className="truncate text-sm font-bold tracking-tight text-[#0f1d33]" title={branding.name}>{branding.name}</span>
            </div>
          </div>
        )}
        {/* Collapse toggle, centered just above Dashboard */}
        <div className="hidden lg:flex pb-2 border-b border-[#e8ecf2]/80 justify-center">
          <button
            onClick={toggleCollapse}
            className={cn("flex h-7 items-center justify-center gap-1.5 rounded-lg border border-transparent text-xs font-semibold text-[#5a6a82] transition-colors hover:border-[#e8ecf2] hover:bg-[#f3f5f8] hover:text-[#0f1d33]", isCollapsed ? "w-8" : "px-3")}
            title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {isCollapsed ? <ChevronRight className="h-4 w-4" /> : (<><ChevronLeft className="h-3.5 w-3.5" /><span className="text-xs font-medium">Collapse</span></>)}
          </button>
        </div>
      </div>

      <nav className={cn("min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain py-2 [scrollbar-width:thin] [scrollbar-color:#cbd5e1_transparent]", isCollapsed ? "px-2" : "px-3")}>
        {isLoading ? (
          // Skeleton loaders
          Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className={cn("flex items-center gap-3 rounded-lg px-3 py-2.5 bg-slate-100/70 animate-pulse", isCollapsed ? "justify-center" : "")}>
              <div className="h-5 w-5 rounded-md bg-slate-200 shrink-0" />
              {!isCollapsed && <div className="h-4 w-24 rounded bg-slate-200/80" />}
            </div>
          ))
        ) : (
          filteredNavigation.map((item) => {
            const isActive = item.href === '/crm' 
              ? pathname === item.href 
              : pathname === item.href || pathname.startsWith(`${item.href}/`);
            const hasSubmenu = item.id === 'leads' && leadSources.length > 0
            const link = (
              <Link
                key={item.name}
                href={item.href}
                onClick={(e) => {
                  if (!hasSubmenu) { setLeadsToggled(null); onNavigate?.(); return }
                  // Leads opens its menu. On phones the drawer stays open, so a source can be chosen.
                  if (isCollapsed) { toggleCollapse(); setLeadsToggled(true) }
                  else if (onLeads && leadsOpen) { e.preventDefault(); setLeadsToggled(false) }
                  else setLeadsToggled(true)
                }}
                aria-expanded={hasSubmenu ? leadsOpen : undefined}
                className={cn(
                  "group flex items-center rounded-lg text-sm font-medium transition-all duration-150 max-lg:min-h-11",
                  isActive
                    ? "bg-[#0f1d33] text-white shadow-sm ring-1 ring-inset ring-white/10"
                    : "text-[#5a6a82] hover:bg-[#f3f5f8] hover:text-[#0f1d33]",
                  isCollapsed ? "justify-center py-3 px-2" : "gap-3 px-3 py-2.5"
                )}
                style={isActive ? { borderLeft: "3px solid var(--crm-accent, #c4a55a)" } : undefined}
                title={isCollapsed ? item.name : undefined}
              >
                <item.icon
                  className={cn("flex-shrink-0 transition-colors", isCollapsed ? "h-6 w-6" : "h-5 w-5")}
                  style={{ color: isActive ? "var(--crm-accent, #c4a55a)" : "#7a8b9e" }}
                  aria-hidden="true"
                />
                {!isCollapsed && <span className="truncate">{item.name}</span>}
                {hasSubmenu && !isCollapsed && <ChevronDown className={cn("ml-auto h-4 w-4 shrink-0 transition-transform", leadsOpen && "rotate-180")} aria-hidden="true" />}
              </Link>
            );
            if (!hasSubmenu || !leadsOpen) return link
            return (
              <div key={item.name}>
                {link}
                <ul aria-label="Lead sources" className="my-1 ml-5 space-y-0.5 border-l border-[#e8ecf2] pl-2">
                  {[{ key: '', name: 'All leads' }, ...leadSources].map((s) => {
                    const href = s.key ? `/crm/leads/${encodeURIComponent(s.key)}` : '/crm/leads'
                    const current = pathname === href
                    return (
                      <li key={href}>
                        <Link href={href} onClick={() => { setLeadsToggled(null); onNavigate?.() }} aria-current={current ? 'page' : undefined} title={s.name}
                          className={cn("flex items-center rounded-md px-3 py-1.5 text-[13px] transition-colors max-lg:min-h-11",
                            current ? "bg-[#eef2f7] font-semibold text-[#0f1d33]" : "font-medium text-[#5a6a82] hover:bg-[#f3f5f8] hover:text-[#0f1d33]")}>
                          <span className="truncate">{s.name}</span>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )
          })
        )}
      </nav>
      <div className={cn("shrink-0 border-t border-[#e8ecf2] p-4 flex flex-col gap-3", isCollapsed ? "items-center" : "")}>
        {!isCollapsed && userEmail && (
          <div className="flex flex-col gap-1.5 px-1">
            <span className="text-sm font-semibold text-[#0f1d33] truncate">
              {userName || 'User'}
            </span>
            {/* Label | colon | value: the colon has its own column so all colons line up. The email is left out on purpose. */}
            <dl className="grid grid-cols-[auto_auto_1fr] items-baseline gap-x-2 gap-y-1 text-xs">
              <dt className="font-medium text-[#8a99ad]">Role</dt>
              <span className="text-[#8a99ad]" aria-hidden="true">:</span>
              <dd className="min-w-0 truncate font-semibold text-[#0f1d33]">{userRole}</dd>
            </dl>
          </div>
        )}
        
        {isCollapsed && userEmail && (
          <div 
            className="w-8 h-8 rounded-full bg-[#1e3a5f] text-white flex items-center justify-center text-xs font-bold shrink-0 mx-auto"
            title={userName || userRole}
          >
            {(userName || userEmail).charAt(0).toUpperCase()}
          </div>
        )}

        <button
          onClick={() => logout()}
          className={cn(
            "group flex items-center rounded-md font-medium bg-red-50 text-red-600 hover:bg-red-100 transition-colors",
            isCollapsed ? "p-2.5 justify-center" : "w-full px-3 py-2.5 text-sm"
          )}
          title={isCollapsed ? "Logout" : undefined}
        >
          <LogOut className={cn("flex-shrink-0 text-red-600", isCollapsed ? "h-6 w-6" : "mr-3 h-5 w-5")} aria-hidden="true" />
          {!isCollapsed && <span>Logout</span>}
        </button>
      </div>
    </div>
  );
}
