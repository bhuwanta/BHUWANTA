import { NextResponse } from 'next/server'
import { checkCronAuth } from '@/lib/cron-auth'
import { createServiceClient } from '@/lib/supabase/server'
import { deleteDriveFile } from '@/lib/google-drive'
import { sendSystemMonitoringAlert, type SystemAlertItem } from '@/lib/monitoring/alerts'
import { RECORDING_KEEP_DAYS } from '@/lib/calls/shared'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()

/**
 * Daily, from cron-job.org. Deletes recordings older than 90 days (the call and its notes stay)
 * and tells the Super Admin about answered calls whose recording never arrived.
 */
export async function GET(request: Request) {
  const auth = checkCronAuth(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
  const db = createServiceClient()
  const stopAt = Date.now() + 45_000
  let deleted = 0
  let failed = 0

  const { data: old, error } = await db.from('lead_calls').select('id, drive_file_id')
    .in('recording_status', ['saved', 'uploading', 'pending', 'missing', 'needs_check']).not('drive_file_id', 'is', null)
    .lt('started_at', ago(RECORDING_KEEP_DAYS)).order('started_at').limit(500)
  if (error) return NextResponse.json({ error: 'Could not read calls.' }, { status: 500 })
  for (const call of old || []) {
    if (Date.now() > stopAt) break // the rest go tomorrow
    try {
      await deleteDriveFile(call.drive_file_id)
      await db.from('lead_calls').update({ recording_status: 'deleted', recording_deleted_at: new Date().toISOString() }).eq('id', call.id)
      deleted++
    } catch (e) {
      failed++
      console.error('Could not delete an old recording:', e instanceof Error ? e.message : e)
      if (failed >= 5) break
    }
  }

  await db.from('lead_calls').update({ status: 'failed', fail_reason: 'offline' }).eq('status', 'requested').lt('expires_at', new Date().toISOString())
  // Taken by a phone that never reported back: the call did not happen.
  await db.from('lead_calls').update({ status: 'failed', fail_reason: 'could_not_dial' }).eq('status', 'dialing').lt('requested_at', ago(2))
  await db.from('call_pairing_codes').delete().lt('expires_at', ago(1))

  // Older than an hour, so calls still uploading right now are not reported.
  const count = async (statuses: string[], from: string) => (await db.from('lead_calls').select('id', { count: 'exact', head: true })
    .in('recording_status', statuses).gte('started_at', from).lt('started_at', new Date(Date.now() - 3_600_000).toISOString())).count || 0
  const notRecorded = await count(['missing', 'needs_check'], ago(1))
  const waiting = await count(['pending', 'uploading'], ago(RECORDING_KEEP_DAYS))
  const items: SystemAlertItem[] = []
  if (notRecorded) items.push({ service: 'Call recording', status: 'WARNING', message: `${notRecorded} answered call(s) in the last day have no recording.`, actionRequired: 'Check that auto-record is on in the phone app of each company phone.' })
  if (waiting) items.push({ service: 'Call recording', status: 'WARNING', message: `${waiting} recording(s) have not reached Google Drive yet.`, actionRequired: 'Check that the phones have internet and that Google Drive is connected in Modules.' })
  if (failed) items.push({ service: 'Call recording', status: 'WARNING', message: `${failed} recording(s) older than ${RECORDING_KEEP_DAYS} days could not be deleted.`, actionRequired: 'Check that Google Drive is connected in Modules.' })
  if (items.length) await sendSystemMonitoringAlert({ title: 'Call recordings need attention', items, cooldownKey: 'call-recordings-daily', cooldownSeconds: 20 * 3600, triggeredBy: 'Daily call recording check' })
  return NextResponse.json({ deleted, failed, notRecorded, waiting })
}
