'use server'

import { createServiceClient } from '@/lib/supabase/server'
import { requireCrmAction } from '@/lib/auth/permissions'
import { disconnectDrive, driveConfigured } from '@/lib/google-drive'
import { pushConfigured } from '@/lib/fcm'
import { isUuid } from '@/lib/calls/phone'
import { isPhoneConnected, phoneProblems } from '@/lib/calls/shared'

const NO = 'Only the Super Admin can manage call recording.'

export interface PairedPhone { id: string; person: string; model: string; android: string; app: string; lastSeen: string; connected: boolean; waiting: number; problems: string[] }
export interface CallRecordingSetup {
  driveKeys: boolean; firebaseKeys: boolean
  drive: { email: string; connectedAt: string; error: string | null } | null
  phones: PairedPhone[]
}

export async function getCallRecordingSetup(): Promise<CallRecordingSetup | { error: string }> {
  try { await requireCrmAction('super_admin') } catch { return { error: NO } }
  const db = createServiceClient()
  const [{ data: drive }, { data: devices, error }] = await Promise.all([
    db.from('google_drive_connection').select('email, connected_at, last_error').eq('id', true).maybeSingle(),
    db.from('call_devices').select('id, model, android_version, app_version, last_seen_at, push_token, health, profiles(name, email)').is('revoked_at', null).order('created_at'),
  ])
  if (error) return { error: 'Could not load the phones.' }
  return {
    driveKeys: driveConfigured(), firebaseKeys: pushConfigured(),
    drive: drive ? { email: drive.email, connectedAt: drive.connected_at, error: drive.last_error } : null,
    phones: (devices || []).map((d: any) => ({
      id: d.id, person: d.profiles?.name || d.profiles?.email || 'Unknown user', model: d.model || 'Android phone', android: d.android_version, app: d.app_version,
      lastSeen: d.last_seen_at, connected: isPhoneConnected(d.last_seen_at), waiting: d.health?.waiting || 0, problems: phoneProblems(d.health, !!d.push_token),
    })),
  }
}

/** Stops the phone at once: its token no longer works, for dialling or uploading. */
export async function removePhone(id: string): Promise<{ ok: boolean; error?: string }> {
  try { await requireCrmAction('super_admin') } catch { return { ok: false, error: NO } }
  if (!isUuid(id)) return { ok: false, error: 'Phone not found.' }
  const { error } = await createServiceClient().from('call_devices').update({ revoked_at: new Date().toISOString(), push_token: null }).eq('id', id)
  return error ? { ok: false, error: 'Could not remove the phone.' } : { ok: true }
}

export async function disconnectGoogleDrive(): Promise<{ ok: boolean; error?: string }> {
  try { await requireCrmAction('super_admin') } catch { return { ok: false, error: NO } }
  try { await disconnectDrive(); return { ok: true } } catch { return { ok: false, error: 'Could not disconnect Google Drive.' } }
}
