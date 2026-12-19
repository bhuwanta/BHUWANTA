'use server'

import { requireCrmAction } from '@/lib/auth/permissions'

export interface ResendQuota {
  dailyLimit: number; dailyUsed: number; dailyResetsAt: string
  monthlyLimit: number; monthlyUsed: number; monthlyResetsAt: string
}

/**
 * Emails left today / this billing month. Resend's public API has no usage endpoint, so we count
 * sent emails (GET /emails, newest first) since the period start and subtract from the plan limits.
 * Free plan defaults: 100/day, 3000/month; override with RESEND_DAILY_LIMIT / RESEND_MONTHLY_LIMIT.
 * Billing cycle resets on RESEND_CYCLE_DAY (default 25th, 17:29 UTC); the daily window is UTC midnight.
 */
export async function getResendQuota(): Promise<{ success: boolean; data?: ResendQuota; error?: string }> {
  try {
    // Shown on Modules and in the Bulk Sender composer
    try { await requireCrmAction('modules', 'view') } catch { await requireCrmAction('bulk_sender', 'view') }
    const key = process.env.RESEND_API_KEY
    if (!key) return { success: false, error: 'RESEND_API_KEY is not configured.' }

    const dailyLimit = Number(process.env.RESEND_DAILY_LIMIT) || 100
    const monthlyLimit = Number(process.env.RESEND_MONTHLY_LIMIT) || 3000
    const day = Math.min(28, Math.max(1, Number(process.env.RESEND_CYCLE_DAY) || 25))

    const now = new Date()
    const thisCycle = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), day, 17, 29, 7))
    const cycleStart = now >= thisCycle ? thisCycle : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, day, 17, 29, 7))
    const nextReset = new Date(Date.UTC(cycleStart.getUTCFullYear(), cycleStart.getUTCMonth() + 1, day, 17, 29, 7))
    const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
    const dayEnd = new Date(dayStart.getTime() + 86400000)

    let monthlyUsed = 0, dailyUsed = 0, after: string | undefined
    for (let page = 0; page < 40; page++) {
      const url = `https://api.resend.com/emails?limit=100${after ? `&after=${after}` : ''}`
      const res = await fetch(url, { headers: { Authorization: `Bearer ${key}` }, cache: 'no-store' })
      if (!res.ok) return { success: false, error: `Resend returned ${res.status}.` }
      const body = await res.json()
      const rows: { id: string; created_at: string }[] = body.data || []
      let reachedOld = false
      for (const r of rows) {
        const t = new Date(r.created_at.replace(' ', 'T').replace(/(\+00)$/, 'Z'))
        if (t < cycleStart) { reachedOld = true; break }
        monthlyUsed++
        if (t >= dayStart) dailyUsed++
      }
      if (reachedOld || !body.has_more || rows.length === 0) break
      after = rows[rows.length - 1].id
      await new Promise(r => setTimeout(r, 120)) // stay under Resend's 10 req/s
    }

    return { success: true, data: {
      dailyLimit, dailyUsed, dailyResetsAt: dayEnd.toISOString(),
      monthlyLimit, monthlyUsed, monthlyResetsAt: nextReset.toISOString(),
    } }
  } catch (e: any) {
    return { success: false, error: e?.message || 'Failed to load Resend usage' }
  }
}
