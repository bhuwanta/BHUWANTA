'use server'

import { createServiceClient } from '@/lib/supabase/server'
import { requireCrmAction } from '@/lib/auth/permissions'
import { canSeeLead, visibleLeadIds } from '@/lib/auth/lead-access'
import { isUuid } from '@/lib/calls/phone'
import { staffName } from '@/lib/calls/server'
import { phoneMatchKey } from '@/lib/lead-phone'
import { FOLLOW_UP_ACTIVITY } from '@/lib/lead-follow-up'
import { cleanNote, type LeadNote, type LeadNoteBrief, type LeadNoteSummary } from '@/lib/lead-notes'

// ---------------------------------------------------------------------------
// Notes on a lead. Anyone who may see the lead reads them; Leads → Edit adds them and pins one on top.
// A note is corrected only by the person who wrote it, and deleted only by a Super Admin,
// so the record of what happened with a customer stays complete.
// ---------------------------------------------------------------------------

type Db = ReturnType<typeof createServiceClient>
type Result = { ok: true } | { ok: false; error: string }
const NO = 'You do not have permission to do this.'
const FAILED = 'Could not save. Please try again.'

/** Written notes, call notes and follow-up notes of these leads, newest first. */
async function notesOf(db: Db, leadIds: string[], userId: string): Promise<Map<string, LeadNote[]>> {
  const { data: leads } = await db.from('leads').select('id, phone').in('id', leadIds)
  // Calls are found by phone number too, like the call history, so a second enquiry of the same person shows them
  const keyOf = new Map((leads || []).map((l: { id: string; phone: string | null }) => [l.id, phoneMatchKey(l.phone)]))
  const keys = [...new Set([...keyOf.values()].filter(Boolean))]
  const callCols = 'id, lead_id, phone_key, user_id, user_name, note, noted_at, requested_at'
  const none = { data: [], error: null }
  const [own, byLead, byKey, followUps, pins] = await Promise.all([
    db.from('lead_notes').select('id, lead_id, user_id, user_name, note, created_at, edited_at').in('lead_id', leadIds).order('created_at', { ascending: false }).limit(1000),
    db.from('lead_calls').select(callCols).in('lead_id', leadIds).not('note', 'is', null).limit(1000),
    keys.length ? db.from('lead_calls').select(callCols).in('phone_key', keys).not('note', 'is', null).limit(1000) : none,
    db.from('lead_activities').select('id, lead_id, metadata, created_at').in('lead_id', leadIds).in('activity_type', [FOLLOW_UP_ACTIVITY.scheduled, FOLLOW_UP_ACTIVITY.changed]).order('created_at', { ascending: false }).limit(1000),
    db.from('lead_note_pins').select('lead_id, note_id').in('lead_id', leadIds),
  ])
  const failed = own.error || byLead.error || byKey.error || followUps.error || pins.error
  if (failed) throw new Error(failed.message)

  /* eslint-disable @typescript-eslint/no-explicit-any */
  const calls = [...new Map([...(byLead.data || []), ...(byKey.data || [])].map((c: any) => [c.id, c])).values()]
  const out = new Map<string, LeadNote[]>()
  for (const id of leadIds) {
    const key = keyOf.get(id)
    const pinned = (pins.data || []).find((p: any) => p.lead_id === id)?.note_id
    const list: LeadNote[] = [
      ...(own.data || []).filter((n: any) => n.lead_id === id).map((n: any): LeadNote => ({ id: n.id, kind: 'note', text: n.note, by: n.user_name, at: n.created_at, editedAt: n.edited_at ?? null, dueAt: null, mine: n.user_id === userId, pinned: n.id === pinned })),
      ...calls.filter((c: any) => c.lead_id === id || (key && c.phone_key === key)).map((c: any): LeadNote => ({ id: c.id, kind: 'call', text: c.note, by: c.user_name || 'Unknown user', at: c.noted_at || c.requested_at, editedAt: null, dueAt: null, mine: c.user_id === userId, pinned: c.id === pinned })),
      ...(followUps.data || []).filter((a: any) => a.lead_id === id && a.metadata?.note).map((a: any): LeadNote => ({ id: a.id, kind: 'follow_up', text: a.metadata.note, by: a.metadata.by_name || 'Unknown user', at: a.created_at, editedAt: null, dueAt: a.metadata.follow_up_at || null, mine: a.metadata.by_id === userId, pinned: a.id === pinned })),
    ]
    /* eslint-enable @typescript-eslint/no-explicit-any */
    if (list.length) out.set(id, list.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()))
  }
  return out
}

