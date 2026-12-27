import { createServiceClient } from '@/lib/supabase/server'
import { openSecret, sealSecret, secretBoxConfigured } from '@/lib/email/secret-box'

/**
 * Google Drive storage for call recordings. Server only.
 * Scope drive.file: the CRM can touch only the files it made itself, never the rest of the Drive.
 */

const API = 'https://www.googleapis.com/drive/v3'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3'
const FOLDER = 'application/vnd.google-apps.folder'
const ROOT_NAME = 'Bhuwanta Call Recordings'
const SCOPES = 'openid email https://www.googleapis.com/auth/drive.file'

export type DriveProblem = 'not_connected' | 'login_expired' | 'full' | 'not_found' | 'failed'
export class DriveError extends Error {
  constructor(public kind: DriveProblem, message: string) { super(message) }
}

const credentials = () => {
  const id = (process.env.GOOGLE_DRIVE_CLIENT_ID || '').trim()
  const secret = (process.env.GOOGLE_DRIVE_CLIENT_SECRET || '').trim()
  return id && secret ? { id, secret } : null
}
export const driveConfigured = () => credentials() !== null && secretBoxConfigured()

// --- Connecting ------------------------------------------------------------------------------

export function driveLoginUrl(redirectUri: string, state: string): string {
  const c = credentials()
  if (!c) throw new DriveError('not_connected', 'Google Drive keys are not set.')
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: c.id, redirect_uri: redirectUri, response_type: 'code', scope: SCOPES,
    // Both are needed for Google to hand back a refresh token every time.
    access_type: 'offline', prompt: 'consent', state,
  })}`
}

async function tokenRequest(body: Record<string, string>) {
  const c = credentials()
  if (!c) throw new DriveError('not_connected', 'Google Drive keys are not set.')
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: c.id, client_secret: c.secret, ...body }), signal: AbortSignal.timeout(10_000),
  })
  return { ok: res.ok, status: res.status, json: await res.json().catch(() => ({})) }
}

export async function connectDrive(code: string, redirectUri: string, userId: string): Promise<{ email: string }> {
  const { ok, json } = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri })
  if (!ok || !json.refresh_token || !json.access_token) throw new DriveError('failed', 'Google did not accept the login. Please try again.')
  if (!String(json.scope || '').includes('drive.file')) throw new DriveError('failed', 'Please tick the Google Drive permission when Google asks.')
  // The id token came straight from Google over TLS, so its payload can be read as is.
  let email = ''
  try { email = JSON.parse(Buffer.from(String(json.id_token).split('.')[1], 'base64url').toString('utf8')).email || '' } catch { /* shown as blank */ }

  const db = createServiceClient()
  const q = `mimeType='${FOLDER}' and trashed=false and appProperties has { key='bhuwanta' and value='call-recordings' }`
  const found = await fetch(`${API}/files?${new URLSearchParams({ q, fields: 'files(id)', pageSize: '1' })}`, { headers: { Authorization: `Bearer ${json.access_token}` }, signal: AbortSignal.timeout(10_000) })
  if (!found.ok) throw new DriveError('failed', 'The Google Drive API is not switched on for this Google Cloud project.')
  const root: string | null = (await found.json()).files?.[0]?.id ?? null
  // Another account, or a removed folder: the day folders remembered from before are not there.
  if (!root) await db.from('call_recording_folders').delete().gte('day', '2000-01-01')
  const { error } = await db.from('google_drive_connection').upsert({
    id: true, email, refresh_token_enc: sealSecret(json.refresh_token), root_folder_id: root, last_error: null, connected_by: userId, connected_at: new Date().toISOString(),
  })
  if (error) throw new DriveError('failed', 'Could not save the Google Drive connection.')
  cached = null
  return { email }
}

/** Forgets the account here. Recordings already in Drive stay there. */
export async function disconnectDrive(): Promise<void> {
  const db = createServiceClient()
  const { error } = await db.from('google_drive_connection').delete().eq('id', true)
  if (error) throw new DriveError('failed', 'Could not disconnect Google Drive.')
  cached = null
}

// --- Requests --------------------------------------------------------------------------------

let cached: { token: string; until: number; sealed: string } | null = null

async function connection() {
  const { data } = await createServiceClient().from('google_drive_connection').select('refresh_token_enc, root_folder_id').eq('id', true).maybeSingle()
  if (!data) throw new DriveError('not_connected', 'Google Drive is not connected.')
  return data as { refresh_token_enc: string; root_folder_id: string | null }
}

async function accessToken(): Promise<string> {
  const { refresh_token_enc: sealed } = await connection()
  if (cached && cached.sealed === sealed && cached.until > Date.now()) return cached.token
  const { ok, status, json } = await tokenRequest({ grant_type: 'refresh_token', refresh_token: openSecret(sealed) })
  if (!ok || !json.access_token) {
    if (json.error === 'invalid_grant') {
      await createServiceClient().from('google_drive_connection').update({ last_error: 'Google signed this account out. Connect it again.' }).eq('id', true)
      throw new DriveError('login_expired', 'Google signed this account out. Connect it again.')
    }
    throw new DriveError('failed', `Google login failed (${status}).`)
  }
  cached = { token: json.access_token, until: Date.now() + (Number(json.expires_in || 3600) - 300) * 1000, sealed }
  return json.access_token
}

async function drive(url: string, init: RequestInit = {}): Promise<Response> {
  const token = await accessToken()
  const res = await fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` } })
  if (res.ok || res.status === 409) return res
  const text = await res.text().catch(() => '')
  if (res.status === 404) throw new DriveError('not_found', 'Not found in Google Drive.')
  if (/storageQuotaExceeded|teamDriveFileLimitExceeded/.test(text)) throw new DriveError('full', 'Google Drive is full.')
  console.error('Google Drive request failed:', res.status, text.slice(0, 300))
  throw new DriveError('failed', `Google Drive returned ${res.status}.`)
}

