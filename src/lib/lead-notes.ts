import { getIstCurrentDateString } from './timezone'

/** Everything written down about a lead, shown together in the Notes popup. Shared by client and server. */
export const LEAD_NOTE_MAX = 2000

export interface LeadNote {
  id: string
  /** note = written in the Notes popup; the others were written with a call or a follow up, and are changed there */
  kind: 'note' | 'call' | 'follow_up'
  text: string
  by: string
  at: string
  editedAt: string | null
  /** When the follow up is due */
  dueAt: string | null
  /** The signed-in person wrote it, so they may correct it */
  mine: boolean
}

export interface LeadNoteSummary { count: number; latest: { text: string; by: string; at: string } }

export function cleanNote(text: unknown): { ok: true; note: string } | { ok: false; error: string } {
  const note = typeof text === 'string' ? text.replace(/\r\n?/g, '\n').trim() : ''
  if (!note) return { ok: false, error: 'Please write something first.' }
  if (note.length > LEAD_NOTE_MAX) return { ok: false, error: `A note can have at most ${LEAD_NOTE_MAX.toLocaleString('en-IN')} characters.` }
  return { ok: true, note }
}

const IST = 'Asia/Kolkata'
export const noteTime = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { timeZone: IST, hour: 'numeric', minute: '2-digit', hour12: true })
export const noteDateTime = (iso: string) => `${new Date(iso).toLocaleDateString('en-IN', { timeZone: IST, day: 'numeric', month: 'short', year: 'numeric' })}, ${noteTime(iso)}`

/** "Today", "Yesterday" or "27 December 2026" (India time) */
export function noteDay(iso: string, now = new Date()): string {
  const day = getIstCurrentDateString(new Date(iso))
  if (day === getIstCurrentDateString(now)) return 'Today'
  if (day === getIstCurrentDateString(new Date(now.getTime() - 86_400_000))) return 'Yesterday'
  return new Date(iso).toLocaleDateString('en-IN', { timeZone: IST, day: 'numeric', month: 'long', year: 'numeric' })
}
