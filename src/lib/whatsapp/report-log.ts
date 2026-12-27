import { randomUUID } from 'node:crypto'
import { createServiceClient } from '@/lib/supabase/server'
import { REPORT_LOG_DAYS, type ReportLogRow } from './report-audit'

/** Server-only: the audit log of WhatsApp leads reports (table whatsapp_report_log). */

const TABLE = 'whatsapp_report_log'
/** Travels with each report message; WhatsApp returns it in every status update. */
const TAG = 'leads-report:'
const DB_TIMEOUT_MS = 5000

interface StatusError { title?: string; message?: string; error_data?: { details?: string } }
interface WebhookStatus { status?: string; timestamp?: string; biz_opaque_callback_data?: string; errors?: StatusError[] }
interface WebhookEntry { changes?: { value?: { statuses?: WebhookStatus[] } }[] }

export type NewReportLog = Pick<ReportLogRow, 'report_date' | 'slot_code' | 'report_period' | 'slot_leads' | 'today_leads' | 'all_time_leads' | 'is_test' | 'recipient_name' | 'phone_number'>

export const reportTag = (id: string | null): { biz_opaque_callback_data?: string } => (id ? { biz_opaque_callback_data: `${TAG}${id}` } : {})

/** Adds the row before the message goes out. Returns null when it could not: the report must still be sent. */
export async function startReportLog(row: NewReportLog): Promise<string | null> {
  try {
    const id = randomUUID()
    const { error } = await createServiceClient().from(TABLE).insert({ id, ...row }).abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS))
    if (error) throw error
    return id
  } catch (error) {
    console.error('Could not add to the report audit log:', error)
    return null
  }
}

/** Records what WhatsApp answered. Never throws. */
export async function finishReportLog(id: string | null, result: { ok: true; method: 'template' | 'text'; messageId?: string | null } | { ok: false; error: string }): Promise<void> {
  if (!id) return
  const now = new Date().toISOString()
  try {
    const { error } = await createServiceClient().from(TABLE)
      .update(result.ok
        ? { sent_at: now, method: result.method, wa_message_id: result.messageId || null }
        : { failed_at: now, error: result.error.slice(0, 500) })
      .eq('id', id).abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS))
    if (error) throw error
  } catch (error) {
    console.error('Could not update the report audit log:', error)
  }
}

/** Deletes audit rows past the retention period. Never throws. */
export async function pruneReportLog(now: Date = new Date()): Promise<void> {
  try {
    const cutoff = new Date(now.getTime() - REPORT_LOG_DAYS * 86400000).toISOString()
    const { error } = await createServiceClient().from(TABLE).delete().lt('created_at', cutoff).abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS))
    if (error) throw error
  } catch (error) {
    console.error('Could not clean up the report audit log:', error)
  }
}

/**
 * Applies WhatsApp's delivery updates to our reports. Updates for any other message are ignored without a
 * database call. Each time is written once, so repeats and late arrivals change nothing.
 * Throws when a report's update could not be saved, so that WhatsApp sends it again.
 */
export async function applyReportStatuses(entries: unknown): Promise<void> {
  if (!Array.isArray(entries)) return
  const statuses = (entries as WebhookEntry[]).flatMap((e) => (e?.changes || []).flatMap((c) => c?.value?.statuses || []))
  for (const s of statuses) {
    const tag = String(s?.biz_opaque_callback_data || '')
    const id = tag.startsWith(TAG) ? tag.slice(TAG.length) : ''
    if (!/^[0-9a-f-]{36}$/.test(id) || !['delivered', 'read', 'failed'].includes(String(s.status))) continue
    const column = `${s.status}_at`
    const seconds = Number(s.timestamp)
    const patch: Record<string, string> = { [column]: (seconds > 0 ? new Date(seconds * 1000) : new Date()).toISOString() }
    if (s.status === 'failed') {
      const e = s.errors?.[0]
      patch.error = String(e?.error_data?.details || e?.message || e?.title || 'WhatsApp could not deliver this message').slice(0, 500)
    }
    const { error } = await createServiceClient().from(TABLE).update(patch).eq('id', id).is(column, null)
    if (error) throw new Error('Could not save a report delivery update')
  }
}
