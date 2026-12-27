'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { CALL_LATER_STATUS, CALL_NOTE_MAX, statusLabel, type StatusOption } from '@/lib/calls/shared'
import { getIstCurrentDateString } from '@/lib/timezone'
import { FOLLOW_UP_NOTE_MAX, defaultFollowUpSlot, validateFollowUp } from '@/lib/lead-follow-up'
import { saveCallNote } from '@/app/(CRM_SOFTWARE)/crm/leads/call-actions'
import { scheduleFollowUp, type FollowUpState } from '@/app/(CRM_SOFTWARE)/crm/leads/follow-up-actions'

/** The lead's own status is already chosen, except "New": after talking to someone, they are not new any more. */
export const startStatus = (current: string | null | undefined, statuses: StatusOption[]) =>
  !current || current === 'new' || statuses.find((s) => s.key === current)?.is_default ? null : current

/** The lead's status and the notes after one call. "Call Later" also sets the lead's follow up. */
export default function CallNoteForm({ callId, leadId, statuses, status: initialStatus, savedStatus, note: initialNote, onSaved, onFollowUp }: {
  callId: string
  /** null = not a lead, so there is nothing to follow up */
  leadId: string | null
  /** Modules → Lead Status. Leave out where the status is only shown, not changed. */
  statuses?: StatusOption[]
  /** Selected at the start */
  status?: string | null
  /** What this call was saved with before */
  savedStatus?: string | null
  note?: string | null
  onSaved: (saved: { result?: string; note: string | null }) => void
  onFollowUp?: (state: FollowUpState) => void
}) {
  const [status, setStatus] = useState(initialStatus || '')
  const [note, setNote] = useState(initialNote || '')
  const [slot, setSlot] = useState(defaultFollowUpSlot)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // A follow up is set when "Call Later" is chosen now, not each time an old note is corrected.
  const later = !!statuses && status === CALL_LATER_STATUS && savedStatus !== CALL_LATER_STATUS && !!leadId
  const input = 'w-full min-h-[44px] rounded-lg border border-[#e8ecf2] bg-[#f8fafc] px-3 text-sm text-[#0f1d33] focus:outline-none focus:ring-1 focus:ring-[#0f1d33]'

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    setError('')
    if (statuses && !status) { setError('Please choose a status.'); return }
    const followUp = { ...slot, note: (note.trim() || 'Call back').slice(0, FOLLOW_UP_NOTE_MAX) }
    if (later) {
      const check = validateFollowUp(followUp)
      if ('error' in check) { setError(check.error); return }
    }
    setBusy(true)
    try {
      const res = await saveCallNote(callId, statuses ? { note, status, leadId } : { note })
      if (!res.ok) { setError(res.error); return }
      onSaved({ ...(statuses ? { result: status } : {}), note: note.trim() || null })
      if (later && leadId) {
        const f = await scheduleFollowUp(leadId, followUp)
        if ('error' in f) { toast.error('Notes saved, but the follow up was not', { description: f.error }); return }
        onFollowUp?.({ follow_up_at: f.follow_up_at, follow_up_note: f.follow_up_note })
      }
      toast.success('Call notes saved', statuses && { description: `Lead status: ${statusLabel(status, statuses)}` })
    } catch {
      setError('Could not save. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-3">
      {statuses && <fieldset>
        <legend className="mb-1.5 text-xs font-semibold text-[#5a6a82]">Lead status after this call</legend>
        <div className="flex flex-wrap gap-2">
          {statuses.map((s) => (
            <button key={s.key} type="button" aria-pressed={status === s.key} onClick={() => setStatus(s.key)}
              className={`min-h-[40px] cursor-pointer rounded-full border px-3 text-xs font-semibold transition-colors ${status === s.key ? 'border-[#0f1d33] bg-[#0f1d33] text-white' : 'border-[#e8ecf2] bg-white text-[#5a6a82] hover:bg-[#f3f5f8]'}`}>
              {s.name}
            </button>
          ))}
        </div>
      </fieldset>}
      {later && (
        <div className="grid grid-cols-2 gap-2.5">
          <label className="text-xs font-semibold text-[#5a6a82]">Call back on
            <input type="date" required min={getIstCurrentDateString()} value={slot.date} onChange={(e) => setSlot({ ...slot, date: e.target.value })} className={`${input} mt-1`} />
          </label>
          <label className="text-xs font-semibold text-[#5a6a82]">Time (IST)
            <input type="time" required value={slot.time} onChange={(e) => setSlot({ ...slot, time: e.target.value })} className={`${input} mt-1`} />
          </label>
        </div>
      )}
      <label className="text-xs font-semibold text-[#5a6a82]">Notes
        <textarea rows={3} maxLength={CALL_NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did they say?" className={`${input} mt-1 resize-y py-2`} />
      </label>
      {error && <p className="text-xs font-semibold text-red-600" role="alert">{error}</p>}
      <button type="submit" disabled={busy} className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#0f1d33] px-4 text-sm font-semibold text-white hover:bg-[#1e3a5f] disabled:opacity-60">
        {busy && <Loader2 className="h-4 w-4 animate-spin" />} Save
      </button>
    </form>
  )
}
