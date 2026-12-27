import { ALL_WA_REPORT_SLOTS } from '@/lib/phone-input'

/** Rules for the report audit page. Pure: safe on client and server. */

export const REPORT_LOG_DAYS = 45
export type ReportStatus = 'pending' | 'sent' | 'delivered' | 'read' | 'failed'

export interface ReportLogRow {
  id: string
  created_at: string
  report_date: string
  slot_code: string
  report_period: string
  slot_leads: number
  today_leads: number | null
  all_time_leads: number | null
  is_test: boolean
  recipient_name: string | null
  phone_number: string
  status: ReportStatus
  sent_at: string | null
  delivered_at: string | null
  read_at: string | null
  failed_at: string | null
  error: string | null
}

const HOUR = 3600000
const IST = 5.5 * HOUR

export const istDate = (d: Date): string => new Date(d.getTime() + IST).toISOString().slice(0, 10)
export const slotLabel = (slot: string): string => { const h = Number(slot); return `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}` }
export const slotTime = (date: string, slot: string): number => Date.parse(`${date}T${slot.padStart(2, '0')}:00:00+05:30`)

/** Accepted by WhatsApp more than an hour ago and still not on the person's phone. */
export const isLate = (row: Pick<ReportLogRow, 'status' | 'sent_at'>, now: number): boolean =>
  row.status === 'sent' && !!row.sent_at && now - Date.parse(row.sent_at) > HOUR

/** Real reports only. Delivered includes read ones: a read report was delivered. */
export function reportTotals(rows: ReportLogRow[]) {
  const t = { sent: 0, delivered: 0, read: 0, failed: 0 }
  for (const r of rows) {
    if (r.is_test) continue
    if (r.status === 'failed') t.failed++
    if (r.sent_at || r.status === 'read' || r.status === 'delivered') t.sent++
    if (r.status === 'delivered' || r.status === 'read') t.delivered++
    if (r.status === 'read') t.read++
  }
  return t
}

/** Report times with no real report to anyone, from the first logged report up to 30 minutes ago. Newest first. */
export function missedReports(rows: ReportLogRow[], now: number): { date: string; slot: string }[] {
  const real = rows.filter((r) => !r.is_test)
  if (!real.length) return []
  const done = new Set(real.map((r) => `${r.report_date}|${r.slot_code}`))
  const first = Math.min(...real.map((r) => slotTime(r.report_date, r.slot_code)))
  const missed: { date: string; slot: string }[] = []
  for (let day = first; istDate(new Date(day)) <= istDate(new Date(now)); day += 24 * HOUR) {
    const date = istDate(new Date(day))
    for (const slot of ALL_WA_REPORT_SLOTS) {
      const at = slotTime(date, slot)
      if (at > first && at < now - HOUR / 2 && !done.has(`${date}|${slot}`)) missed.push({ date, slot })
    }
  }
  return missed.reverse()
}

export interface EarlierDay { date: string; slots: Record<string, { sent: number; delivered: number }> }

/** WhatsApp's half-hour totals from before the log existed, kept only for the report times. Newest first. */
export function earlierTotals(points: { start: number; sent?: number; delivered?: number }[], before: number): EarlierDay[] {
  const days = new Map<string, EarlierDay>()
  for (const p of points) {
    const at = p.start * 1000
    const date = istDate(new Date(at))
    const slot = ALL_WA_REPORT_SLOTS.find((s) => slotTime(date, s) === at)
    if (!slot || at >= before || !p.sent) continue
    const day = days.get(date) || { date, slots: {} }
    day.slots[slot] = { sent: p.sent, delivered: p.delivered || 0 }
    days.set(date, day)
  }
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date))
}
