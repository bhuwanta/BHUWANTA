'use server'

import { createServiceClient } from '@/lib/supabase/server'
import { verifyCaller } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/auth'
import { isAdminPeer, isOperationManager, isSalesRole, type RealEstateRole } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/access/permissions'
import { PAGE_MODULES } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/access/page-modules'


/** Which roles a given module is allowed to govern. Anyone outside a
 * module's audience keeps the page unconditionally — IT above all, since
 * IT is the one configuring these and must never be able to lock itself
 * out of the Modules page it does it from. */
function isGovernedBy(moduleKey: string, roleCode: string): boolean {
  const role = roleCode as RealEstateRole
  if (role === 'it') return false
  switch (moduleKey) {
    // Sales tiers, Company and Governing Council can each be switched
    // off by IT. The Operation Manager keeps these unconditionally.
    case PAGE_MODULES.dashboard:
    case PAGE_MODULES.areasProjects:
    case PAGE_MODULES.settings:
      return isSalesRole(role) || isCompanyOrGc(role)
    case PAGE_MODULES.myProjects:
      return isSalesRole(role)
    // Payouts: Company and the Operation Manager are each switchable by
    // IT. Governing Council is governed too and never enabled —
    // requireCanViewPayouts refuses GC outright and the toggle can't add
    // them — so their flag always reads off.
    case PAGE_MODULES.payouts:
      return isCompanyOrGc(role) || isOperationManager(role)
    case PAGE_MODULES.customerPayment:
    case PAGE_MODULES.customerDocuments:
    case PAGE_MODULES.customerRegistrationStatus:
    case PAGE_MODULES.customerContact:
    case PAGE_MODULES.customerSettings:
      return role === 'customer'

    // The modules that predate PAGE_MODULES, listed here so
    // requirePageModule works for ANY module key rather than silently
    // waving through the ones it doesn't recognise. Each keeps the
    // audience its own bespoke guard already enforced.
    case 'new_registration':
    case 'registration_status':
    case 'wallet':
      return isSalesRole(role) || isCompanyOrGc(role)
    case 'user_management':
    case 'passwords':
      return isSalesRole(role)
    // Governs Company/Governing Council as well — only IT is
    // unconditionally exempt (already returned above).
    // Visualize Hierarchy: the Operation Manager is switchable here too.
    case 'hierarchy_visualizer':
      return isSalesRole(role) || isAdminPeer(role)

    default:
      return false
  }
}

/** A customer login has only its own pages. Every other module is staff
 * data, so a customer is refused outright rather than treated as a role
 * that module doesn't govern. */
const CUSTOMER_MODULES: readonly string[] = [
  PAGE_MODULES.customerPayment,
  PAGE_MODULES.customerDocuments,
  PAGE_MODULES.customerRegistrationStatus,
  PAGE_MODULES.customerContact,
  PAGE_MODULES.customerSettings,
]
function isClosedToCustomer(moduleKey: string, role: RealEstateRole) {
  return role === 'customer' && !CUSTOMER_MODULES.includes(moduleKey)
}

function isCompanyOrGc(role: RealEstateRole) {
  return role === 'ceo' || role === 'governing_council'
}

/** Modules that aren't in PAGE_MODULES but whose nav links the admin
 * sidebar draws from these flags too. */
const EXTRA_NAV_KEYS = ['new_registration', 'registration_status', 'wallet']

/** Reads a module's enabled_roles. A missing row means "not configured
 * yet" and reads as ENABLED — these rows are only created the first time
 * IT opens the Modules page, and failing closed there would black out
 * pages nobody ever chose to disable. A failed read is different: it
 * throws, so a page IT switched off never comes back because of it. */
async function enabledRolesFor(moduleKeys: string[]): Promise<Record<string, string[] | null>> {
  const supabaseAdmin = createServiceClient()
  const { data, error } = await supabaseAdmin.from('s_modules').select('module_key, enabled_roles').in('module_key', moduleKeys)
  if (error) throw error
  const out: Record<string, string[] | null> = {}
  for (const key of moduleKeys) out[key] = null
  for (const row of data || []) out[row.module_key as string] = (row.enabled_roles as string[]) || []
  return out
}

/** THE gate. Every guarded page and every page-scoped data action runs
 * this against the real session, never a client-supplied role. */
export async function requirePageModule(moduleKey: string) {
  const caller = await verifyCaller()
  if (!caller) return { ok: false as const, error: 'Not authenticated, or your account is inactive.' }
  if (isClosedToCustomer(moduleKey, caller.role)) return { ok: false as const, error: 'This page is not available to customers.' }
  if (!isGovernedBy(moduleKey, caller.role)) return { ok: true as const, caller }

  let enabled: string[] | null
  try {
    enabled = (await enabledRolesFor([moduleKey]))[moduleKey]
  } catch (error) {
    console.error(`Error checking module ${moduleKey}:`, error)
    return { ok: false as const, error: 'Could not check your access. Please try again.' }
  }
  if (enabled === null) return { ok: true as const, caller }
  if (!enabled.includes(caller.role)) {
    return { ok: false as const, error: 'This page is not enabled for your role.' }
  }
  return { ok: true as const, caller }
}

/** Every page flag for the caller's own role in one round trip — the
 * layouts use this to decide which nav links to draw. Non-authoritative
 * by design: requirePageModule above is what actually protects a page. */
export async function getMyNavModulesAction(): Promise<Record<string, boolean>> {
  const caller = await verifyCaller()
  const keys: string[] = [...Object.values(PAGE_MODULES), ...EXTRA_NAV_KEYS]
  if (!caller) return Object.fromEntries(keys.map((k) => [k, false]))

  let enabled: Record<string, string[] | null> | null = null
  try {
    enabled = await enabledRolesFor(keys)
  } catch (error) {
    console.error('Error reading page modules:', error)
  }
  return Object.fromEntries(
    keys.map((k) => {
      if (isClosedToCustomer(k, caller.role)) return [k, false]
      if (!isGovernedBy(k, caller.role)) return [k, true]
      if (!enabled) return [k, false]
      const rows = enabled[k]
      return [k, rows === null ? true : rows.includes(caller.role)]
    })
  )
}
