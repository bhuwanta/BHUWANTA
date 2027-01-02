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
  /** Kept on top of this lead. One per lead. */
  pinned: boolean
}

export type LeadNoteBrief = Pick<LeadNote, 'id' | 'kind' | 'text' | 'by' | 'at'>
/** What the leads list shows of a lead's notes. The pinned note can also be the latest one. */
export interface LeadNoteSummary { count: number; latest: LeadNoteBrief; pinned: LeadNoteBrief | null }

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

/** The website saves which ad or link brought a visitor behind the customer's message (see api/contact). It is for the computer, not for reading. */
const TRACKING = /\n?Campaign metadata \(browser supplied\): (\{.*\})\s*$/

/** A lead's message without the tracking record, and the record itself so saving the lead can keep it. */
export function splitLeadMessage(message?: string | null): { text: string; tracking: string } {
  const all = message || ''
  const at = all.search(TRACKING)
  return at < 0 ? { text: all, tracking: '' } : { text: all.slice(0, at), tracking: all.slice(at) }
}

/** What the customer's enquiry said, for reading. Automatic text that only repeats the source is left out. */
export function enquiryText(message?: string | null): string {
  const { text, tracking } = splitLeadMessage(message)
  const lines = text.split('\n').filter((l) => !/^(Enquiry via WhatsApp Bot|Lead imported from Meta \(Form: .*\)|Latest WhatsApp message: "(action|area|project)_.*")\s*$/.test(l))
  try {
    const campaign = JSON.parse(TRACKING.exec(tracking)?.[1] || '{}').utm_campaign
    if (typeof campaign === 'string' && campaign) lines.push(`Ad campaign: ${campaign.replace(/_/g, ' ')}`)
  } catch { /* unreadable record: nothing to show */ }
  return lines.join('\n').trim()
}
