'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { CalendarClock, Loader2, NotebookPen, Pencil, Phone, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import CallModal from '@/components/calls/CallModal'
import { addLeadNote, deleteLeadNote, editLeadNote, getLeadNotes } from '@/app/(CRM_SOFTWARE)/crm/leads/note-actions'
import { LEAD_NOTE_MAX, enquiryText, noteDateTime, noteDay, noteTime, type LeadNote } from '@/lib/lead-notes'

const box = 'w-full rounded-lg border border-[#e8ecf2] bg-[#f8fafc] px-3 py-2.5 text-sm text-[#0f1d33] focus:outline-none focus:ring-1 focus:ring-[#0f1d33]'
const main = 'inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#0f1d33] px-4 text-sm font-semibold text-white hover:bg-[#1e3a5f] disabled:cursor-not-allowed disabled:opacity-50'
const quiet = 'inline-flex min-h-[40px] cursor-pointer items-center justify-center rounded-lg px-3 text-sm font-medium text-[#5a6a82] hover:bg-[#f3f5f8] disabled:opacity-50'

/** All notes of one lead by day, newest first, with a box on top to add another. */
export default function LeadNotesDialog({ lead, canAdd, canDelete, onClose, onChanged }: {
  lead: { id: string; name?: string | null; phone?: string | null; message?: string | null }
  canAdd: boolean
  canDelete: boolean
  onClose: () => void
  /** A note was added, changed or deleted: the count on the button needs loading again */
  onChanged: () => void
}) {
  const [notes, setNotes] = useState<LeadNote[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<{ id: string; text: string; was: string } | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)

  const load = useCallback(async () => {
    try {
      const r = await getLeadNotes(lead.id)
      if (r.error) setLoadError(r.error); else { setLoadError(''); setNotes(r.data) }
    } catch { setLoadError('Could not load the notes. Check your internet and try again.') }
  }, [lead.id])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the state changes only after the server answers
  useEffect(() => { load() }, [load])

  // Closing by accident must not lose what was typed
  const unsaved = !!text.trim() || (!!editing && editing.text !== editing.was)
  const unsavedRef = useRef(false)
  useEffect(() => { unsavedRef.current = unsaved }, [unsaved])
  const close = useCallback(() => {
    if (busyRef.current || (unsavedRef.current && !window.confirm('Close without saving your note?'))) return
    onClose()
  }, [onClose])

  const run = async (work: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string, after: () => void) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true); setError('')
    try {
      const r = await work()
      if (!r.ok) { setError(r.error); return }
      toast.success(done)
      after()
      await load()
      onChanged()
    } catch { setError('Could not save. Check your internet and try again.') } finally { busyRef.current = false; setBusy(false) }
  }
  const add = () => run(() => addLeadNote(lead.id, text), 'Note saved', () => setText(''))
  const saveEdit = () => editing && run(() => editLeadNote(editing.id, editing.text), 'Note changed', () => setEditing(null))
  const remove = (id: string) => run(() => deleteLeadNote(id), 'Note deleted', () => setRemoving(null))

  const days = (notes || []).reduce<{ day: string; notes: LeadNote[] }[]>((list, n) => {
    const day = noteDay(n.at)
    if (list.at(-1)?.day === day) list.at(-1)!.notes.push(n); else list.push({ day, notes: [n] })
    return list
  }, [])
  const enquiry = enquiryText(lead.message)
  const small = 'crm-tap inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg disabled:opacity-50'

  return (
    <CallModal wide stay={unsaved || busy} icon={<NotebookPen className="h-5 w-5 shrink-0 text-[#1e3a5f]" />} title={notes?.length ? `Notes (${notes.length})` : 'Notes'} subtitle={[lead.name, lead.phone].filter(Boolean).join(' · ')} onClose={close}>
      {canAdd && (
        <form onSubmit={(e) => { e.preventDefault(); add() }} className="mb-5">
          <label htmlFor="new-lead-note" className="sr-only">New note</label>
          <textarea id="new-lead-note" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (text.trim()) add() } }}
            rows={3} maxLength={LEAD_NOTE_MAX} autoFocus placeholder="Write a note, e.g. Wants a 200 sq yd plot, will visit on Sunday with family" className={box} />
          <div className="mt-2 flex items-center justify-between gap-3">
            <span className="text-xs text-[#5a6a82]">{text.length > LEAD_NOTE_MAX - 200 ? `${LEAD_NOTE_MAX - text.length} characters left` : 'Your name, the date and the time are saved with it.'}</span>
            <button type="submit" disabled={busy || !text.trim()} className={main}>{busy && !editing && !removing && <Loader2 className="h-4 w-4 animate-spin" />} Save note</button>
          </div>
        </form>
      )}
      {error && <p role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}

      {loadError ? <p className="text-sm text-red-600">{loadError} <button type="button" onClick={load} className="cursor-pointer font-semibold underline">Try again</button></p>
        : !notes ? <p className="flex items-center gap-2 text-sm text-[#5a6a82]"><Loader2 className="h-4 w-4 animate-spin" /> Loading notes...</p>
          : notes.length === 0 ? <p className="rounded-xl border border-dashed border-[#d0d7e2] p-4 text-center text-sm text-[#5a6a82]">No notes yet.{canAdd && ' Write the first one above.'}</p>
            : days.map((d) => (
              <section key={d.day} className="mb-4 last:mb-0">
                <h3 className="mb-2 text-xs font-bold text-[#5a6a82]">{d.day}</h3>
                <ol className="flex flex-col gap-2">
                  {d.notes.map((n) => (
                    <li key={`${n.kind}-${n.id}`} className="rounded-xl border border-[#e8ecf2] px-3 py-2.5">
                      {editing?.id === n.id ? (
                        <form onSubmit={(e) => { e.preventDefault(); saveEdit() }}>
                          <textarea aria-label="Change note" value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} rows={3} maxLength={LEAD_NOTE_MAX} autoFocus className={box} />
                          <div className="mt-2 flex justify-end gap-2">
                            <button type="button" onClick={() => { setEditing(null); setError('') }} disabled={busy} className={quiet}>Cancel</button>
                            <button type="submit" disabled={busy || !editing.text.trim()} className={main}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Save</button>
                          </div>
                        </form>
                      ) : (
                        <>
                          {n.kind !== 'note' && (
                            <span className="mb-1.5 inline-flex items-center gap-1 rounded-full bg-[#f3f5f8] px-2 py-0.5 text-[11px] font-semibold text-[#1e3a5f]">
                              {n.kind === 'call' ? <><Phone className="h-3 w-3" /> Call note</> : <><CalendarClock className="h-3 w-3" /> Follow up{n.dueAt && ` for ${noteDateTime(n.dueAt)}`}</>}
                            </span>
                          )}
                          <div className="flex items-start justify-between gap-2">
                            <p className="min-w-0 flex-1 whitespace-pre-wrap text-sm text-[#0f1d33] [overflow-wrap:anywhere]">{n.text}</p>
                            {n.kind === 'note' && (
                              <span className="-mr-1 -mt-1 flex">
                                {n.mine && canAdd && <button type="button" onClick={() => { setEditing({ id: n.id, text: n.text, was: n.text }); setRemoving(null); setError('') }} disabled={busy} aria-label="Change this note" title="Change" className={`${small} text-[#1e3a5f] hover:bg-[#f3f5f8]`}><Pencil className="h-3.5 w-3.5" /></button>}
                                {canDelete && <button type="button" onClick={() => { setRemoving(n.id); setError('') }} disabled={busy} aria-label="Delete this note" title="Delete" className={`${small} text-red-600 hover:bg-red-50`}><Trash2 className="h-3.5 w-3.5" /></button>}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-xs text-[#5a6a82]">{n.by} · {noteTime(n.at)}{n.editedAt && ` · changed ${noteDateTime(n.editedAt)}`}</p>
                          {removing === n.id && (
                            <div className="mt-2 flex flex-wrap items-center justify-end gap-2 rounded-lg bg-red-50 p-2">
                              <span className="mr-auto text-sm font-medium text-red-700">Delete this note for good?</span>
                              <button type="button" onClick={() => setRemoving(null)} disabled={busy} className={quiet}>Cancel</button>
                              <button type="button" onClick={() => remove(n.id)} disabled={busy} className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">{busy && <Loader2 className="h-4 w-4 animate-spin" />} Delete</button>
                            </div>
                          )}
                        </>
                      )}
                    </li>
                  ))}
                </ol>
              </section>
            ))}

      {enquiry && (
        <section className="mt-5 border-t border-[#e8ecf2] pt-3">
          <h3 className="mb-1 text-xs font-bold text-[#5a6a82]">From the enquiry</h3>
          <p className="max-h-32 overflow-y-auto whitespace-pre-wrap text-sm text-[#334155] [overflow-wrap:anywhere]">{enquiry}</p>
        </section>
      )}
    </CallModal>
  )
}