/** Every note of one lead, newest first. */
export async function getLeadNotes(leadId: string): Promise<{ data: LeadNote[]; error?: string }> {
  let staff
  try { staff = await requireCrmAction('leads', 'view') } catch { return { data: [], error: NO } }
  if (!isUuid(leadId) || !(await canSeeLead(staff, leadId))) return { data: [], error: 'Lead not found.' }
  try { return { data: (await notesOf(createServiceClient(), [leadId], staff.id)).get(leadId) || [] } } catch (e) {
    console.error('Lead notes failed:', e)
    return { data: [], error: 'Could not load the notes.' }
  }
}

const brief = ({ id, kind, text, by, at }: LeadNote): LeadNoteBrief => ({ id, kind, text: text.slice(0, 200), by, at })

/** How many notes the leads on screen have, the newest one and the pinned one. */
export async function getNoteSummaries(leadIds: string[]): Promise<Record<string, LeadNoteSummary>> {
  let staff
  try { staff = await requireCrmAction('leads', 'view') } catch { return {} }
  const ids = await visibleLeadIds(staff, (Array.isArray(leadIds) ? leadIds : []).filter(isUuid).slice(0, 100))
  if (!ids.length) return {}
  const notes = await notesOf(createServiceClient(), ids, staff.id)
  return Object.fromEntries([...notes].map(([id, list]) => {
    const pinned = list.find((n) => n.pinned)
    return [id, { count: list.length, latest: brief(list[0]), pinned: pinned ? brief(pinned) : null }]
  }))
}

export async function addLeadNote(leadId: string, text: string): Promise<Result> {
  let staff
  try { staff = await requireCrmAction('leads', 'edit') } catch { return { ok: false, error: NO } }
  if (!isUuid(leadId) || !(await canSeeLead(staff, leadId))) return { ok: false, error: 'Lead not found.' }
  const clean = cleanNote(text)
  if (!clean.ok) return clean
  const db = createServiceClient()
  const { error } = await db.from('lead_notes').insert({ lead_id: leadId, user_id: staff.id, user_name: await staffName(db, staff.id), note: clean.note })
  if (error) { console.error('Lead note not saved:', error.message); return { ok: false, error: FAILED } }
  return { ok: true }
}

/** Corrects your own note. The popup then shows when it was edited. */
export async function editLeadNote(noteId: string, text: string): Promise<Result> {
  let staff
  try { staff = await requireCrmAction('leads', 'edit') } catch { return { ok: false, error: NO } }
  if (!isUuid(noteId)) return { ok: false, error: 'Note not found.' }
  const clean = cleanNote(text)
  if (!clean.ok) return clean
  const db = createServiceClient()
  const { data: note } = await db.from('lead_notes').select('lead_id, user_id, note').eq('id', noteId).maybeSingle()
  if (!note || !(await canSeeLead(staff, note.lead_id))) return { ok: false, error: 'Note not found.' }
  if (note.user_id !== staff.id) return { ok: false, error: 'You can only change your own notes.' }
  if (note.note === clean.note) return { ok: true }
  const { error } = await db.from('lead_notes').update({ note: clean.note, edited_at: new Date().toISOString() }).eq('id', noteId)
  return error ? { ok: false, error: FAILED } : { ok: true }
}

/** Keeps one note on top of the lead, in place of the one pinned before. null takes the pin off. */
export async function pinLeadNote(leadId: string, noteId: string | null): Promise<Result> {
  let staff
  try { staff = await requireCrmAction('leads', 'edit') } catch { return { ok: false, error: NO } }
  if (!isUuid(leadId) || !(await canSeeLead(staff, leadId))) return { ok: false, error: 'Lead not found.' }
  const db = createServiceClient()
  if (noteId !== null) {
    const { data, error } = await getLeadNotes(leadId)
    if (error) return { ok: false, error: FAILED }
    if (!data.some((n) => n.id === noteId)) return { ok: false, error: 'Note not found.' }
  }
  const { error } = noteId === null
    ? await db.from('lead_note_pins').delete().eq('lead_id', leadId)
    : await db.from('lead_note_pins').upsert({ lead_id: leadId, note_id: noteId, pinned_by: staff.id, pinned_at: new Date().toISOString() }, { onConflict: 'lead_id' })
  if (error) { console.error('Lead note pin not saved:', error.message); return { ok: false, error: FAILED } }
  return { ok: true }
}

export async function deleteLeadNote(noteId: string): Promise<Result> {
  try { await requireCrmAction('super_admin') } catch { return { ok: false, error: 'Only a Super Admin can delete a note.' } }
  if (!isUuid(noteId)) return { ok: false, error: 'Note not found.' }
  const { error } = await createServiceClient().from('lead_notes').delete().eq('id', noteId)
  return error ? { ok: false, error: 'Could not delete. Please try again.' } : { ok: true }
}
