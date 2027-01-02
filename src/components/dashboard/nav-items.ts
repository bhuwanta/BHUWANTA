import {
  LayoutDashboard, Users, Building2, LineChart, SlidersHorizontal, Shield,
  Settings, ReceiptText, Megaphone, Send, PhoneCall, type LucideIcon,
} from "lucide-react";

export interface NavItem {
  id: string; name: string; href: string; icon: LucideIcon
  /** Set when View access works somewhere else and only Edit opens this page. */
  needs?: 'edit'
}

/** Default CRM sidebar order. Shared by the Sidebar and Settings → Sidebar order. */
export const navigation: NavItem[] = [
  { id: 'dashboard', name: 'Dashboard', href: '/crm', icon: LayoutDashboard },
  { id: 'leads', name: 'Leads', href: '/crm/leads', icon: Users },
  { id: 'meta', name: 'Connect to Meta', href: '/crm/meta', icon: Megaphone },
  { id: 'bulk_sender', name: 'Bulk Sender', href: '/crm/bulk-sender', icon: Send },
  { id: 'projects', name: 'Projects', href: '/crm/projects', icon: Building2 },
  { id: 'reports', name: 'Reports', href: '/crm/reports', icon: LineChart },
  { id: 'receipts', name: 'Receipts', href: '/crm/receipts', icon: ReceiptText },
  // View = play recordings from the Leads page. The page itself needs Edit.
  { id: 'recordings', name: 'Recordings', href: '/crm/recordings', icon: PhoneCall, needs: 'edit' },
  { id: 'modules', name: 'Modules', href: '/crm/modules', icon: SlidersHorizontal },
  { id: 'users', name: 'Users', href: '/crm/users', icon: Shield },
  { id: 'settings', name: 'Settings', href: '/crm/settings', icon: Settings },
];

/** Menus this person may see (permissions decide; the saved order never grants access). */
export function visibleNavigation(permissions: Record<string, string>): NavItem[] {
  return navigation.filter(item => {
    const access = permissions[item.id]
    return access === 'edit' || (access === 'view' && item.needs !== 'edit')
  })
}

/** Where /crm takes this person: the Dashboard, else the first menu they may open. */
export function homePath(permissions: Record<string, string>): string {
  return visibleNavigation(permissions)[0]?.href ?? '/crm/unauthorized'
}

/** Saved ids first (in saved order), then anything not mentioned in default order. */
export function applySidebarOrder<T extends { id: string }>(items: T[], order: string[] | null | undefined): T[] {
  if (!order || order.length === 0) return items
  const byId = new Map(items.map(i => [i.id, i]))
  const out: T[] = []
  for (const id of order) { const it = byId.get(id); if (it) { out.push(it); byId.delete(id) } }
  for (const it of items) if (byId.has(it.id)) out.push(it)
  return out
}

/** Sent when a lead source was added or deleted in Modules, so the menu under Leads follows at once. */
export const LEAD_SOURCES_EVENT = 'crm-lead-sources-changed'
export const SIDEBAR_ORDER_EVENT = 'crm-sidebar-order-changed'
