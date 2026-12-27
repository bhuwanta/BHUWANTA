'use server'

import { createServiceClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { requireCrmAction } from '@/lib/auth/permissions'
import { canSeeLead } from '@/lib/auth/lead-access'
import { FOLLOW_UP_ACTIVITY, activityLabel, validateFollowUp, type FollowUpInput } from '@/lib/lead-follow-up'

// ---------------------------------------------------------------------------
// Follow ups: separate from status. One pending follow up per lead
// (leads.follow_up_at + follow_up_note); every change is logged in lead_activities.
// ---------------------------------------------------------------------------

export type FollowUpState = { follow_up_at: string | null; follow_up_note: string | null }
type FollowUpActionResult = ({ success: true } & FollowUpState) | { success: false; error: string }

export interface FollowUpLogEntry {
  id: string
  type: string
  label: string
  /** When this entry was logged */
  at: string
  /** The follow-up time this entry is about */
  dueAt: string | null
  /** The earlier time, when a follow up was moved */
  previousDueAt: string | null
  note: string | null
  by: string | null
}

const FU_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const istLabel = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true }) : ''

async function fuActorName(db: ReturnType<typeof createServiceClient>, staff: { id: string; email: string }): Promise<string> {
  const { data } = await db.from('profiles').select('name, email').eq('id', staff.id).maybeSingle()
  return String(data?.name || '').trim() || data?.email || staff.email || 'Unknown user'
}

async function logFollowUp(db: ReturnType<typeof createServiceClient>, leadId: string, type: string, description: string, metadata: Record<string, unknown>) {
  const { error } = await db.from('lead_activities').insert({
    lead_id: leadId, activity_type: type, details: description, description, metadata, created_at: new Date().toISOString(),
  })
  if (error) console.error('Follow-up history log failed:', error.message)
}

function revalidateFollowUpViews() {
  revalidatePath('/crm/leads')
  revalidatePath('/crm')
}

/** Schedule a follow up, or change the pending one. Times in the past are rejected. */
export async function scheduleFollowUp(leadId: string, input: FollowUpInput): Promise<FollowUpActionResult> {
  let staff
  try { staff = await requireCrmAction('leads', 'edit') } catch { return { success: false, error: 'Not authorized.' } }
  if (!FU_UUID_RE.test(String(leadId || ''))) return { success: false, error: 'Invalid lead.' }
  if (!(await canSeeLead(staff, leadId))) return { success: false, error: 'Lead not found.' }
  const valid = validateFollowUp(input)
  if (!valid.ok) return { success: false, error: valid.error }

  const db = createServiceClient()
  const { data: lead, error: fetchErr } = await db.from('leads').select('id, follow_up_at, follow_up_note').eq('id', leadId).maybeSingle()
  if (fetchErr || !lead) return { success: false, error: fetchErr?.message || 'Lead not found.' }

  const { error: updErr } = await db.from('leads')
    .update({ follow_up_at: valid.iso, follow_up_note: valid.note, updated_at: new Date().toISOString() }).eq('id', leadId)
  if (updErr) return { success: false, error: updErr.message }

  const by = await fuActorName(db, staff)
  const changed = Boolean(lead.follow_up_at)
  await logFollowUp(db, leadId,
    changed ? FOLLOW_UP_ACTIVITY.changed : FOLLOW_UP_ACTIVITY.scheduled,
    changed
      ? `Follow up moved to ${istLabel(valid.iso)} (was ${istLabel(lead.follow_up_at)}): ${valid.note} · by ${by}`
      : `Follow up for ${istLabel(valid.iso)}: ${valid.note} · by ${by}`,
    { follow_up_at: valid.iso, note: valid.note, by_id: staff.id, by_name: by,
      ...(changed ? { previous_at: lead.follow_up_at, previous_note: lead.follow_up_note } : {}) })

  revalidateFollowUpViews()
  return { success: true, follow_up_at: valid.iso, follow_up_note: valid.note }
}

/** Close the pending follow up: 'done' (it happened) or 'removed' (cancelled). */
async function closeFollowUp(leadId: string, outcome: 'done' | 'removed'): Promise<FollowUpActionResult> {
  let staff
  try { staff = await requireCrmAction('leads', 'edit') } catch { return { success: false, error: 'Not authorized.' } }
  if (!FU_UUID_RE.test(String(leadId || ''))) return { success: false, error: 'Invalid lead.' }
  if (!(await canSeeLead(staff, leadId))) return { success: false, error: 'Lead not found.' }

  const db = createServiceClient()
  const { data: lead, error: fetchErr } = await db.from('leads').select('id, follow_up_at, follow_up_note').eq('id', leadId).maybeSingle()
  if (fetchErr || !lead) return { success: false, error: fetchErr?.message || 'Lead not found.' }
  if (!lead.follow_up_at) return { success: false, error: 'This lead has no pending follow up.' }

  const { error: updErr } = await db.from('leads')
    .update({ follow_up_at: null, follow_up_note: null, updated_at: new Date().toISOString() }).eq('id', leadId)
  if (updErr) return { success: false, error: updErr.message }

  const by = await fuActorName(db, staff)
  await logFollowUp(db, leadId,
    outcome === 'done' ? FOLLOW_UP_ACTIVITY.done : FOLLOW_UP_ACTIVITY.removed,
    `${outcome === 'done' ? 'Follow up done' : 'Follow up removed'} (was due ${istLabel(lead.follow_up_at)})${lead.follow_up_note ? `: ${lead.follow_up_note}` : ''} · by ${by}`,
    { follow_up_at: lead.follow_up_at, note: lead.follow_up_note, by_id: staff.id, by_name: by })

  revalidateFollowUpViews()
  return { success: true, follow_up_at: null, follow_up_note: null }
}

export async function completeFollowUp(leadId: string) { return closeFollowUp(leadId, 'done') }
export async function removeFollowUp(leadId: string) { return closeFollowUp(leadId, 'removed') }

/** Follow-up history for one lead, newest first. */
export async function getFollowUpHistory(leadId: string): Promise<{ data: FollowUpLogEntry[]; error?: string }> {
  let staff
  try { staff = await requireCrmAction('leads', 'view') } catch { return { data: [], error: 'Not authorized.' } }
  if (!FU_UUID_RE.test(String(leadId || ''))) return { data: [], error: 'Invalid lead.' }
  if (!(await canSeeLead(staff, leadId))) return { data: [], error: 'Lead not found.' }

  const { data, error } = await createServiceClient().from('lead_activities')
    .select('id, activity_type, metadata, created_at')
    .eq('lead_id', leadId)
    .in('activity_type', Object.values(FOLLOW_UP_ACTIVITY))
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) return { data: [], error: 'Could not load the follow-up history.' }

  return {
    data: (data || []).map((a: any) => {
      const m = a.metadata && typeof a.metadata === 'object' ? a.metadata : {}
      return {
        id: String(a.id), type: a.activity_type, label: activityLabel(a.activity_type), at: a.created_at,
        dueAt: m.follow_up_at || null, previousDueAt: m.previous_at || null, note: m.note || null, by: m.by_name || null,
      }
    }),
  }
}
