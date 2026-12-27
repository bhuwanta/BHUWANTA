/**
 * Click to call: names, labels and rules shared by the server, the CRM screens and the tests.
 * No server imports here.
 */

export const RECORDING_KEEP_DAYS = 90
/** How long the phone has to take a dial signal. After this it can never dial. */
export const DIAL_SECONDS = 15
export const CALL_NOTE_MAX = 2000
export const CALL_OPENING_LINE = 'This call is recorded for quality purposes.'

export const CALL_RESULTS = [
  { value: 'answered', label: 'Answered' },
  { value: 'interested', label: 'Interested' },
  { value: 'call_later', label: 'Call later' },
  { value: 'no_answer', label: 'No answer' },
  { value: 'busy_off', label: 'Busy / switched off' },
  { value: 'not_interested', label: 'Not interested' },
  { value: 'wrong_number', label: 'Wrong number' },
] as const
export type CallResult = typeof CALL_RESULTS[number]['value']
export const isCallResult = (v: unknown): v is CallResult => CALL_RESULTS.some((r) => r.value === v)
export const callResultLabel = (v?: string | null) => CALL_RESULTS.find((r) => r.value === v)?.label ?? ''

export type CallDirection = 'outgoing' | 'incoming'
export type CallStatus = 'requested' | 'dialing' | 'ended' | 'failed'
export type RecordingStatus = 'none' | 'pending' | 'uploading' | 'saved' | 'missing' | 'needs_check' | 'deleted'

/** One call as the CRM screens see it. No Drive id or link ever reaches the browser. */
export interface CallView {
  id: string
  direction: CallDirection
  status: CallStatus
  failReason: string | null
  at: string
  durationSeconds: number
  result: string | null
  note: string | null
  by: string
  userId: string | null
  recording: RecordingStatus
  recordingName: string | null
}

export function toCallView(r: any): CallView {
  return {
    id: r.id, direction: r.direction, status: r.status, failReason: r.fail_reason ?? null,
    at: r.started_at || r.requested_at, durationSeconds: r.duration_seconds || 0,
    result: r.result ?? null, note: r.note ?? null, by: r.user_name || '', userId: r.user_id ?? null,
    recording: r.recording_status, recordingName: r.recording_name ?? null,
  }
}
export const CALL_VIEW_COLUMNS = 'id, direction, status, fail_reason, requested_at, started_at, duration_seconds, result, note, user_name, user_id, recording_status, recording_name'

export const RECORDING_LABEL: Record<RecordingStatus, string> = {
  none: 'Not answered',
  pending: 'Waiting for the recording',
  uploading: 'Uploading',
  saved: 'Recording saved',
  missing: 'No recording',
  needs_check: 'Needs checking',
  deleted: 'Recording deleted',
}

const FAIL_TEXT: Record<string, string> = {
  offline: 'Your phone did not respond. Check that it is on and has internet.',
  busy: 'Your phone is already on a call.',
  no_permission: 'The phone app is not allowed to make calls. Open Bhuwanta Caller and finish the setup.',
  could_not_dial: 'The phone could not dial this number.',
  signal: 'The signal to your phone could not be sent.',
}
export const callFailText = (reason?: string | null) => FAIL_TEXT[String(reason || '')] || 'The call could not be made.'

/** "2 min 10 s" */
export function formatCallLength(seconds: number): string {
  const s = Math.max(0, Math.round(seconds || 0))
  if (s < 60) return `${s} s`
  const m = Math.floor(s / 60)
  if (m < 60) return s % 60 ? `${m} min ${s % 60} s` : `${m} min`
  return `${Math.floor(m / 60)} h ${m % 60} min`
}

/** "5 min ago" */
export function formatAgo(iso: string, now = Date.now()): string {
  const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000))
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  if (m < 1440) return `${Math.floor(m / 60)} h ago`
  return `${Math.floor(m / 1440)} d ago`
}

/** "+919876543210" → "98765 43210"; other countries keep their code; '' → "Private number". */
export function formatCallNumber(phoneKey?: string | null): string {
  if (!phoneKey) return 'Private number'
  const indian = /^\+91(\d{5})(\d{5})$/.exec(phoneKey)
  return indian ? `${indian[1]} ${indian[2]}` : phoneKey
}

const EXT_BY_MIME: Record<string, string> = {
  'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/mpeg': 'mp3', 'audio/amr': 'amr',
  'audio/3gpp': '3gp', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/opus': 'opus',
}
export const recordingExtension = (mime: string): string | null => EXT_BY_MIME[mime] ?? null

/** "Ravi Kumar - 9876543210 - 11-05 AM - Outgoing.m4a". The day is the folder, so it is not repeated. */
export function recordingFileName(c: { leadName?: string | null; phoneKey: string; at: string; direction: CallDirection; ext: string }): string {
  // Letters of any script stay; anything that breaks a file name or hides text direction goes.
  const name = String(c.leadName || '').normalize('NFC').replace(/[^\p{L}\p{M}\p{N} .'()&-]/gu, ' ').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '').slice(0, 60).trim()
  const number = c.phoneKey ? c.phoneKey.replace(/^\+91(?=\d{10}$)/, '').replace(/\D/g, '') : 'Private number'
  const time = new Date(c.at).toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true }).replace(':', '-').replace(/\s/g, ' ')
  return `${name || 'Not a lead'} - ${number} - ${time} - ${c.direction === 'incoming' ? 'Incoming' : 'Outgoing'}.${c.ext}`
}

// --- The phone -------------------------------------------------------------------------------

export interface PhoneHealth {
  call?: boolean; callLog?: boolean; phoneState?: boolean; files?: boolean
  overlay?: boolean; battery?: boolean; notifications?: boolean
  /** Answered calls in a row with no recording found */
  missingStreak?: number
  /** Recordings on the phone still waiting to upload */
  waiting?: number
}

/** The app checks in every 15 minutes; two missed check-ins means something is wrong. */
export const PHONE_SEEN_MINUTES = 40
export const isPhoneConnected = (lastSeen: string, now = Date.now()) => now - new Date(lastSeen).getTime() < PHONE_SEEN_MINUTES * 60_000

/** What is stopping this phone, in plain words. Empty = ready. */
export function phoneProblems(health: PhoneHealth | null | undefined, hasPushToken: boolean): string[] {
  const h = health || {}
  const out: string[] = []
  if (!hasPushToken) out.push('Setup not finished on the phone')
  if (h.call === false || h.phoneState === false) out.push('Phone permission is off')
  if (h.callLog === false) out.push('Call log permission is off')
  if (h.files === false) out.push('All files access is off, so recordings cannot be found')
  if (h.overlay === false) out.push('"Display over other apps" is off')
  if (h.battery === false) out.push('Battery saver may stop the app')
  if (h.notifications === false) out.push('Notifications are off')
  if ((h.missingStreak || 0) >= 3) out.push('Calls are not being recorded. Check auto-record in the phone app')
  return out
}

const HEALTH_FLAGS = ['call', 'callLog', 'phoneState', 'files', 'overlay', 'battery', 'notifications'] as const
/** Keeps only the known health fields from what a phone sent. */
export function cleanHealth(raw: unknown): PhoneHealth {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const out: PhoneHealth = {}
  for (const k of HEALTH_FLAGS) if (typeof r[k] === 'boolean') out[k] = r[k] as boolean
  for (const k of ['missingStreak', 'waiting'] as const) if (Number.isFinite(r[k])) out[k] = Math.min(9999, Math.max(0, Math.floor(Number(r[k]))))
  return out
}
