'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, Loader2, Mic, PhoneCall, PhoneOff } from 'lucide-react'
import type { StartCallResult } from '@/app/(CRM_SOFTWARE)/crm/leads/call-actions'
import type { FollowUpState } from '@/app/(CRM_SOFTWARE)/crm/leads/follow-up-actions'
import { CALL_OPENING_LINE, RECORDING_LABEL, callFailText, formatCallLength, type CallView, type StatusOption } from '@/lib/calls/shared'
import CallModal from './CallModal'
import CallNoteForm, { startStatus } from './CallNoteForm'

type Phase =
  | { at: 'starting' }
  | { at: 'recent'; text: string }
  | { at: 'error'; text: string; needsPhone?: boolean }
  | { at: 'live'; callId: string }

/** Recordings that have not arrived after this long appear on the lead later by themselves. */
const WATCH_MS = 10 * 60_000

/** Starts the call on this person's own phone and follows it: calling, ended, uploading, saved. */
export default function CallDialog({ lead, statuses, onClose, onPairPhone, onFollowUp, onStatus }: {
  lead: { id: string; name?: string | null; phone?: string | null; status?: string | null }
  statuses: StatusOption[]
  onClose: () => void
  onPairPhone: () => void
  onFollowUp: (state: FollowUpState) => void
  onStatus: (status: string) => void
}) {
  const [phase, setPhase] = useState<Phase>({ at: 'starting' })
  const [call, setCall] = useState<CallView | null>(null)
  const [saved, setSaved] = useState(false)
  const started = useRef(false)

  const dial = useCallback(async (anyway: boolean) => {
    setPhase({ at: 'starting' }); setCall(null); setSaved(false)
    try {
      const res = await fetch('/api/crm/calls/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId: lead.id, callAnyway: anyway }) })
      const r: StartCallResult = await res.json()
      if (r.ok) setPhase({ at: 'live', callId: r.callId })
      else if (r.recent) setPhase({ at: 'recent', text: r.error })
      else setPhase({ at: 'error', text: r.error, needsPhone: r.needsPhone })
    } catch {
      setPhase({ at: 'error', text: 'Could not start the call. Check your internet and try again.' })
    }
  }, [lead.id])

  // Once per opening, even when React runs effects twice in development.
  useEffect(() => { if (!started.current) { started.current = true; dial(false) } }, [dial])

  const callId = phase.at === 'live' ? phase.callId : null
  useEffect(() => {
    if (!callId) return
    let stop = false
    let timer: ReturnType<typeof setTimeout>
    let endedAt = 0
    const look = async () => {
      let next: CallView | null = null
      try {
        const res = await fetch(`/api/crm/calls/${callId}/status`, { cache: 'no-store' })
        if (res.ok) next = await res.json()
      } catch { /* the laptop lost internet for a moment; try again */ }
      if (stop) return
      if (next) setCall(next)
      if (next?.status === 'failed') return
      if (next?.status === 'ended') {
        endedAt ||= Date.now()
        if (!['pending', 'uploading'].includes(next.recording) || Date.now() - endedAt > WATCH_MS) return
      }
      timer = setTimeout(look, next?.status === 'requested' ? 1500 : 3000)
    }
    look()
    return () => { stop = true; clearTimeout(timer) }
  }, [callId])

  const current = lead.status || 'new'
  const failed = call?.status === 'failed'
  const ended = call?.status === 'ended'
  const answered = ended && call.durationSeconds > 0
  const box = 'flex items-start gap-3 rounded-xl border p-3'
  const again = 'min-h-[44px] flex-1 cursor-pointer rounded-lg bg-[#0f1d33] px-4 text-sm font-semibold text-white hover:bg-[#1e3a5f]'
  const byHand = <p className="text-sm text-[#5a6a82]">To call by hand, dial <a href={`tel:${lead.phone}`} className="font-bold text-[#0f1d33]">{lead.phone}</a>. A call made on the company phone is still saved.</p>

  return (
    <CallModal stay icon={<PhoneCall className="h-5 w-5 shrink-0 text-emerald-600" />} title={`Call ${lead.name || 'lead'}`} subtitle={lead.phone} onClose={onClose}>
      <div className="flex flex-col gap-4" aria-live="polite">
        {phase.at === 'starting' && (
          <div className={`${box} border-[#d6e0ee] bg-[#f3f6fb] text-sm font-semibold text-[#1e3a5f]`}><Loader2 className="h-5 w-5 shrink-0 animate-spin" /> Signalling your phone...</div>
        )}

        {phase.at === 'recent' && (
          <>
            <div className={`${box} border-orange-200 bg-orange-50 text-sm font-semibold text-orange-800`}><AlertTriangle className="h-5 w-5 shrink-0" /> {phase.text}</div>
            <div className="flex gap-2">
              <button type="button" onClick={onClose} className="min-h-[44px] flex-1 cursor-pointer rounded-lg border border-[#e8ecf2] px-4 text-sm font-semibold text-[#5a6a82] hover:bg-[#f3f5f8]">Don&apos;t call</button>
              <button type="button" onClick={() => dial(true)} className={again}>Call anyway</button>
            </div>
          </>
        )}

        {phase.at === 'error' && (
          <>
            <div className={`${box} border-red-200 bg-red-50 text-sm font-semibold text-red-700`} role="alert"><PhoneOff className="h-5 w-5 shrink-0" /> {phase.text}</div>
            {phase.needsPhone
              ? <button type="button" onClick={onPairPhone} className={again}>Pair phone</button>
              : <button type="button" onClick={() => dial(false)} className={again}>Try again</button>}
            {lead.phone && byHand}
          </>
        )}

        {phase.at === 'live' && failed && (
          <>
            <div className={`${box} border-red-200 bg-red-50 text-sm font-semibold text-red-700`} role="alert"><PhoneOff className="h-5 w-5 shrink-0" /> {callFailText(call.failReason)}</div>
            <button type="button" onClick={() => dial(true)} className={again}>Try again</button>
            {byHand}
          </>
        )}

        {phase.at === 'live' && !failed && (
          <>
            <div className={`${box} ${ended ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-[#d6e0ee] bg-[#f3f6fb] text-[#1e3a5f]'}`}>
              {ended ? <CheckCircle2 className="h-5 w-5 shrink-0" /> : <Loader2 className="h-5 w-5 shrink-0 animate-spin" />}
              <div className="min-w-0 text-sm">
                <p className="font-semibold">
                  {!call || call.status === 'requested' ? 'Signalling your phone...' : !ended ? 'Calling on your phone' : answered ? `Call ended (${formatCallLength(call.durationSeconds)})` : 'Not answered'}
                </p>
                {answered && (
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs font-medium">
                    {['pending', 'uploading'].includes(call.recording) && <Loader2 className="h-3 w-3 animate-spin" />}{RECORDING_LABEL[call.recording]}
                  </p>
                )}
              </div>
            </div>
            {!ended && (
              <p className="flex items-center gap-2 rounded-xl border border-[#c4a55a]/40 bg-[#c4a55a]/10 p-3 text-sm text-[#0f1d33]">
                <Mic className="h-4 w-4 shrink-0 text-[#c4a55a]" /> <span>Say first: <b>&ldquo;{CALL_OPENING_LINE}&rdquo;</b></span>
              </p>
            )}
            {saved
              ? <p className="text-sm font-semibold text-emerald-700">Notes saved. You can close this now; the recording is saved by itself.</p>
              // The key gives an unanswered call its own form, where keeping the status is fine even for a new lead.
              : <CallNoteForm key={ended && !answered ? 'missed' : 'call'} callId={phase.callId} leadId={lead.id} statuses={statuses} status={ended && !answered ? current : startStatus(current, statuses)}
                  onSaved={(s) => { setSaved(true); if (s.result) onStatus(s.result) }} onFollowUp={onFollowUp} />}
          </>
        )}
      </div>
    </CallModal>
  )
}
