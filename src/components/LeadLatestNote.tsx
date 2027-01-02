import { CalendarClock, Phone, Pin } from 'lucide-react'
import { noteDateTime, noteDay, noteTime, type LeadNoteBrief, type LeadNoteSummary } from '@/lib/lead-notes'

const KIND = { call: { Icon: Phone, label: 'Call note' }, follow_up: { Icon: CalendarClock, label: 'Follow-up note' } }
const hover = (n: LeadNoteBrief) => `${n.text}\n${n.by}, ${noteDateTime(n.at)}`

/** The newest note of a lead, readable without opening anything, with the pinned note above it. A click opens all notes. */
export default function LeadLatestNote({ summary, leadName, onOpen, className = '' }: {
  summary?: LeadNoteSummary
  leadName?: string | null
  onOpen: () => void
  className?: string
}) {
  if (!summary) return null
  const { latest, pinned } = summary
  const both = !!pinned && pinned.id !== latest.id
  const kind = latest.kind === 'note' ? null : KIND[latest.kind]
  const icon = 'mr-1 inline-block h-3 w-3 align-[-1px]'
  return (
    <button type="button" onClick={onOpen} aria-label={`Open all notes of ${leadName || 'this lead'}`}
      className={`block w-full min-w-0 cursor-pointer rounded-lg text-left text-xs leading-4 text-[#334155] transition-colors hover:bg-[#f3f5f8] ${className}`}>
      {both && <span title={hover(pinned)} className="block truncate font-semibold text-[#7a6023]"><Pin className={icon} aria-label="Pinned" />{pinned.text}</span>}
      <span title={hover(latest)} className={both ? 'block truncate' : 'line-clamp-2 [overflow-wrap:anywhere]'}>
        {pinned && !both && <Pin className={`${icon} text-[#7a6023]`} aria-label="Pinned" />}
        {kind && <kind.Icon className={`${icon} text-[#1e3a5f]`} aria-label={kind.label} />}
        {latest.text}
      </span>
      <span className="flex min-w-0 text-[11px] text-[#5a6a82]">
        <span className="truncate">{latest.by}</span><span className="shrink-0 whitespace-pre"> · {noteDay(latest.at)}, {noteTime(latest.at)}</span>
      </span>
    </button>
  )
}
