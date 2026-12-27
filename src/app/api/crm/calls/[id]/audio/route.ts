import { NextResponse } from 'next/server'
import { getCrmStaff, getEffectivePermissions } from '@/lib/auth/permissions'
import { canSeeCall } from '@/lib/auth/lead-access'
import { createServiceClient } from '@/lib/supabase/server'
import { DriveError, downloadDriveFile } from '@/lib/google-drive'
import { callHasLead, staffName } from '@/lib/calls/server'
import { isUuid } from '@/lib/calls/phone'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const refuse = (error: string, status: number) => NextResponse.json({ error }, { status })

/**
 * Plays a recording. Call Recordings → View: recordings of leads (only their own leads, for a role limited
 * to those). Edit: all of them, and download.
 * The audio passes through here, so no Google Drive link ever reaches the browser.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = (await getEffectivePermissions()).recordings
  const staff = access === 'view' || access === 'edit' ? await getCrmStaff() : null
  if (!staff) return refuse('Not authorized.', 403)
  const download = new URL(request.url).searchParams.get('download') === '1'
  if (download && access !== 'edit') return refuse('Not authorized.', 403)

  const { id } = await context.params
  if (!isUuid(id)) return refuse('Not found.', 404)
  const db = createServiceClient()
  const { data: call } = await db.from('lead_calls').select('id, lead_id, phone_key, recording_status, recording_name, recording_mime, drive_file_id').eq('id', id).maybeSingle()
  if (!call || call.recording_status !== 'saved' || !call.drive_file_id) return refuse('Not found.', 404)
  if (access !== 'edit' && !((await callHasLead(db, call)) && (await canSeeCall(staff, call)))) return refuse('Not authorized.', 403)

  const asked = request.headers.get('range')
  const range = asked && /^bytes=\d*-\d*$/.test(asked) && asked !== 'bytes=-' ? asked : null
  let file: Response
  try { file = await downloadDriveFile(call.drive_file_id, range) } catch (e) {
    const gone = e instanceof DriveError && e.kind === 'not_found'
    if (gone) await db.from('lead_calls').update({ recording_status: 'deleted', recording_deleted_at: new Date().toISOString() }).eq('id', id).eq('recording_status', 'saved')
    return refuse(gone ? 'This recording was deleted from Google Drive.' : 'Google Drive could not be reached. Please try again.', gone ? 404 : 502)
  }

  // A player asks for a file in many pieces: log the start, once a minute at most.
  if (!range || range.startsWith('bytes=0-')) {
    const action = download ? 'download' : 'play'
    const { data: recent } = await db.from('call_recording_access_log').select('id').eq('call_id', id).eq('user_id', staff.id).eq('action', action)
      .gte('created_at', new Date(Date.now() - 60_000).toISOString()).limit(1)
    if (!recent?.length) await db.from('call_recording_access_log').insert({ call_id: id, user_id: staff.id, user_name: await staffName(db, staff.id), action })
  }

  const headers = new Headers({ 'Content-Type': call.recording_mime || 'audio/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store' })
  for (const h of ['content-length', 'content-range']) { const v = file.headers.get(h); if (v) headers.set(h, v) }
  if (download) headers.set('Content-Disposition', `attachment; filename="recording"; filename*=UTF-8''${encodeURIComponent(call.recording_name || 'recording')}`)
  return new Response(file.body, { status: file.status, headers })
}
