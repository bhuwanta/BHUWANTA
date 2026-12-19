import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { logout } from "@/app/(auth)/crm/login/actions";
import {
  Building2,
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

  return (
    <div className="flex h-full flex-col overflow-y-auto border-r border-[#e8ecf2] bg-white">
      <div className={cn("flex h-16 shrink-0 items-center border-b border-[#e8ecf2]", isCollapsed ? "px-0 justify-center" : "px-6 justify-between")}>
        {!isCollapsed && (
          <Link href="/crm" onClick={() => onNavigate?.()} className="flex items-center gap-2 font-bold text-xl tracking-tight text-[#0f1d33]">
            {branding.logoUrl
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={branding.logoUrl} alt="" className="h-8 w-8 rounded object-contain" />
              : <Building2 className="h-6 w-6 text-[#c4a55a]" />}
            <span className="flex flex-col leading-tight">
              <span>Bhuwanta<span className="text-[#c4a55a]">CRM</span></span>
              {branding.name && <span className="text-[11px] font-medium tracking-normal text-[#5a6a82] truncate max-w-[9rem]">{branding.name}</span>}
            </span>
          </Link>
        )}
        <button 
          onClick={toggleCollapse} 
          className={cn("hidden md:inline-flex text-[#5a6a82] hover:text-[#0f1d33] hover:bg-[#f3f5f8] rounded-md p-1.5 transition-colors", isCollapsed && "mx-auto")}
          title={isCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
        >
          {isCollapsed ? <ChevronRight className="h-5 w-5" /> : <ChevronLeft className="h-5 w-5" />}
        </button>
      </div>
      <nav className={cn("flex-1 space-y-1 py-4", isCollapsed ? "px-2" : "px-3")}>
        {isLoading ? (
          // Skeleton loaders
          Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className={cn("flex items-center gap-3 rounded-md px-3 py-2", isCollapsed ? "justify-center" : "")}>
              <div className="h-5 w-5 rounded bg-gray-200 animate-pulse shrink-0" />
              {!isCollapsed && <div className="h-4 w-24 rounded bg-gray-200 animate-pulse" />}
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
                  isActive
                    ? "bg-[#1e3a5f]/10 text-[#1e3a5f]"
                    : "text-[#5a6a82] hover:bg-[#f3f5f8] hover:text-[#0f1d33]",
                  "group flex items-center rounded-md text-sm font-medium transition-colors",
                  isCollapsed ? "justify-center py-3 px-2" : "px-3 py-2.5"
                )}
                title={isCollapsed ? item.name : undefined}
              >
                <item.icon
                  className={cn(
                    isActive ? "text-[#1e3a5f]" : "text-[#5a6a82] group-hover:text-[#0f1d33]",
                    isCollapsed ? "h-6 w-6" : "mr-3 h-5 w-5",
                    "flex-shrink-0 transition-colors"
                  )}
                  aria-hidden="true"
                />
                {!isCollapsed && <span>{item.name}</span>}
              </Link>
            );
          })
        )}
      </nav>
      <div className={cn("border-t border-[#e8ecf2] p-4 flex flex-col gap-3", isCollapsed ? "items-center" : "")}>
        {!isCollapsed && userEmail && (
          <div className="flex flex-col px-1">
            <span className="text-sm font-semibold text-[#0f1d33] truncate">
              {userName || 'User'}
            </span>
            <span className="text-xs text-[#5a6a82] truncate">
              {userEmail}
            </span>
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
