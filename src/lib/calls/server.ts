import { createServiceClient } from '@/lib/supabase/server'
import { canonicalPhoneNumber } from '@/lib/phone-input'
import { findLeadsByPhone, phoneMatchKey } from '@/lib/lead-phone'
import { getIstCurrentDateString } from '@/lib/timezone'
import { sendSystemMonitoringAlert } from '@/lib/monitoring/alerts'
import { DriveError, createUploadLink, driveFile, newDriveId } from '@/lib/google-drive'
import { recordingExtension, recordingFileName, type CallDirection } from './shared'

/** What the phone tells us about calls, and where recordings go. Server only. */

type Db = ReturnType<typeof createServiceClient>

/**
 * Same person = same key as the leads table index lead_phone_key(). Short numbers (a bank, a local
 * landline) keep their own digits; '' means the number was hidden.
 */
export const callPhoneKey = (raw: string) => phoneMatchKey(canonicalPhoneNumber(raw) || raw) || raw.replace(/\D/g, '')

/** The person's newest enquiry. */
async function leadForNumber(db: Db, phoneKey: string) {
  return phoneKey ? (await findLeadsByPhone(db, phoneKey, 'id, name, phone, created_at')).at(-1) ?? null : null
}

export async function staffName(db: Db, userId: string): Promise<string> {
  const { data } = await db.from('profiles').select('name, email').eq('id', userId).maybeSingle()
  return String(data?.name || '').trim() || data?.email || 'Unknown user'
}

/** Marks dial signals nobody picked up. They can no longer be claimed anyway. */
export async function expireRequests(db: Db, match: { deviceId?: string; callId?: string }) {
  let q = db.from('lead_calls').update({ status: 'failed', fail_reason: 'offline' }).eq('status', 'requested').lt('expires_at', new Date().toISOString())
  if (match.deviceId) q = q.eq('device_id', match.deviceId)
  if (match.callId) q = q.eq('id', match.callId)
  await q
}

/** The phone takes the call. Works once, only for its own call, only while the signal is fresh. */
export async function claimCall(deviceId: string, callId: string): Promise<{ number: string } | null> {
  const { data } = await createServiceClient().from('lead_calls').update({ status: 'dialing' })
    .eq('id', callId).eq('device_id', deviceId).eq('status', 'requested').gt('expires_at', new Date().toISOString())
    .select('phone_key').maybeSingle()
  return data ? { number: data.phone_key } : null
}

export async function failCall(deviceId: string, callId: string, reason: 'busy' | 'no_permission' | 'could_not_dial') {
  await createServiceClient().from('lead_calls').update({ status: 'failed', fail_reason: reason })
    .eq('id', callId).eq('device_id', deviceId).in('status', ['requested', 'dialing']).is('device_call_key', null)
}

export interface PhoneCallReport {
  key: string; number: string; direction: CallDirection
  startedAt: number; durationSeconds: number; phoneNow: number; callId?: string
}

export function parseReport(b: Record<string, any>): PhoneCallReport | null {
  const key = String(b.key || '')
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN)
  const r: PhoneCallReport = {
    key, number: String(b.number || '').slice(0, 40), direction: b.direction,
    startedAt: n(b.startedAt), durationSeconds: Math.floor(n(b.durationSeconds)), phoneNow: n(b.phoneNow), callId: b.callId || undefined,
  }
  const ok = /^[\w-]{1,80}$/.test(key) && (r.direction === 'outgoing' || r.direction === 'incoming')
    && r.startedAt > 0 && r.phoneNow > 0 && r.durationSeconds >= 0 && r.durationSeconds < 86_400
  return ok ? r : null
}

/** Phone clocks can be wrong, so the start is placed on the server's clock. */
export function serverStart(r: Pick<PhoneCallReport, 'startedAt' | 'phoneNow'>, now = Date.now()): Date {
  const drift = now - r.phoneNow
  return new Date(Math.min(now, r.startedAt + (Math.abs(drift) > 120_000 ? drift : 0)))
}

/**
 * Saves one finished call. Repeats are safe: the phone's own key finds the same row again.
 * A call the CRM started keeps its row, so notes typed during the call stay with it.
 */
export async function reportCall(device: { id: string; user_id: string }, r: PhoneCallReport): Promise<{ id: string; recording: string } | null> {
  const db = createServiceClient()
  const known = async () => (await db.from('lead_calls').select('id, recording_status').eq('device_id', device.id).eq('device_call_key', r.key).maybeSingle()).data
  const before = await known()
  if (before) return { id: before.id, recording: before.recording_status }

  const started = serverStart(r)
  const phoneKey = callPhoneKey(r.number)
  const facts = {
    device_call_key: r.key, status: 'ended', fail_reason: null, direction: r.direction, started_at: started.toISOString(),
    ended_at: new Date(started.getTime() + r.durationSeconds * 1000).toISOString(), duration_seconds: r.durationSeconds,
    // The recording clock starts here; the phone uploads next.
    recording_status: r.durationSeconds > 0 ? 'pending' : 'none',
  }

  if (r.direction === 'outgoing') {
    // Started from the CRM? By id, or by number when the app was restarted during the call.
    let q = db.from('lead_calls').select('id').eq('device_id', device.id).eq('source', 'crm').eq('phone_key', phoneKey)
      .is('device_call_key', null).in('status', ['dialing', 'failed'])
      .gte('requested_at', new Date(started.getTime() - 120_000).toISOString()).lte('requested_at', new Date(started.getTime() + 60_000).toISOString())
    if (r.callId) q = q.eq('id', r.callId)
    const { data: mine } = await q.order('requested_at', { ascending: false }).limit(1)
    if (mine?.[0]) {
      const { data } = await db.from('lead_calls').update(facts).eq('id', mine[0].id).is('device_call_key', null).select('id, recording_status').maybeSingle()
      if (data) return { id: data.id, recording: data.recording_status }
    }
  }

  const lead = await leadForNumber(db, phoneKey)
  const { data, error } = await db.from('lead_calls').insert({
    ...facts, lead_id: lead?.id ?? null, phone_key: phoneKey, user_id: device.user_id, user_name: await staffName(db, device.user_id),
    device_id: device.id, source: 'phone', requested_at: started.toISOString(),
  }).select('id, recording_status').maybeSingle()
  if (data) return { id: data.id, recording: data.recording_status }
  const again = await known() // two reports of the same call at once
  if (again) return { id: again.id, recording: again.recording_status }
  console.error('Could not save a phone call:', error?.message)
  return null
}

