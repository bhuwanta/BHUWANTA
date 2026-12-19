import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { logout } from "@/app/(auth)/crm/login/actions";
import {
  LogOut,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";

import { getEffectivePermissionsClient } from "@/app/(CRM_SOFTWARE)/crm/modules/actions";
import { getMySidebarOrder } from "@/app/(CRM_SOFTWARE)/crm/settings/sidebar-order-actions";
import { getBranding, type Branding } from "@/app/(CRM_SOFTWARE)/crm/settings/branding-actions";
import { BRANDING_EVENT } from "@/lib/company-name";
import { applySidebarOrder, SIDEBAR_ORDER_EVENT, visibleNavigation } from "./nav-items";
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

  const [permissions, setPermissions] = useState<Record<string, string>>({})
  const [branding, setBranding] = useState<Branding>({ name: '', logoUrl: '' })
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
    // Company name + logo (Settings → Company Branding)
    const loadBranding = () => { getBranding().then(setBranding) }
    loadBranding()
    window.addEventListener(BRANDING_EVENT, loadBranding)
    return () => { window.removeEventListener(SIDEBAR_ORDER_EVENT, reload); window.removeEventListener(BRANDING_EVENT, loadBranding) }
  }, [])

  // Permissions decide what is visible (while loading nothing; skeletons show); the saved order only reorders.
  const filteredNavigation = isLoading ? [] : applySidebarOrder(visibleNavigation(permissions), savedOrder);

  const showName = !!branding.name && !isCollapsed;

  return (
    <div className="flex h-full flex-col overflow-y-auto border-r border-[#e8ecf2] bg-white">
      {/* Brand header: centered logo (or the default mark), as in the Mee Sampadha CRM */}
      <div className={cn("flex shrink-0 items-center justify-center", showName ? "" : "border-b border-[#e8ecf2]", branding.logoUrl ? (isCollapsed ? "h-14 px-2 pt-3" : "h-[4.25rem] px-4 pt-4") : "h-4")}>
        {branding.logoUrl && <Link href="/crm" onClick={() => onNavigate?.()} title="Home" className="flex items-center justify-center transition-opacity hover:opacity-90 max-w-full">
          {branding.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={branding.logoUrl} alt="Company logo" className={cn("rounded-full object-cover", isCollapsed ? "h-8 w-8" : "h-14 w-14")} />
          ) : null}
        </Link>}
      </div>

      <nav className={cn("flex-1 space-y-1 pb-3 pt-0.5", isCollapsed ? "px-2" : "px-3")}>
        {/* Company name (Settings → Company Branding), line below only */}
        {showName && (
          <div className="mb-1.5 pb-1.5 border-b border-[#e8ecf2]/80">
            <div className="flex h-6 items-center justify-center px-2">
              <span className="truncate text-sm font-bold tracking-tight text-[#0f1d33]" title={branding.name}>{branding.name}</span>
            </div>
          </div>
        )}
        {/* Collapse toggle, centered just above Dashboard */}
        <div className="hidden md:flex mb-2 pb-2 border-b border-[#e8ecf2]/80 justify-center">
          <button
            onClick={toggleCollapse}
            className={cn("flex h-7 items-center justify-center gap-1.5 rounded-lg border border-transparent text-xs font-semibold text-[#5a6a82] transition-colors hover:border-[#e8ecf2] hover:bg-[#f3f5f8] hover:text-[#0f1d33]", isCollapsed ? "w-8" : "px-3")}
            title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {isCollapsed ? <ChevronRight className="h-4 w-4" /> : (<><ChevronLeft className="h-3.5 w-3.5" /><span className="text-xs font-medium">Collapse</span></>)}
          </button>
        </div>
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
            return (
              <Link
                key={item.name}
                href={item.href}
                onClick={() => onNavigate?.()}
                className={cn(
                  "group flex items-center rounded-lg text-sm font-medium transition-all duration-150",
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
              </Link>
            );
          })
        )}
      </nav>
      <div className={cn("border-t border-[#e8ecf2] p-4 flex flex-col gap-3", isCollapsed ? "items-center" : "")}>
        {!isCollapsed && userEmail && (
          <div className="flex flex-col gap-1.5 px-1">
            <span className="text-sm font-semibold text-[#0f1d33] truncate">
              {userName || 'User'}
            </span>
            {/* Label | colon | value: the colon has its own column so all colons line up */}
            <dl className="grid grid-cols-[auto_auto_1fr] items-baseline gap-x-2 gap-y-1 text-xs">
              <dt className="font-medium text-[#8a99ad]">Email</dt>
              <span className="text-[#8a99ad]" aria-hidden="true">:</span>
              <dd className="min-w-0 truncate text-[#5a6a82]" title={userEmail}>{userEmail}</dd>
              <dt className="font-medium text-[#8a99ad]">Role</dt>
              <span className="text-[#8a99ad]" aria-hidden="true">:</span>
              <dd className="min-w-0 truncate font-semibold text-[#0f1d33]">{userRole}</dd>
            </dl>
          </div>
        )}
        
        {isCollapsed && userEmail && (
          <div 
            className="w-8 h-8 rounded-full bg-[#1e3a5f] text-white flex items-center justify-center text-xs font-bold shrink-0 mx-auto"
            title={userEmail}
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
