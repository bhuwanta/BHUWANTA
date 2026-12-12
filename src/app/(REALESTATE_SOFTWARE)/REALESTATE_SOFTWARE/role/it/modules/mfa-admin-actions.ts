'use server'

import { createClient, createServiceClient } from '@/lib/supabase/server'
import { verifyCaller } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/auth'
import { getMfaMode, setCachedMfaMode } from '@/lib/mfa/mode'
import { isMfaMode, type MfaMode } from '@/lib/mfa/policy.mjs'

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

    // One database call (migration 019) instead of paging through every
    // auth user; TEST accounts (@bhuwanta-test.local) are not counted.
    const { data, error } = await admin.rpc('s_mfa_staff_counts')
    if (error) throw error
    const row = (Array.isArray(data) ? data[0] : data) as { staff_total: number; staff_enrolled: number } | null
    return { success: true as const, mode, staffTotal: Number(row?.staff_total ?? 0), staffEnrolled: Number(row?.staff_enrolled ?? 0) }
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
    await setCachedMfaMode(mode)
    return { success: true as const }
  } catch (e: any) {
    console.error('setMfaModeAction', e)
    return { success: false as const, error: 'Could not save the MFA setting.' }
  }
}

/** Lost phone: remove someone's authenticator and sign them out on every
 * device (migration 021), so a browser where the code was already entered
 * — possibly the stolen phone itself — can't stay signed in. They set up a
 * new one at their next sign-in where MFA is required. */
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
    const { error: sErr } = await admin.rpc('s_revoke_user_sessions', { target: userId })
    if (sErr) throw sErr
    return { success: true as const, removed: factors?.all?.length ?? 0 }
  } catch (e: any) {
    console.error('resetUserMfaAction', e)
    return { success: false as const, error: 'Could not reset MFA for this user.' }
  }
}
