'use server'

import { createClient, createServiceClient } from '@/lib/supabase/server'
import { verifyCaller } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/auth'
import { fetchAllRows } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/data/fetch-all'
import { getMfaMode, clearMfaModeCache } from '@/lib/mfa/mode'
import { isMfaMode, hasVerifiedTotp, type MfaMode } from '@/lib/mfa/policy.mjs'

/** MFA settings are IT-only — deliberately NOT requireAdminPeer, which
 * would also let Company and Governing Council change them. */
async function requireIt() {
  const caller = await verifyCaller()
  if (!caller || caller.role !== 'it') return { ok: false as const, error: 'Only IT can manage multi-factor authentication.' }
  return { ok: true as const, id: caller.id }
}

/** Current mode plus how many staff have an authenticator app set up. */
export async function getMfaAdminOverviewAction() {
  try {
    const gate = await requireIt()
    if (!gate.ok) return { success: false as const, error: gate.error }
    const admin = createServiceClient()
    const mode = await getMfaMode(await createClient())

    const { data: profiles } = await fetchAllRows<{ id: string; role: string }>(() => admin.from('s_realestate_users').select('id, role'))
    const roleById = new Map(profiles.map((p) => [p.id, p.role]))
    let staffTotal = 0
    let staffEnrolled = 0
    for (const role of roleById.values()) if (role !== 'customer') staffTotal++
    for (let page = 1; ; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 })
      if (error) throw error
      for (const u of data.users) {
        const role = roleById.get(u.id)
        if (role && role !== 'customer' && hasVerifiedTotp(u)) staffEnrolled++
      }
      if (data.users.length < 1000) break
    }
    return { success: true as const, mode, staffTotal, staffEnrolled }
  } catch (e: any) {
    console.error('getMfaAdminOverviewAction', e)
    return { success: false as const, error: 'Could not load MFA settings.' }
  }
}

export async function setMfaModeAction(mode: MfaMode) {
  try {
    const gate = await requireIt()
    if (!gate.ok) return { success: false as const, error: gate.error }
    if (!isMfaMode(mode)) return { success: false as const, error: 'Invalid MFA mode.' }
    const admin = createServiceClient()
    const { error } = await admin.from('s_security_settings').upsert({ id: 1, mfa_mode: mode, updated_by: gate.id, updated_at: new Date().toISOString() })
    if (error) throw error
    await clearMfaModeCache()
    return { success: true as const }
  } catch (e: any) {
    console.error('setMfaModeAction', e)
    return { success: false as const, error: 'Could not save the MFA setting.' }
  }
}

/** Lost phone: remove someone's authenticator and backup codes. They set up
 * a new one at their next sign-in where MFA is required. */
export async function resetUserMfaAction(userId: string) {
  try {
    const gate = await requireIt()
    if (!gate.ok) return { success: false as const, error: gate.error }
    const admin = createServiceClient()
    const { data: target } = await admin.from('s_realestate_users').select('id, full_name').eq('id', userId).maybeSingle()
    if (!target) return { success: false as const, error: 'User not found.' }
    const { data: factors, error } = await admin.auth.admin.mfa.listFactors({ userId })
    if (error) throw error
    for (const f of factors?.all ?? []) {
      const { error: dErr } = await admin.auth.admin.mfa.deleteFactor({ id: f.id, userId })
      if (dErr) throw dErr
    }
    await admin.from('s_mfa_backup_codes').delete().eq('user_id', userId)
    return { success: true as const, removed: factors?.all?.length ?? 0 }
  } catch (e: any) {
    console.error('resetUserMfaAction', e)
    return { success: false as const, error: 'Could not reset MFA for this user.' }
  }
}
