import { requireAccess } from '@/lib/auth/permissions'
import { createServiceClient } from '@/lib/supabase/server'
import { getWhatsAppHalfHourTotals } from '@/lib/whatsapp/report-totals'
import { earlierTotals, missedReports, REPORT_LOG_DAYS, slotTime, type ReportLogRow } from '@/lib/whatsapp/report-audit'
import ReportAuditClient from './ReportAuditClient'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Audit Log of Reports | Bhuwanta CRM', robots: { index: false, follow: false } }

const COLUMNS = 'id, created_at, report_date, slot_code, report_period, slot_leads, today_leads, all_time_leads, is_test, recipient_name, phone_number, status, sent_at, delivered_at, read_at, failed_at, error'
const CHUNK = 1000

/** Every row of the last 45 days (the database returns at most 1,000 at a time). */
async function loadRows(since: string): Promise<{ rows: ReportLogRow[]; failed: boolean }> {
  const db = createServiceClient()
  const rows: ReportLogRow[] = []
  for (;;) {
    const { data, error } = await db.from('whatsapp_report_log').select(COLUMNS)
      .gte('created_at', since).order('created_at', { ascending: false }).order('id').range(rows.length, rows.length + CHUNK - 1)
    if (error) {
      console.error('Error loading the report audit log:', error)
      return { rows, failed: true }
    }
    rows.push(...((data ?? []) as ReportLogRow[]))
    if ((data?.length ?? 0) < CHUNK) return { rows, failed: false }
  }
}

export default async function ReportAuditPage() {
  await requireAccess('modules')
  // whatsapp_report_log has RLS with no policies: only the service role reads it,
  // and only after the CRM permission check above.
  const now = new Date().getTime()
  const since = now - REPORT_LOG_DAYS * 86400000
  const [{ rows, failed }, totals] = await Promise.all([loadRows(new Date(since).toISOString()), getWhatsAppHalfHourTotals(since, now)])

  // WhatsApp's totals fill in the days before the first report we logged.
  const real = rows.filter((r) => !r.is_test)
  const firstLogged = real.length ? Math.min(...real.map((r) => slotTime(r.report_date, r.slot_code))) : now
  return (
    <ReportAuditClient
      rows={rows}
      loadFailed={failed}
      missed={failed ? [] : missedReports(rows, now)}
      earlier={totals && !failed ? earlierTotals(totals, firstLogged) : null}
      now={now}
    />
  )
}
