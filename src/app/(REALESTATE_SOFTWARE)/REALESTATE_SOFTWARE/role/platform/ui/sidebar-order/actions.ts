'use server'

import { createServiceClient } from '@/lib/supabase/server'
import { verifyCaller } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/auth'

/** The caller's own saved sidebar order (migration 017), or null for the
 * role default. Always the verified caller's — no user id is accepted, so
 * nobody can read or overwrite someone else's. */
export async function getMySidebarOrderAction(): Promise<string[] | null> {
  try {
    const caller = await verifyCaller()
    if (!caller) return null
    const supabaseAdmin = createServiceClient()
    const { data } = await supabaseAdmin.from('s_user_preferences').select('sidebar_order').eq('user_id', caller.id).maybeSingle()
    return (data?.sidebar_order as string[] | null) ?? null
  } catch (error) {
    console.error('getMySidebarOrderAction error:', error)
    return null
  }
}

/** Saves the caller's order; pass null to go back to the role default.
 * Only ever reorders — the sidebar still decides which links exist, so a
 * path saved here can't grant access to a page. */
export async function saveMySidebarOrderAction(order: string[] | null): Promise<{ success: boolean; error?: string }> {
  try {
    const caller = await verifyCaller()
    if (!caller) return { success: false, error: 'Not authenticated.' }

    if (order !== null) {
      const valid =
        Array.isArray(order) &&
        order.length <= 40 &&
        order.every((p) => typeof p === 'string' && p.length <= 80 && (p === '' || p.startsWith('/'))) &&
        new Set(order).size === order.length
      if (!valid) return { success: false, error: 'Invalid sidebar order.' }
    }

    const supabaseAdmin = createServiceClient()
    const { error } = await supabaseAdmin
      .from('s_user_preferences')
      .upsert({ user_id: caller.id, sidebar_order: order, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
    if (error) throw error
    return { success: true }
  } catch (error: unknown) {
    console.error('saveMySidebarOrderAction error:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Failed to save sidebar order.' }
  }
}
