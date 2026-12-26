import { parseShabadPlot } from '@/lib/shabad-plot'

export type ShabadVisit = {
  date: string
  period: 'morning' | 'afternoon'
  size?: '150' | '167' | '200'
  plot?: string
}

// India uses UTC+05:30 year-round. Use the same calendar on the server and on
// visitors' devices, even when the browser's local day differs from Shabad's.
export function shabadVisitBounds(now = new Date()) {
  const indiaTime = now.getTime() + 330 * 60_000
  const day = (daysAhead: number) => new Date(indiaTime + daysAhead * 86_400_000).toISOString().slice(0, 10)
  return { min: day(1), max: day(30) }
}

export function isShabadVisit(value: unknown, now = new Date()): value is ShabadVisit {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const { date, period, size, plot } = value as Record<string, unknown>
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false
  const { min, max } = shabadVisitBounds(now)
  if (date < min || date > max) return false
  // Reject impossible dates that JS might roll into the following month.
  const parsed = new Date(date + 'T00:00:00Z')
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return false
  if (period !== 'morning' && period !== 'afternoon') return false
  if (size !== undefined && size !== '150' && size !== '167' && size !== '200') return false
  return plot === undefined || (typeof plot === 'string' && parseShabadPlot(plot) === plot)
}

export function shabadVisitMessage(visit: ShabadVisit): string {
  const date = new Date(visit.date + 'T00:00:00Z').toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  })
  return [
    `Site visit requested for ${date}, ${visit.period} (IST) at Collaborate County, Shabad.`,
    'Bhuwanta must confirm the visit time.',
    visit.size && `Preferred size is ${visit.size} sq yd.`,
    visit.plot && `Interested in Plot ${visit.plot}.`,
  ].filter(Boolean).join(' ')
}
