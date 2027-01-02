'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, FilterX, Loader2, PhoneCall, PhoneIncoming, PhoneOutgoing, Play, Search } from 'lucide-react'
import CrmSelect from '@/components/ui/CrmSelect'
import CallHistoryDialog from '@/components/calls/CallHistoryDialog'
import { formatCallLength, formatCallNumber } from '@/lib/calls/shared'
import { followUpDueState, formatFollowUpShort } from '@/lib/lead-follow-up'
import { getNumberCalls, listCallGroups, type CallFilters, type CallGroup } from './actions'

interface Status { key: string; name: string; color_bg?: string; color_text?: string; color_border?: string }
type Page = Awaited<ReturnType<typeof listCallGroups>>
const EMPTY = { search: '', from: '', to: '', userId: '', status: '', source: '', direction: '' }

export default function RecordingsClient({ first, callers, statuses, sources }: { first: Page; callers: { id: string; name: string }[]; statuses: Status[]; sources: { key: string; name: string }[] }) {
  const [tab, setTab] = useState<'leads' | 'other'>('leads')
  const [filters, setFilters] = useState(EMPTY)
  const [page, setPage] = useState(1)
  const [list, setList] = useState(first)
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState<CallGroup | null>(null)
  const [recordingsOnly, setRecordingsOnly] = useState(false)
  const latest = useRef(0)
  const firstRun = useRef(true)
  const listRef = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    const mine = ++latest.current
    setLoading(true)
    const query: CallFilters = { ...filters, tab, page }
    const r = await listCallGroups(query).catch((): Page => ({ rows: [], total: 0, pageSize: first.pageSize, error: 'Could not load the recordings.' }))
    // Typing fast sends several searches: only the newest answer counts.
    if (mine === latest.current) { setList(r); setLoading(false) }
  }, [filters, tab, page, first.pageSize])

  useEffect(() => {
    if (firstRun.current) { firstRun.current = false; return } // the server already sent page one
    const t = setTimeout(load, 300)
    return () => clearTimeout(t)
  }, [load])

  const set = (k: keyof typeof EMPTY, v: string) => { setFilters((f) => ({ ...f, [k]: v })); setPage(1) }
  const switchTab = (t: 'leads' | 'other') => { setTab(t); setPage(1); setFilters((f) => ({ ...f, status: '', source: '' })) }
  const filtered = Object.values(filters).some(Boolean)
  const pages = Math.max(1, Math.ceil(list.total / list.pageSize))
  const openKey = open?.phoneKey ?? ''
  const loadCalls = useCallback(() => getNumberCalls(openKey), [openKey])
  const close = useCallback(() => setOpen(null), [])
  const show = (g: CallGroup, onlyRecordings: boolean) => { setRecordingsOnly(onlyRecordings); setOpen(g) }

  const badge = (key: string | null) => {
    if (!key) return null
    const s = statuses.find((x) => x.key.toLowerCase() === key.toLowerCase())
    return <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${s ? `${s.color_bg || ''} ${s.color_text || ''} ${s.color_border || 'border-transparent'}` : 'border-transparent bg-[#f3f5f8] text-[#1e3a5f]'}`}>{s?.name || key}</span>
  }
  const lastCall = (g: CallGroup) => {
    const Icon = g.lastDirection === 'incoming' ? PhoneIncoming : PhoneOutgoing
    return (
      <span className="flex items-start gap-1.5">
        <Icon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${g.lastDirection === 'incoming' ? 'text-emerald-600' : 'text-[#1e3a5f]'}`} aria-label={g.lastDirection === 'incoming' ? 'Incoming' : 'Outgoing'} />
        <span><span className="block whitespace-nowrap font-medium text-[#0f1d33]">{formatFollowUpShort(g.lastAt)}</span><span className="text-[#5a6a82]">{g.lastDuration ? formatCallLength(g.lastDuration) : 'Not answered'}</span></span>
      </span>
    )
  }
  const followUp = (g: CallGroup) => g.followUpAt && <span className={`whitespace-nowrap font-medium ${followUpDueState(g.followUpAt) === 'overdue' ? 'text-red-600' : 'text-[#1e3a5f]'}`}>{formatFollowUpShort(g.followUpAt)}</span>
  /** Opens the popup with all of this person's recordings, newest first. */
  const recordings = (g: CallGroup) => !g.recordings ? <span className="text-[#8a99ad]">{g.calls} {g.calls === 1 ? 'call' : 'calls'}, no recording</span> : (
    <button type="button" onClick={(e) => { e.stopPropagation(); show(g, true) }} className="inline-flex min-h-10 lg:min-h-[36px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-[#d6e0ee] bg-[#f3f6fb] px-3 text-xs font-semibold text-[#1e3a5f] hover:bg-[#e8ecf2]">
      <Play className="h-3.5 w-3.5" /> Recordings ({g.recordings})
    </button>
  )

  const field = 'min-h-[40px] w-full rounded-lg border border-[#e8ecf2] bg-white px-3 text-sm text-[#0f1d33] focus:border-[#c4a55a] focus:outline-none focus:ring-1 focus:ring-[#c4a55a]'
  const tabBtn = (t: 'leads' | 'other', label: string) => (
    <button role="tab" aria-selected={tab === t} onClick={() => switchTab(t)} className={`min-h-[44px] cursor-pointer border-b-2 px-4 text-sm font-semibold ${tab === t ? 'border-[#0f1d33] text-[#0f1d33]' : 'border-transparent text-[#5a6a82] hover:text-[#0f1d33]'}`}>{label}</button>
  )
  const goPage = (p: number) => {
    setPage(p)
    if (window.matchMedia('(max-width: 1023px)').matches) listRef.current?.scrollIntoView({ block: 'start' })
  }
  const any = (label: string) => ({ value: '', label })

  return (
    <div className="space-y-4 sm:space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-[#0f1d33]">Recordings</h1>
        <p className="mt-2 text-sm text-[#5a6a82]">Calls made and received on company phones. Recordings are deleted after 90 days; calls and notes stay.</p>
      </div>

      <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#e8ecf2] bg-white p-3 shadow-sm sm:p-4 lg:grid-cols-4">
        <label className="relative col-span-2">
          <span className="sr-only">Search</span>
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#5a6a82]" />
          <input value={filters.search} onChange={(e) => set('search', e.target.value)} placeholder="Search by name or number..." className={`${field} pl-9`} />
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-[#5a6a82] lg:flex-row lg:items-center lg:gap-2">From<input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => set('from', e.target.value)} className={field} /></label>
        <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-[#5a6a82] lg:flex-row lg:items-center lg:gap-2">To<input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => set('to', e.target.value)} className={field} /></label>
        <CrmSelect ariaLabel="Telecaller" value={filters.userId} onChange={(v) => set('userId', v)} options={[any('All telecallers'), ...callers.map((c) => ({ value: c.id, label: c.name }))]} />
        <CrmSelect ariaLabel="Direction" value={filters.direction} onChange={(v) => set('direction', v)} options={[any('All calls'), { value: 'outgoing', label: 'Outgoing' }, { value: 'incoming', label: 'Incoming' }]} />
        {tab === 'leads' && <CrmSelect ariaLabel="Lead status" value={filters.status} onChange={(v) => set('status', v)} options={[any('All lead statuses'), ...statuses.map((s) => ({ value: s.key, label: s.name }))]} />}
        {tab === 'leads' && <CrmSelect ariaLabel="Lead source" value={filters.source} onChange={(v) => set('source', v)} options={[any('All sources'), ...sources.map((s) => ({ value: s.key, label: s.name }))]} />}
        {filtered && (
          <button type="button" onClick={() => { setFilters(EMPTY); setPage(1) }} className="inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-600 hover:bg-red-100"><FilterX className="h-3.5 w-3.5" /> Clear filters</button>
        )}
      </div>

      <div ref={listRef} className="scroll-mt-20 overflow-hidden rounded-xl border border-[#e8ecf2] bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between border-b border-[#e8ecf2] pr-4">
          <div role="tablist" className="flex">{tabBtn('leads', 'Leads')}{tabBtn('other', 'Not a lead')}</div>
          <span className="flex items-center gap-2 px-4 py-2 text-xs text-[#5a6a82]">{loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{list.total} {list.total === 1 ? 'person' : 'people'}</span>
        </div>

        {list.error ? <p className="p-6 text-sm font-semibold text-red-600" role="alert">{list.error}</p> : list.rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 p-10 text-center text-sm text-[#5a6a82]">
            <PhoneCall className="h-8 w-8 text-[#cbd5e1]" />
            {filtered ? 'No calls match these filters.' : tab === 'leads' ? 'No calls with leads yet. They appear here after the first call from a paired phone.' : 'No other calls yet.'}
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#f7f8fa] text-[#5a6a82]">
                  <tr>{(tab === 'leads' ? ['Lead', 'Project / Source', 'Status', 'Last call', 'Notes', 'Telecaller', 'Follow up', 'Recordings'] : ['Number', 'Last call', 'Notes', 'Telecaller', 'Recordings']).map((h) => <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-[#e8ecf2]">
                  {list.rows.map((g) => (
                    <tr key={g.phoneKey || 'private'} onClick={() => show(g, false)} className="cursor-pointer align-top transition-colors hover:bg-[#f3f5f8]">
                      <td className="px-3 py-3">
                        <button type="button" className="cursor-pointer text-left font-semibold text-[#0f1d33] hover:underline">{g.name || formatCallNumber(g.phoneKey)}</button>
                        {g.name && <div className="whitespace-nowrap text-[#5a6a82]">{formatCallNumber(g.phoneKey)}</div>}
                      </td>
                      {tab === 'leads' && <td className="max-w-[160px] px-3 py-3"><div className="font-medium text-[#0f1d33]">{g.project || '-'}</div><div className="truncate text-[#5a6a82]" title={g.source || ''}>{g.source}</div></td>}
                      {tab === 'leads' && <td className="px-3 py-3">{badge(g.status)}</td>}
                      <td className="px-3 py-3">{lastCall(g)}</td>
                      <td className="max-w-[220px] px-3 py-3 text-[#334155]">{g.note ? <span className="line-clamp-2">{g.note}</span> : <span className="text-[#8a99ad]">No note yet</span>}</td>
                      <td className="px-3 py-3 text-[#0f1d33]">{g.by}</td>
                      {tab === 'leads' && <td className="px-3 py-3">{followUp(g)}</td>}
                      <td className="px-3 py-2">{recordings(g)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-[#e8ecf2] lg:hidden">
              {list.rows.map((g) => (
                <li key={g.phoneKey || 'private'} className="flex flex-col gap-2.5 p-4 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0"><p className="text-base font-semibold text-[#0f1d33]">{g.name || formatCallNumber(g.phoneKey)}</p>{g.name && <p className="text-sm text-[#5a6a82]">{formatCallNumber(g.phoneKey)}</p>}</div>
                    {tab === 'leads' && badge(g.status)}
                  </div>
                  {tab === 'leads' && (g.project || g.source) && <p className="truncate text-[#5a6a82]">{[g.project, g.source].filter(Boolean).join(' · ')}</p>}
                  <div className="flex flex-wrap items-start justify-between gap-2">{lastCall(g)}<span className="text-right text-[#5a6a82]">{g.by}</span></div>
                  {g.note && <p className="line-clamp-3 text-sm text-[#334155]">{g.note}</p>}
                  {g.followUpAt && <p className="text-[#5a6a82]">Follow up: {followUp(g)}</p>}
                  <div className="flex flex-wrap items-center justify-between gap-2">{recordings(g)}<button type="button" onClick={() => show(g, false)} className="min-h-10 cursor-pointer rounded-full border border-[#e8ecf2] px-3 font-semibold text-[#5a6a82]">All calls ({g.calls})</button></div>
                </li>
              ))}
            </ul>
          </>
        )}

        {pages > 1 && (
          <div className="flex items-center justify-end gap-2 border-t border-[#e8ecf2] p-3 text-xs text-[#5a6a82]">
            <button type="button" aria-label="Previous page" disabled={page <= 1 || loading} onClick={() => goPage(page - 1)} className="inline-flex h-9 w-9 max-lg:h-10 max-lg:w-10 items-center justify-center rounded-lg border border-[#e8ecf2] disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
            {page} / {pages}
            <button type="button" aria-label="Next page" disabled={page >= pages || loading} onClick={() => goPage(page + 1)} className="inline-flex h-9 w-9 max-lg:h-10 max-lg:w-10 items-center justify-center rounded-lg border border-[#e8ecf2] disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
          </div>
        )}
      </div>

      {open && (
        <CallHistoryDialog title={open.name || formatCallNumber(open.phoneKey)} subtitle={open.name ? formatCallNumber(open.phoneKey) : 'Not a lead'} leadId={open.leadId} statuses={statuses} load={loadCalls}
          canPlay canManage userId={null} recordingsOnly={recordingsOnly} onClose={close} onChanged={load} onFollowUp={load} />
      )}
    </div>
  )
}
