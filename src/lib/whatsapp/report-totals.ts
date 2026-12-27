export interface TotalsPoint { start: number; sent?: number; delivered?: number }

/**
 * Server-only: WhatsApp's own sent / delivered counts for our number, per half hour. Counts only, no names.
 * Returns null when WhatsApp cannot be reached, so the page can say so.
 */
export async function getWhatsAppHalfHourTotals(from: number, to: number): Promise<TotalsPoint[] | null> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN
  const account = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID
  if (!token || !account) return null
  // Whole hours, so repeat visits reuse the same answer
  const hour = (ms: number) => Math.floor(ms / 3600000) * 3600
  const fields = `analytics.start(${hour(from)}).end(${hour(to) + 3600}).granularity(HALF_HOUR).phone_numbers([])`
  try {
    const res = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(account)}?fields=${encodeURIComponent(fields)}`, {
      headers: { Authorization: `Bearer ${token}` },
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(6000),
    })
    const data = await res.json() as { analytics?: { data_points?: TotalsPoint[] }; error?: { message?: string } }
    if (!res.ok) throw new Error(data?.error?.message || `WhatsApp error ${res.status}`)
    return data?.analytics?.data_points ?? []
  } catch (error) {
    console.error('Could not load WhatsApp totals:', error)
    return null
  }
}