export const MAX_RECORDING_BYTES = 300 * 1024 * 1024

/** Gives the phone a one-time upload link, or tells it the recording is already in Drive. */
export async function startRecording(deviceId: string, callId: string, size: number, mime: string): Promise<{ done: true } | { url: string } | null> {
  const ext = recordingExtension(mime)
  if (!ext || !Number.isInteger(size) || size <= 0 || size > MAX_RECORDING_BYTES) return null
  const db = createServiceClient()
  const { data: call } = await db.from('lead_calls').select('id, lead_id, phone_key, direction, started_at, duration_seconds, recording_status, drive_file_id')
    .eq('id', callId).eq('device_id', deviceId).eq('status', 'ended').maybeSingle()
  if (!call || call.duration_seconds <= 0) return null
  if (call.recording_status === 'saved' || call.recording_status === 'deleted') return { done: true }

  let fileId = call.drive_file_id as string | null
  if (fileId) {
    // The upload may have finished with only the answer lost.
    const there = await driveFile(fileId)
    if (there && there.size > 0) { await markSaved(db, callId, there.size); return { done: true } }
  } else {
    await db.from('lead_calls').update({ drive_file_id: await newDriveId() }).eq('id', callId).is('drive_file_id', null)
    fileId = (await db.from('lead_calls').select('drive_file_id').eq('id', callId).maybeSingle()).data?.drive_file_id
    if (!fileId) return null
  }

  const lead = call.lead_id
    ? (await db.from('leads').select('name').eq('id', call.lead_id).maybeSingle()).data
    : await leadForNumber(db, call.phone_key)
  const name = recordingFileName({ leadName: lead?.name, phoneKey: call.phone_key, at: call.started_at, direction: call.direction, ext })
  const url = await createUploadLink({ fileId, day: getIstCurrentDateString(new Date(call.started_at)), name, mime, size, callId })
  await db.from('lead_calls').update({ recording_status: 'uploading', recording_name: name, recording_mime: mime, recording_size: size })
    .eq('id', callId).in('recording_status', ['pending', 'uploading', 'missing', 'needs_check'])
  return { url }
}

const markSaved = (db: Db, callId: string, size: number) => db.from('lead_calls')
  .update({ recording_status: 'saved', recording_size: size, recording_saved_at: new Date().toISOString() })
  .eq('id', callId).in('recording_status', ['pending', 'uploading', 'missing', 'needs_check'])

/** Checks the file really is in Drive, complete, before anyone sees "Recording saved". */
export async function finishRecording(deviceId: string, callId: string): Promise<boolean> {
  const db = createServiceClient()
  const { data: call } = await db.from('lead_calls').select('recording_status, recording_size, drive_file_id').eq('id', callId).eq('device_id', deviceId).maybeSingle()
  if (!call) return false
  if (call.recording_status === 'saved' || call.recording_status === 'deleted') return true
  if (!call.drive_file_id) return false
  const file = await driveFile(call.drive_file_id)
  if (!file || file.trashed || file.size !== Number(call.recording_size)) return false
  const { error } = await markSaved(db, callId, file.size)
  return !error
}

/** The phone looked and has no recording to send, or could not tell which file is the right one. */
export async function noRecording(deviceId: string, callId: string, why: 'missing' | 'needs_check') {
  await createServiceClient().from('lead_calls').update({ recording_status: why })
    .eq('id', callId).eq('device_id', deviceId).in('recording_status', ['pending', 'uploading'])
}

/** The phone keeps the file and tries again; the Super Admin hears about it at most every 6 hours. */
export async function reportDriveProblem(e: unknown) {
  const err = e instanceof DriveError ? e : new DriveError('failed', 'Google Drive could not be reached.')
  if (!(e instanceof DriveError)) console.error('Recording upload failed:', e)
  if (err.kind === 'failed') return // usually passes by itself; the daily check reports what is left
  await sendSystemMonitoringAlert({
    title: 'Call recordings cannot be saved',
    items: [{
      service: 'Google Drive', status: 'CRITICAL', message: err.message,
      details: 'Recordings are waiting safely on the phones and will upload by themselves once this is fixed.',
      actionRequired: err.kind === 'full' ? 'Free up space in the Google Drive account.' : 'Open Modules → Call recording and connect Google Drive.',
    }],
    cooldownKey: `call-drive-${err.kind}`, cooldownSeconds: 6 * 3600, triggeredBy: 'Click to call',
  }).catch(() => {})
}

/** Recordings that belong to a lead can be heard with View; the rest need Edit. */
export async function callHasLead(db: Db, call: { lead_id: string | null; phone_key: string }): Promise<boolean> {
  return !!call.lead_id || !!(await leadForNumber(db, call.phone_key))
}
