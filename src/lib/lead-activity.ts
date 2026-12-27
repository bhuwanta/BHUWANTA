import { getIstCurrentDateString } from '@/lib/timezone'

const TZ = 'Asia/Kolkata'
const day = (d: Date) => getIstCurrentDateString(d)

/** "Active today" for a customer who came back on a later day than their lead was created, else null. */
export function activeLabel(lead: { created_at: string; last_active_at?: string | null }, now = new Date()): string | null {
  if (!lead.last_active_at) return null
  const at = new Date(lead.last_active_at)
  if (day(at) <= day(new Date(lead.created_at))) return null
  if (day(at) === day(now)) return 'Active today'
  if (day(at) === day(new Date(now.getTime() - 86_400_000))) return 'Active yesterday'
  return `Active ${at.toLocaleDateString('en-GB', { timeZone: TZ, day: 'numeric', month: 'short', ...(day(at).slice(0, 4) === day(now).slice(0, 4) ? {} : { year: 'numeric' }) })}`
}
