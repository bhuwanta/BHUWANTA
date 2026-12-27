import { createServiceClient } from '@/lib/supabase/server'
import { findLeadsByPhone } from '@/lib/lead-phone'
import type { CrmStaff } from './permissions'

/**
 * Which leads a person may touch. The database already hides other people's leads from the browser, but
 * code using the service client skips those rules, so it must ask here first.
 */

/** The leads out of `leadIds` this person may see. */
export async function visibleLeadIds(staff: CrmStaff, leadIds: string[]): Promise<string[]> {
  if (!staff.ownLeadsOnly || !leadIds.length) return leadIds
  const { data } = await createServiceClient().from('lead_assignments').select('lead_id').eq('user_id', staff.id).in('lead_id', leadIds)
  const mine = new Set((data || []).map((a: { lead_id: string }) => a.lead_id))
  return leadIds.filter((id) => mine.has(id))
}

export async function canSeeLead(staff: CrmStaff, leadId: string): Promise<boolean> {
  return (await visibleLeadIds(staff, [leadId])).length > 0
}

/** A call belongs to a lead directly, or by phone number when the same person has several leads. */
export async function canSeeCall(staff: CrmStaff, call: { lead_id: string | null; phone_key: string }): Promise<boolean> {
  if (!staff.ownLeadsOnly) return true
  const samePhone = await findLeadsByPhone(createServiceClient(), call.phone_key, 'id, phone')
  const ids = [...new Set([call.lead_id, ...samePhone.map((l) => l.id as string)].filter((id): id is string => !!id))]
  return (await visibleLeadIds(staff, ids)).length > 0
}
