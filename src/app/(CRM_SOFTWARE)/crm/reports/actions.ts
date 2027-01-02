'use server'

import { createServiceClient } from '@/lib/supabase/server'
import { requireCrmAction } from '@/lib/auth/permissions'

export type ReportRange = 'all' | 'today' | '7d' | '30d' | '90d'

export interface ReportStatus { key: string; name: string; color_bg: string; color_text: string; color_border?: string; sort_order: number }
export interface ReportSource { key: string; name: string }
export interface LeadsReport {
  /** Counts only the leads assigned to the person looking */
  ownLeadsOnly: boolean
  range: ReportRange
  startDate: string | null // IST YYYY-MM-DD
  endDate: string          // IST YYYY-MM-DD
  total: number
  byStatus: { key: string; count: number }[]
  bySource: { key: string; count: number }[]
  unmatchedSource: number
  byProject: { name: string; count: number }[]
  daily: { day: string; count: number }[]
  /** Pending follow ups on any status: current snapshot (not limited by range) */
  followUp: { total: number; overdue: number; due_today: number; upcoming: number }
  statuses: ReportStatus[]
  sources: ReportSource[]
  generatedAt: string
}

const RANGE_DAYS: Record<Exclude<ReportRange, 'all' | 'today'>, number> = { '7d': 6, '30d': 29, '90d': 89 }
const IST_OFFSET_MS = 5.5 * 3600 * 1000

/** Today's date in India (YYYY-MM-DD). */
function istToday(): string { return new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10) }
function istDaysAgo(n: number): string { return new Date(Date.now() + IST_OFFSET_MS - n * 86400000).toISOString().slice(0, 10) }
/** UTC instant of 00:00 IST on the given IST date. */
function istStartUtc(day: string): string { return new Date(new Date(`${day}T00:00:00Z`).getTime() - IST_OFFSET_MS).toISOString() }
/** UTC instant of 23:59:59.999 IST on the given IST date. */
function istEndUtc(day: string): string { return new Date(new Date(`${day}T00:00:00Z`).getTime() + 86400000 - IST_OFFSET_MS - 1).toISOString() }

/** Exact aggregates computed in Postgres (crm_leads_report) over ALL leads in range: no row cap.
 * Someone limited to their own leads gets the same report over the leads assigned to them. */
export async function getLeadsReport(range: ReportRange = 'all'): Promise<{ data: LeadsReport | null; error: string | null }> {
  let staff
  try {
    staff = await requireCrmAction('reports', 'view')
  } catch {
    return { data: null, error: 'Not authorized.' }
  }

  try {
    const db = createServiceClient()
    const today = istToday()
    const startDate = range === 'all' ? null : range === 'today' ? today : istDaysAgo(RANGE_DAYS[range])

    const [{ data: statuses }, { data: sources }] = await Promise.all([
      db.from('lead_statuses').select('key, name, color_bg, color_text, color_border, sort_order').order('sort_order', { ascending: true }),
      db.from('lead_sources').select('key, name').order('sort_order', { ascending: true }),
    ])
    const sourceList: ReportSource[] = (sources && sources.length > 0)
      ? sources
      : [{ key: 'meta', name: 'Meta' }, { key: 'website', name: 'Google Ads (Website form)' }, { key: 'whatsapp', name: 'WhatsApp' }]

    const { data, error } = await db.rpc('crm_leads_report', {
      p_start: startDate ? istStartUtc(startDate) : null,
      p_end: range === 'all' ? null : istEndUtc(today),
      p_source_keys: sourceList.map(s => s.key),
      ...(staff.ownLeadsOnly ? { p_user: staff.id } : {}),
    })
    if (error) return { data: null, error: error.message }

    const r: any = data || {}
    return {
      data: {
        ownLeadsOnly: staff.ownLeadsOnly, range, startDate, endDate: today,
        total: Number(r.total || 0),
        byStatus: r.by_status || [],
        bySource: r.by_source || [],
        unmatchedSource: Number(r.unmatched_source || 0),
        byProject: r.by_project || [],
        daily: r.daily || [],
        followUp: {
          total: Number(r.follow_up?.total || 0),
          overdue: Number(r.follow_up?.overdue || 0),
          due_today: Number(r.follow_up?.due_today || 0),
          upcoming: Number(r.follow_up?.upcoming || 0),
        },
        statuses: (statuses || []) as ReportStatus[],
        sources: sourceList,
        generatedAt: new Date().toISOString(),
      },
      error: null,
    }
  } catch (e: any) {
    return { data: null, error: e.message || 'Failed to build report' }
  }
}
