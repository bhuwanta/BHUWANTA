'use server'

import { requireCrmAction } from '@/lib/auth/permissions'
import { createServiceClient } from '@/lib/supabase/server'

/** Per-user CRM sidebar order (table crm_user_preferences). Only ever acts on the caller. */
export async function getMySidebarOrder(): Promise<{ success: boolean; order: string[] | null; error?: string }> {
  try {
    const staff = await requireCrmAction()
    const admin = createServiceClient()
    const { data, error } = await admin.from('crm_user_preferences').select('sidebar_order').eq('user_id', staff.id).maybeSingle()
    if (error) throw error
    return { success: true, order: Array.isArray(data?.sidebar_order) ? data!.sidebar_order : null }
  } catch (e: any) {
    return { success: false, order: null, error: e?.message || 'Failed to load sidebar order' }
  }
}

/** order = menu ids in the wanted order, or null to reset to the default. */
export async function saveMySidebarOrder(order: string[] | null): Promise<{ success: boolean; error?: string }> {
  try {
    const staff = await requireCrmAction()
    if (order !== null) {
      if (!Array.isArray(order) || order.length > 40) return { success: false, error: 'Invalid order.' }
      const seen = new Set<string>()
      for (const id of order) {
        if (typeof id !== 'string' || !/^[a-z_]{1,40}$/.test(id) || seen.has(id)) return { success: false, error: 'Invalid order.' }
        seen.add(id)
      }
    }
    const admin = createServiceClient()
    const { error } = await admin.from('crm_user_preferences').upsert(
      { user_id: staff.id, sidebar_order: order, updated_at: new Date().toISOString() },
      { onConflict: 'user_id' }
    )
    if (error) throw error
    return { success: true }
  } catch (e: any) {
    return { success: false, error: e?.message || 'Failed to save sidebar order' }
  }
}
