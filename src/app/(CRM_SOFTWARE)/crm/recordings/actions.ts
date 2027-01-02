'use server'

import { createServiceClient } from '@/lib/supabase/server'
import { requireCrmAction } from '@/lib/auth/permissions'
import { deleteDriveFile } from '@/lib/google-drive'
import { staffName } from '@/lib/calls/server'
import { isUuid } from '@/lib/calls/phone'
import { CALL_VIEW_COLUMNS, toCallView, type CallView } from '@/lib/calls/shared'

const NO = 'You do not have permission to do this.'
const PAGE = 50

export interface CallFilters {
  tab: 'leads' | 'other'; search?: string; from?: string; to?: string
  userId?: string; status?: string; /** A key from Modules → Lead Sources */ source?: string; direction?: string; page?: number
}

export interface CallGroup {
  phoneKey: string; leadId: string | null; name: string | null; project: string | null; source: string | null; status: string | null
  followUpAt: string | null; lastAt: string; lastDirection: 'outgoing' | 'incoming'; lastDuration: number
  note: string | null; by: string; calls: number; recordings: number; latestRecordingId: string | null
}

const day = (v: string | undefined, end: boolean) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T${end ? '23:59:59.999' : '00:00:00'}+05:30` : null)

/** One row per phone number, latest call first. */
export async function listCallGroups(f: CallFilters): Promise<{ rows: CallGroup[]; total: number; pageSize: number; error?: string }> {
  const none = { rows: [], total: 0, pageSize: PAGE }
  try { await requireCrmAction('recordings', 'edit') } catch { return { ...none, error: NO } }
  const page = Math.max(1, Math.floor(Number(f?.page) || 1))
  const { data, error } = await createServiceClient().rpc('crm_call_groups', {
    p_leads: f.tab !== 'other', p_search: String(f.search || '').trim().slice(0, 80) || null, p_from: day(f.from, false), p_to: day(f.to, true),
    p_user: isUuid(f.userId) ? f.userId : null,
    p_lead_status: f.tab !== 'other' && f.status ? String(f.status).slice(0, 60) : null,
    p_source: f.tab !== 'other' && f.source ? String(f.source).slice(0, 80) : null,
    p_direction: f.direction === 'incoming' || f.direction === 'outgoing' ? f.direction : null,
    p_limit: PAGE, p_offset: (page - 1) * PAGE,
  })
  if (error) { console.error('Recordings list failed:', error.message); return { ...none, error: 'Could not load the recordings.' } }
  const rows: CallGroup[] = (data || []).map((r: any) => ({
    phoneKey: r.phone_key, leadId: r.lead_id, name: r.lead_name, project: r.lead_project, source: r.lead_source, status: r.lead_status,
    followUpAt: r.follow_up_at, lastAt: r.last_at, lastDirection: r.last_direction, lastDuration: r.last_duration,
    note: r.last_note, by: r.last_user_name, calls: Number(r.call_count), recordings: Number(r.recording_count), latestRecordingId: r.latest_recording_id,
  }))
  return { rows, total: Number(data?.[0]?.total_count || 0), pageSize: PAGE }
}

/** Every call with one number ('' = hidden numbers). */
export async function getNumberCalls(phoneKey: string): Promise<{ data: CallView[]; error?: string }> {
  try { await requireCrmAction('recordings', 'edit') } catch { return { data: [], error: NO } }
  const { data, error } = await createServiceClient().from('lead_calls').select(CALL_VIEW_COLUMNS).eq('phone_key', String(phoneKey || '').slice(0, 30))
    .in('status', ['dialing', 'ended']).order('requested_at', { ascending: false }).limit(200)
  if (error) return { data: [], error: 'Could not load the calls.' }
  return { data: (data || []).map(toCallView) }
}

/** People who have made or taken calls, for the Telecaller filter. */
export async function getCallers(): Promise<{ id: string; name: string }[]> {
  try { await requireCrmAction('recordings', 'edit') } catch { return [] }
  const db = createServiceClient()
  const { data: phones } = await db.from('call_devices').select('user_id')
  const ids = [...new Set((phones || []).map((d: any) => d.user_id))]
  if (!ids.length) return []
  const { data } = await db.from('profiles').select('id, name, email').in('id', ids)
  return (data || []).map((p: any) => ({ id: p.id, name: p.name || p.email || 'Unknown user' })).sort((a: any, b: any) => a.name.localeCompare(b.name))
}

/** Removes the audio from Google Drive. The call, its result and its notes stay. */
export async function deleteRecording(callId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  let staff
  try { staff = await requireCrmAction('recordings', 'edit') } catch { return { ok: false, error: NO } }
  if (!isUuid(callId)) return { ok: false, error: 'Recording not found.' }
  const db = createServiceClient()
  const { data: call } = await db.from('lead_calls').select('drive_file_id, recording_status').eq('id', callId).maybeSingle()
  if (!call || call.recording_status !== 'saved' || !call.drive_file_id) return { ok: false, error: 'This recording is already gone.' }
  try { await deleteDriveFile(call.drive_file_id) } catch { return { ok: false, error: 'Google Drive could not be reached, so nothing was deleted. Please try again.' } }
  const { error } = await db.from('lead_calls').update({ recording_status: 'deleted', recording_deleted_at: new Date().toISOString() }).eq('id', callId)
  await db.from('call_recording_access_log').insert({ call_id: callId, user_id: staff.id, user_name: await staffName(db, staff.id), action: 'delete' })
  return error ? { ok: false, error: 'The recording was deleted, but the list could not be updated. Refresh the page.' } : { ok: true }
}
