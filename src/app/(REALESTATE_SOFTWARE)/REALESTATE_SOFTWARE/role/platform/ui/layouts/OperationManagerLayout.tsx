'use client';

import React, { useState, useEffect } from 'react';
import { useSidebarOrder, SidebarOrderContext } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/ui/sidebar-order/SidebarOrder';
import Link from 'next/link';
import SidebarUserCard from './SidebarUserCard';
import SidebarNavSkeleton from './SidebarNavSkeleton';
import { usePathname } from 'next/navigation';
import { LayoutDashboard, ClipboardList, Landmark, Map, Settings, ChevronLeft, ChevronRight, Menu } from 'lucide-react';
import { getPendingRegistrationCountAction } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/access/registrations-access';
import { onRegistrationsChanged } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/events/registrations-notify';
import { SignOutButton } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/ui/layouts/SignOutButton';
import { getMyNavModulesAction } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/access/nav-modules';
import { PAGE_MODULES } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/access/page-modules';

const BASE_PATH = '/REALESTATE_SOFTWARE/role/OperationManager';

const NAV_ITEMS = [
  { path: '', label: 'Dashboard', icon: LayoutDashboard, exact: true },
  { path: '/registrations', label: 'Registration Status', icon: ClipboardList },
  { path: '/payouts', label: 'Payouts', icon: Landmark },
  { path: '/areas-projects', label: 'Areas & Projects', icon: Map },
  { path: '/settings', label: 'Settings', icon: Settings },
];

export default function OperationManagerLayout({ children }: { children: React.ReactNode }) {
  // Payouts follows IT's module switch for the Operation Manager; the
  // link is held back (skeleton) until that's known, so it never flashes.
  const [modulesReady, setModulesReady] = useState(false);
  const [pageModules, setPageModules] = useState<Record<string, boolean>>({});
  useEffect(() => {
    getMyNavModulesAction().then(setPageModules).catch(() => {}).finally(() => setModulesReady(true));
  }, []);
  const navItems = NAV_ITEMS.filter((item) => item.path !== '/payouts' || pageModules[PAGE_MODULES.payouts] !== false);
  // Per-user order from Settings (migration 017); none saved = role default.
  const { orderedItems, context: sidebarOrder, orderReady } = useSidebarOrder(navItems);
  const navReady = orderReady && modulesReady;
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const pathname = usePathname() || '';

  useEffect(() => {
    const refresh = () => {
      getPendingRegistrationCountAction().then((res) => {
        if (res.success) setPendingCount(res.count);
      });
    };
    refresh();
    return onRegistrationsChanged(refresh);
  }, [pathname]);

  const isActive = (path: string, exact?: boolean) => {
    const full = `${BASE_PATH}${path}`;
    return exact ? pathname === full : pathname.startsWith(full);
  };

  return (
    <div className="flex h-screen bg-[#f7f8fa] overflow-hidden">
      <div className="md:hidden fixed top-0 left-0 right-0 h-14 bg-white border-b border-[#e8ecf2] flex items-center justify-between px-4 z-50">
        <img src="/logo.png" alt="Bhuwanta Developers" className="h-8 w-auto object-contain" />
        <button onClick={() => setIsMobileOpen(!isMobileOpen)} className="p-2 text-[#5a6a82] hover:bg-[#f3f5f8] rounded-lg">
          <Menu className="w-5 h-5" />
        </button>
      </div>

      {isMobileOpen && <div className="md:hidden fixed inset-0 bg-[#0f1d33]/50 z-40 backdrop-blur-sm" onClick={() => setIsMobileOpen(false)} />}

      <aside
        className={`fixed md:relative inset-y-0 left-0 z-50 bg-white border-r border-[#e8ecf2] flex flex-col shrink-0 transition-all duration-300 ease-in-out ${
          isMobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        } ${isCollapsed ? 'w-20' : 'w-56'}`}
      >

        <div className={`p-4 border-b border-[#e8ecf2] flex items-center justify-center h-[76px]`}>
          {isCollapsed ? (
            <img
              src="/Bg_Removed_bdcp.png"
              alt="Bhuwanta"
              title="Bhuwanta"
              className="w-10 h-10 object-contain animate-in fade-in duration-300"
            />
          ) : (
            <div className="w-full flex justify-center animate-in fade-in duration-300">
              <img src="/logo.png" alt="Bhuwanta Developers" className="h-9 w-auto object-contain mx-auto" />
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setIsCollapsed(!isCollapsed)}
          className={`hidden md:flex items-center gap-2 w-full px-4 py-2.5 border-b border-[#e8ecf2] text-sm font-semibold text-[#5a6a82] hover:bg-[#f3f5f8] hover:text-[#c4a55a] transition-colors justify-center`}
          title={isCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
        >
          {isCollapsed ? <ChevronRight className="w-4 h-4" /> : (<><ChevronLeft className="w-4 h-4" /><span>Collapse</span></>)}
        </button>

        <nav className="flex-1 p-3 space-y-2 overflow-y-auto mt-2">
          {!navReady ? <SidebarNavSkeleton isCollapsed={isCollapsed} /> : orderedItems.map((item) => {
            const Icon = item.icon;
            const href = `${BASE_PATH}${item.path}`;
            const active = isActive(item.path, item.exact);
            return (
              <Link
                key={item.path}
                href={href}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-semibold transition-colors group relative ${
                  active ? 'text-[#1e3a5f] bg-[#1e3a5f]/10' : 'text-[#5a6a82] hover:bg-[#f3f5f8]'
                }`}
                title={item.path === '/registrations' && pendingCount > 0 ? `${item.label} — ${pendingCount} pending` : item.label}
                onClick={() => setIsMobileOpen(false)}
              >
                <span className="relative shrink-0">
                  <Icon className="w-5 h-5" />
                  {isCollapsed && item.path === '/registrations' && pendingCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 bg-red-500 text-white text-[9px] font-bold rounded-full min-w-[16px] h-4 px-1 flex items-center justify-center">
                      {pendingCount > 9 ? '9+' : pendingCount}
                    </span>
                  )}
                </span>
                {!isCollapsed && (
                  <span className="flex-1 flex items-center justify-between">
                    {item.label}
                    {item.path === '/registrations' && pendingCount > 0 && (
                      <span className="bg-red-500 text-white text-[10px] font-bold rounded-full min-w-[18px] h-[18px] px-1 flex items-center justify-center">
                        {pendingCount > 99 ? '99+' : pendingCount}
                      </span>
                    )}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#e8ecf2] shrink-0 flex flex-col gap-2">
          <SidebarUserCard roleLabel={'Operation Manager'} isCollapsed={isCollapsed} />
          <SignOutButton isCollapsed={isCollapsed} />
        </div>
      </aside>

      <main className="flex-1 overflow-y-auto pt-14 md:pt-0">
        <SidebarOrderContext.Provider value={sidebarOrder}>{children}</SidebarOrderContext.Provider>
      </main>
    </div>
  );
}
