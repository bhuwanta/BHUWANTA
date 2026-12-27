'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, HardDrive, Loader2, PhoneCall, Smartphone, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { RECORDING_KEEP_DAYS, formatAgo } from '@/lib/calls/shared'
import { disconnectGoogleDrive, getCallRecordingSetup, removePhone, type CallRecordingSetup } from '../call-recording-actions'

/** Super Admin only: where recordings are kept, and which phones may make calls. */
export default function CallRecording() {
  const [setup, setSetup] = useState<CallRecordingSetup | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)

  const load = async () => {
    try {
      const r = await getCallRecordingSetup()
      if ('error' in r) setError(r.error); else { setError(''); setSetup(r) }
    } catch { setError('Could not load call recording.') }
  }
  useEffect(() => {
    load()
    // Back from the Google login
    const q = new URLSearchParams(window.location.search)
    const ok = q.get('drive_connected')
    const bad = q.get('drive_error')
    if (!ok && !bad) return
    if (ok) toast.success('Google Drive connected', { description: ok === 'yes' ? undefined : ok })
    if (bad) toast.error('Google Drive was not connected', { description: bad, duration: 10_000 })
    window.history.replaceState(null, '', window.location.pathname)
  }, [])

  const run = async (id: string, work: () => Promise<{ ok: boolean; error?: string }>, done: string) => {
    if (busy) return
    setBusy(id)
    const r = await work().catch(() => ({ ok: false, error: 'Something went wrong. Please try again.' }))
    if (r.ok) toast.success(done); else toast.error(r.error || 'Something went wrong.')
    await load()
    setBusy(null); setConfirm(null)
  }

  const btn = 'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold disabled:opacity-50'
  const ask = (id: string, question: string, action: string, go: () => void, start: React.ReactNode) => confirm === id ? (
    <span className="flex flex-wrap items-center gap-2 text-xs font-semibold text-red-700">
      {question}
      <button type="button" onClick={() => setConfirm(null)} disabled={!!busy} className={`${btn} border-[#e8ecf2] bg-white text-[#5a6a82]`}>Cancel</button>
      <button type="button" onClick={go} disabled={!!busy} className={`${btn} border-red-600 bg-red-600 text-white`}>{busy === id && <Loader2 className="h-3 w-3 animate-spin" />} {action}</button>
    </span>
  ) : <button type="button" onClick={() => setConfirm(id)} className={`${btn} border-red-200 bg-white text-red-600 hover:bg-red-50`}>{start}</button>

  return (
    <div className="overflow-hidden rounded-2xl border border-[#e8ecf2] bg-white shadow-sm">
      <div className="border-b border-[#e8ecf2] bg-[#f8fafc] p-4 sm:p-6">
        <h2 className="flex items-center gap-2 text-lg font-bold text-[#0f1d33] sm:text-xl"><PhoneCall className="h-5 w-5 text-[#c4a55a]" /> Call recording</h2>
        <p className="mt-1 text-xs text-[#5a6a82] sm:text-sm">Recordings from company phones are kept in your Google Drive for {RECORDING_KEEP_DAYS} days. Who may listen is set in Access Control → Call Recordings.</p>
      </div>
      <div className="space-y-6 p-4 sm:p-6">
        {error && <p className="text-sm font-semibold text-red-600" role="alert">{error}</p>}
        {!setup ? !error && <p className="flex items-center gap-2 text-sm text-[#5a6a82]"><Loader2 className="h-4 w-4 animate-spin" /> Loading...</p> : (
          <>
            {(!setup.driveKeys || !setup.firebaseKeys) && (
              <div className="flex gap-2 rounded-xl border border-orange-200 bg-orange-50 p-3 text-sm text-orange-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">Keys still to add in Vercel</p>
                  <ul className="mt-1 list-disc pl-4 text-xs">
                    {!setup.driveKeys && <li>Google Drive: GOOGLE_DRIVE_CLIENT_ID and GOOGLE_DRIVE_CLIENT_SECRET</li>}
                    {!setup.firebaseKeys && <li>Phone signal: FIREBASE_SERVICE_ACCOUNT, FIREBASE_ANDROID_APP_ID and FIREBASE_ANDROID_API_KEY</li>}
                  </ul>
                </div>
              </div>
            )}

            <section>
              <h3 className="mb-2 flex items-center gap-2 text-sm font-bold text-[#0f1d33]"><HardDrive className="h-4 w-4" /> Google Drive</h3>
              <div className="flex flex-col gap-3 rounded-xl border border-[#e8ecf2] p-3 sm:flex-row sm:items-center sm:justify-between">
                {setup.drive ? (
                  <div className="min-w-0 text-sm">
                    <p className="flex items-center gap-1.5 font-semibold text-[#0f1d33]">
                      {setup.drive.error ? <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" /> : <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />}
                      <span className="truncate">{setup.drive.email || 'Connected'}</span>
                    </p>
                    <p className={`text-xs ${setup.drive.error ? 'font-semibold text-red-600' : 'text-[#5a6a82]'}`}>{setup.drive.error || 'Folder: Bhuwanta Call Recordings'}</p>
                  </div>
                ) : <p className="text-sm text-[#5a6a82]">Not connected. Recordings wait on the phones until it is.</p>}
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {(!setup.drive || setup.drive.error) && (
                    setup.driveKeys
                      // eslint-disable-next-line @next/next/no-html-link-for-pages -- an API route that redirects to Google
                      ? <a href="/api/auth/google-drive/connect" className={`${btn} border-[#0f1d33] bg-[#0f1d33] text-white hover:bg-[#1e3a5f]`}>{setup.drive ? 'Connect again' : 'Connect Google Drive'}</a>
                      : <button type="button" disabled className={`${btn} border-[#0f1d33] bg-[#0f1d33] text-white`}>Connect Google Drive</button>
                  )}
                  {setup.drive && ask('drive', 'Stop saving recordings?', 'Disconnect', () => run('drive', disconnectGoogleDrive, 'Google Drive disconnected'), 'Disconnect')}
                </div>
              </div>
            </section>

            <section>
              <h3 className="mb-2 flex items-center gap-2 text-sm font-bold text-[#0f1d33]"><Smartphone className="h-4 w-4" /> Company phones ({setup.phones.length})</h3>
              {setup.phones.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[#d0d7e2] p-3 text-sm text-[#5a6a82]">No phones yet. Each telecaller pairs their own phone: Leads page → Pair phone.</p>
              ) : (
                <ul className="divide-y divide-[#e8ecf2] rounded-xl border border-[#e8ecf2]">
                  {setup.phones.map((p) => (
                    <li key={p.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0 text-sm">
                        <p className="flex items-center gap-2 font-semibold text-[#0f1d33]">
                          <span className={`h-2 w-2 shrink-0 rounded-full ${!p.connected ? 'bg-red-500' : p.problems.length ? 'bg-orange-500' : 'bg-emerald-500'}`} /> <span className="truncate">{p.person}</span>
                        </p>
                        <p className="text-xs text-[#5a6a82]">{p.model}{p.android && ` · Android ${p.android}`} · {p.connected ? 'Connected' : 'Offline'}, last seen {formatAgo(p.lastSeen)}{p.waiting > 0 && ` · ${p.waiting} waiting to upload`}</p>
                        {p.problems.length > 0 && <p className="mt-0.5 text-xs font-semibold text-orange-700">{p.problems.join(' · ')}</p>}
                      </div>
                      <div className="shrink-0">{ask(p.id, 'Remove this phone?', 'Remove', () => run(p.id, () => removePhone(p.id), 'Phone removed'), <><Trash2 className="h-3.5 w-3.5" /> Remove</>)}</div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  )
}