const json = (body: unknown, method = 'POST'): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) })

export async function newDriveId(): Promise<string> {
  const res = await drive(`${API}/files/generateIds?count=1&space=drive&type=files`, { signal: AbortSignal.timeout(10_000) })
  return (await res.json()).ids[0]
}

export async function driveFile(id: string): Promise<{ id: string; size: number; trashed: boolean } | null> {
  try {
    const f = await (await drive(`${API}/files/${encodeURIComponent(id)}?fields=id,size,trashed`, { signal: AbortSignal.timeout(10_000) })).json()
    return { id: f.id, size: Number(f.size || 0), trashed: !!f.trashed }
  } catch (e) {
    if (e instanceof DriveError && e.kind === 'not_found') return null
    throw e
  }
}

// --- Folders ---------------------------------------------------------------------------------

/** 409 = it is already there (an earlier try got through), which is what we want. */
const makeFolder = (id: string, name: string, extra: object) => drive(`${API}/files?fields=id`, json({ id, name, mimeType: FOLDER, ...extra }))

async function rootFolder(): Promise<string> {
  const saved = (await connection()).root_folder_id
  if (saved) return saved
  const db = createServiceClient()
  const id = await newDriveId()
  // Only the first of two simultaneous uploads gets to set it; both then use the same id.
  await db.from('google_drive_connection').update({ root_folder_id: id }).eq('id', true).is('root_folder_id', null)
  const winner = (await connection()).root_folder_id!
  await makeFolder(winner, ROOT_NAME, { appProperties: { bhuwanta: 'call-recordings' } })
  return winner
}

async function dayFolder(day: string): Promise<string> {
  const db = createServiceClient()
  const read = async () => (await db.from('call_recording_folders').select('folder_id, ready').eq('day', day).maybeSingle()).data
  let row = await read()
  if (row?.ready) {
    const f = await driveFile(row.folder_id)
    if (f && !f.trashed) return row.folder_id
    // Someone deleted the folder in Drive. Start again rather than upload into the bin.
    await db.from('call_recording_folders').delete().eq('day', day)
    const saved = (await connection()).root_folder_id
    const root = saved ? await driveFile(saved) : null
    if (saved && (!root || root.trashed)) await db.from('google_drive_connection').update({ root_folder_id: null }).eq('id', true)
    row = null
  }
  const root = await rootFolder()
  if (!row) {
    await db.from('call_recording_folders').upsert({ day, folder_id: await newDriveId() }, { onConflict: 'day', ignoreDuplicates: true })
    row = await read()
  }
  if (!row) throw new DriveError('failed', 'Could not prepare the day folder.')
  try { await makeFolder(row.folder_id, day, { parents: [root] }) } catch (e) {
    if (!(e instanceof DriveError && e.kind === 'not_found')) throw e
    // The main folder's id was saved but the folder was never made, or it was deleted for good.
    const made = await makeFolder(root, ROOT_NAME, { appProperties: { bhuwanta: 'call-recordings' } })
    if (made.status === 409) {
      await db.from('google_drive_connection').update({ root_folder_id: null }).eq('id', true)
      throw new DriveError('failed', 'The recordings folder is missing. It will be made again on the next try.')
    }
    await makeFolder(row.folder_id, day, { parents: [root] })
  }
  await db.from('call_recording_folders').update({ ready: true }).eq('day', day)
  return row.folder_id
}

// --- Files -----------------------------------------------------------------------------------

/**
 * A one-time link the phone can upload this one file to. It carries no Google login, and the
 * file id is fixed beforehand, so repeating an upload can never make a second copy.
 */
export async function createUploadLink(f: { fileId: string; day: string; name: string; mime: string; size: number; callId: string }): Promise<string> {
  const parent = await dayFolder(f.day)
  const res = await drive(`${UPLOAD}/files?uploadType=resumable&fields=id,size`, {
    ...json({ id: f.fileId, name: f.name, mimeType: f.mime, parents: [parent], appProperties: { callId: f.callId } }),
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': f.mime, 'X-Upload-Content-Length': String(f.size) },
  })
  const link = res.headers.get('location')
  if (!link) throw new DriveError('failed', 'Google Drive did not give an upload link.')
  return link
}

export const downloadDriveFile = (id: string, range: string | null) =>
  drive(`${API}/files/${encodeURIComponent(id)}?alt=media`, { headers: range ? { Range: range } : {} })

/** Already gone counts as deleted. */
export async function deleteDriveFile(id: string): Promise<void> {
  try { await drive(`${API}/files/${encodeURIComponent(id)}`, { method: 'DELETE', signal: AbortSignal.timeout(10_000) }) }
  catch (e) { if (!(e instanceof DriveError && e.kind === 'not_found')) throw e }
}
