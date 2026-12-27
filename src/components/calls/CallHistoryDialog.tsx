'use client'

import { useCallback, useEffect, useState } from 'react'
import { Download, Headphones, Loader2, NotebookPen, PhoneIncoming, PhoneOutgoing, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { RECORDING_LABEL, callResultLabel, formatCallLength, type CallView } from '@/lib/calls/shared'
import { formatFollowUpShort } from '@/lib/lead-follow-up'
import type { FollowUpState } from '@/app/(CRM_SOFTWARE)/crm/leads/follow-up-actions'
import { deleteRecording } from '@/app/(CRM_SOFTWARE)/crm/recordings/actions'
import CallModal from './CallModal'
import CallNoteForm from './CallNoteForm'

/** Plays one recording. The audio comes through the CRM, never from a Google link. */
export function RecordingPlayer({ callId, canDownload, autoPlay }: { callId: string; canDownload: boolean; autoPlay?: boolean }) {
  const [failed, setFailed] = useState(false)
  if (failed) return <p className="text-xs font-medium text-red-600">This recording can&apos;t be played here.{canDownload ? ' Download it to listen.' : ' Ask your Super Admin.'}</p>
  return (
    <audio controls autoPlay={autoPlay} preload="none" controlsList={canDownload ? undefined : 'nodownload'} src={`/api/crm/calls/${callId}/audio`} className="h-10 w-full"
      onError={() => setFailed(true)}
      onPlay={(e) => document.querySelectorAll('audio').forEach((a) => { if (a !== e.currentTarget) a.pause() })} />
  )
}

/** Every call with one person, newest first: player, result, notes, who and when. */
export default function CallHistoryDialog({ title, subtitle, leadId, load, canPlay, canManage, userId, onClose, onChanged, onFollowUp }: {
  title: string
  subtitle?: string | null
  leadId: string | null
  load: () => Promise<{ data: CallView[]; error?: string }>
  /** Call Recordings → View */
  canPlay: boolean
  /** Call Recordings → Edit: download, delete, and correct anyone's notes */
  canManage: boolean
  /** The signed-in person, when they may add notes to their own calls */
  userId: string | null
  onClose: () => void
  onChanged: () => void
  onFollowUp?: (state: FollowUpState) => void
}) {
  const [calls, setCalls] = useState<CallView[] | null>(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async () => {
    try {
      const r = await load()
      if (r.error) setError(r.error); else { setError(''); setCalls(r.data) }
    } catch { setError('Could not load the calls.') }
  }, [load])
  useEffect(() => { refresh() }, [refresh])

  const remove = async (id: string) => {
    if (busy) return
    setBusy(true)
    try {
      const r = await deleteRecording(id)
      if (!r.ok) { toast.error(r.error); return }
      toast.success('Recording deleted', { description: 'The call and its notes are kept.' })
      setCalls((list) => list && list.map((c) => (c.id === id ? { ...c, recording: 'deleted' } : c)))
      onChanged()
    } catch { toast.error('Could not delete. Please try again.') } finally { setBusy(false); setRemoving(null) }
  }

  const small = 'inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold disabled:opacity-50'
  return (
    <CallModal wide icon={<Headphones className="h-5 w-5 shrink-0 text-[#1e3a5f]" />} title={title} subtitle={subtitle} onClose={onClose}>
      {error ? <p className="text-sm text-red-600">{error}</p>
        : !calls ? <p className="flex items-center gap-2 text-sm text-[#5a6a82]"><Loader2 className="h-4 w-4 animate-spin" /> Loading calls...</p>
          : calls.length === 0 ? <p className="rounded-xl border border-dashed border-[#d0d7e2] p-3 text-center text-sm text-[#5a6a82]">No calls yet.</p>
            : (
              <ol className="flex flex-col gap-3">
                {calls.map((c) => {
                  const incoming = c.direction === 'incoming'
                  const Icon = incoming ? PhoneIncoming : PhoneOutgoing
                  const mayNote = canManage || (!!userId && c.userId === userId)
                  return (
                    <li key={c.id} className="rounded-xl border border-[#e8ecf2] p-3">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                        <Icon className={`h-4 w-4 shrink-0 ${incoming ? 'text-emerald-600' : 'text-[#1e3a5f]'}`} />
                        <span className="font-semibold text-[#0f1d33]">{incoming ? 'Incoming' : 'Outgoing'}</span>
                        <span className="text-[#5a6a82]">{formatFollowUpShort(c.at)} · {c.durationSeconds ? formatCallLength(c.durationSeconds) : c.status === 'dialing' ? 'On the phone' : 'Not answered'}</span>
                        {c.result && <span className="rounded-full bg-[#f3f5f8] px-2 py-0.5 text-[11px] font-semibold text-[#1e3a5f]">{callResultLabel(c.result)}</span>}
                      </div>
                      {c.by && <div className="mt-0.5 text-xs text-[#8a99ad]">{c.by}</div>}
                      {c.note && editing !== c.id && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-[#334155]">{c.note}</p>}
                      {c.durationSeconds > 0 && (
                        <div className="mt-2">
                          {c.recording === 'saved' && canPlay
                            ? <RecordingPlayer callId={c.id} canDownload={canManage} />
                            : <span className={`text-xs font-medium ${c.recording === 'missing' || c.recording === 'needs_check' ? 'text-orange-700' : 'text-[#5a6a82]'}`}>{RECORDING_LABEL[c.recording]}</span>}
                        </div>
                      )}
                      {editing === c.id ? (
                        <div className="mt-3 border-t border-[#e8ecf2] pt-3">
                          <CallNoteForm callId={c.id} leadId={leadId} result={c.result} note={c.note} onFollowUp={onFollowUp}
                            onSaved={(s) => { setCalls((list) => list && list.map((x) => (x.id === c.id ? { ...x, ...s } : x))); setEditing(null); onChanged() }} />
                        </div>
                      ) : removing === c.id ? (
                        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-red-50 p-2 text-xs font-semibold text-red-700">
                          <span className="flex-1">Delete this recording for good?</span>
                          <button type="button" disabled={busy} onClick={() => setRemoving(null)} className={`${small} border-[#e8ecf2] bg-white text-[#5a6a82]`}>Keep</button>
                          <button type="button" disabled={busy} onClick={() => remove(c.id)} className={`${small} border-red-600 bg-red-600 text-white`}>{busy && <Loader2 className="h-3 w-3 animate-spin" />} Delete</button>
                        </div>
                      ) : (
                        <div className="mt-2 flex flex-wrap gap-2 empty:hidden">
                          {mayNote && (
                            <button type="button" onClick={() => setEditing(c.id)} className={`${small} ${c.result ? 'border-[#e8ecf2] text-[#5a6a82] hover:bg-[#f3f5f8]' : 'border-orange-200 bg-orange-50 text-orange-700'}`}>
                              <NotebookPen className="h-3.5 w-3.5" /> {c.result ? 'Edit note' : 'Add note'}
                            </button>
                          )}
                          {canManage && c.recording === 'saved' && (
                            <>
                              <a href={`/api/crm/calls/${c.id}/audio?download=1`} className={`${small} border-[#e8ecf2] text-[#5a6a82] hover:bg-[#f3f5f8]`}><Download className="h-3.5 w-3.5" /> Download</a>
                              <button type="button" onClick={() => setRemoving(c.id)} className={`${small} border-red-200 text-red-600 hover:bg-red-50`}><Trash2 className="h-3.5 w-3.5" /> Delete recording</button>
                            </>
                          )}
                        </div>
                      )}
                    </li>
                  )
                })}
              </ol>
            )}
    </CallModal>
  )
}
