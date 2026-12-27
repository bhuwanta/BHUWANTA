import { fetchAllRows } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/data/fetch-all'
// Scope + availability helpers shared by the registrations badge in
// platform/access and the registration-status module. Deliberately NOT a
// 'use server' file: getVisiblePendingRegistrationIds takes a Supabase
// client and isMissingTableError is synchronous, so neither could be
// exported from one. Keeping them in a single place is what stops the
// badge count and "mark all as read" from ever disagreeing about scope.

import { createServiceClient } from '@/lib/supabase/server'
import { isAdminPeer, isSalesRole, isOperationManager } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/access/permissions'
import { teamRegistrationsQuery } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/org/downline'

/** A "table doesn't exist" error, however it's reported: PostgREST
 * surfaces it as a PGRST205 schema-cache miss, raw Postgres as 42P01.
 * Used to degrade gracefully when migration 006 hasn't been run yet. */
export function isMissingTableError(error: { code?: string } | null): boolean {
  return error?.code === 'PGRST205' || error?.code === '42P01'
}

/** Is `moduleKey` switched on for `role`? Missing module row reads as
 * enabled, NOT disabled: these two modules seed themselves on first
 * visit to the Modules page (ensureNewRegistrationModuleExists /
 * ensureRegistrationStatusModuleExists), so a system where IT hasn't
 * opened that page yet has no row at all — failing closed there would
 * lock every sales tier out of a core feature until IT happened to
 * click into Modules. A failed read is not a missing row: it reads as
 * disabled, so a module IT switched off stays off. */
export async function isModuleEnabledFor(moduleKey: string, role: string): Promise<boolean> {
  const supabaseAdmin = createServiceClient()
  const { data, error } = await supabaseAdmin.from('s_modules').select('enabled_roles').eq('module_key', moduleKey).maybeSingle()
  if (error) {
    console.error(`Error checking module ${moduleKey}:`, error)
    return false
  }
  if (!data) return true
  return ((data.enabled_roles as string[]) || []).includes(role)
}

/** Ids of every `pending_registration` row this caller is allowed to
 * see — company-wide for IT/CEO and Operation Manager, self+team for
 * Governing Council and the sales tiers (§4 walling). Shared by the badge count and the
 * mark-all-read action so the two can never disagree about scope. */
export async function getVisiblePendingRegistrationIds(
  supabaseAdmin: ReturnType<typeof createServiceClient>,
  caller: { id: string; role: Parameters<typeof isAdminPeer>[0] }
): Promise<string[] | null> {
  let teamOnly = false

  const isGc = caller.role === 'governing_council'
  if (isGc || (!isAdminPeer(caller.role) && !isOperationManager(caller.role))) {
    if (!isGc && !isSalesRole(caller.role)) return null
    teamOnly = true
  }

  const { data, error } = await fetchAllRows(() => {
    const q = teamOnly
      ? teamRegistrationsQuery(supabaseAdmin, caller.id, 'id', { assigned: isGc })
      : supabaseAdmin.from('s_new_registrations').select('id')
    return q.eq('status', 'pending_registration')
  })
  if (error) throw error
  return (data || []).map((r: any) => r.id as string)
}

