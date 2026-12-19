'use client'

import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import { ChevronLeft, ChevronRight, Loader2, Mail, Search, Send, Smartphone, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { OUTREACH_MAX_LEADS, SMS_DISABLED_MESSAGE } from '@/lib/outreach'
import { deleteBulkLeads, getBulkLeads, getBulkLeadsForSelection, type BulkFilters, type BulkLead } from './actions'
import MessageComposer, { type MessageChannel } from './MessageComposer'

const PAGE_SIZE = 25

const WaIcon = (p: React.SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...p}>
    <path d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.61-.92-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.22 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2-1.41.25-.7.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35M12.05 21.78h-.01a9.87 9.87 0 0 1-5.03-1.38l-.36-.21-3.74.98 1-3.65-.24-.37a9.86 9.86 0 0 1-1.51-5.26c0-5.45 4.44-9.88 9.89-9.88 2.64 0 5.12 1.03 6.99 2.9a9.82 9.82 0 0 1 2.89 6.99c0 5.45-4.44 9.88-9.88 9.88M20.52 3.45A11.82 11.82 0 0 0 12.05 0C5.5 0 .16 5.34.16 11.89c0 2.1.55 4.14 1.59 5.95L.06 24l6.3-1.65a11.88 11.88 0 0 0 5.68 1.45h.01c6.55 0 11.89-5.34 11.89-11.89 0-3.18-1.24-6.17-3.48-8.41" />
  </svg>
)

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })

export default function BulkSenderClient({ options, initialLeads, initialCount, canSend, canDelete }: {
  options: { statuses: string[]; sources: { key: string; name: string }[] }
  initialLeads: BulkLead[]; initialCount: number; canSend: boolean; canDelete: boolean
}) {
  const [leads, setLeads] = useState<BulkLead[]>(initialLeads)
  const [count, setCount] = useState(initialCount)
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [source, setSource] = useState('all')
  const [status, setStatus] = useState('all')
  const [loading, startLoad] = useTransition()
  const [picked, setPicked] = useState<Map<string, BulkLead>>(new Map())
  const [composer, setComposer] = useState<{ leads: BulkLead[]; channel: MessageChannel } | null>(null)
  const [confirmDel, setConfirmDel] = useState<BulkLead[] | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [selectingAll, setSelectingAll] = useState(false)
  const first = useRef(true)

  const filters = (): BulkFilters => ({ search, source, status })
  const load = useCallback((p: number, f: BulkFilters) => {
    startLoad(async () => {
      const r = await getBulkLeads(f, p, PAGE_SIZE)
      setLeads(r.data); setCount(r.count); setPage(p)
    })
  }, [])

  // Reload on filter change (search is debounced); skip the very first render (server gave us page 1)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    const t = setTimeout(() => load(1, { search, source, status }), search ? 350 : 0)
    return () => clearTimeout(t)
  }, [search, source, status, load])

  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE))
  const pageAllPicked = leads.length > 0 && leads.every((l) => picked.has(l.id))
  const toggle = (l: BulkLead) => setPicked((m) => { const n = new Map(m); n.has(l.id) ? n.delete(l.id) : n.set(l.id, l); return n })
  const togglePage = () => setPicked((m) => { const n = new Map(m); pageAllPicked ? leads.forEach((l) => n.delete(l.id)) : leads.forEach((l) => n.set(l.id, l)); return n })

  async function selectAllMatching() {
    setSelectingAll(true)
    try {
      const r = await getBulkLeadsForSelection(filters())
      setPicked(new Map(r.data.map((l) => [l.id, l])))
      if (r.total > r.data.length) toast.message(`Selected the first ${r.data.length} of ${r.total} matching leads (the limit per send).`)
    } finally { setSelectingAll(false) }
  }

  async function doDelete() {
    if (!confirmDel) return
    setDeleting(true)
    const res = await deleteBulkLeads(confirmDel.map((l) => l.id))
    setDeleting(false)
    if ('error' in res) { toast.error(res.error); return }
    toast.success(`Deleted ${res.deleted} lead${res.deleted === 1 ? '' : 's'}`)
    setPicked((m) => { const n = new Map(m); confirmDel.forEach((l) => n.delete(l.id)); return n })
    setConfirmDel(null)
    load(page, filters())
  }

  const open = (ls: BulkLead[], channel: MessageChannel) => {
    if (!canSend) { toast.error('You have view-only access to Bulk Sender.'); return }
    if (channel === 'sms') { toast.message(SMS_DISABLED_MESSAGE); return }
    if (ls.length > OUTREACH_MAX_LEADS) { toast.error(`Choose at most ${OUTREACH_MAX_LEADS} leads at a time.`); return }
    setComposer({ leads: ls, channel })
  }

  const sel = Array.from(picked.values())
  const select = 'min-h-[44px] rounded-lg border border-[#e8ecf2] bg-white px-3 text-sm text-[#0f1d33] cursor-pointer focus:outline-none focus:ring-1 focus:ring-[#0f1d33]'
  const iconBtn = 'inline-flex h-9 w-9 items-center justify-center rounded-lg cursor-pointer'
  const actions = (l: BulkLead) => (
    <div className="flex items-center gap-1">
      <button type="button" onClick={() => open([l], 'sms')} className={`${iconBtn} text-[#8a99ad] hover:bg-[#f3f5f8]`} title="SMS (disabled)" aria-label={`SMS ${l.name || l.phone}`}><Smartphone className="h-4 w-4" /></button>
      <button type="button" onClick={() => open([l], 'whatsapp')} className={`${iconBtn} text-[#1ea952] hover:bg-emerald-50`} title="WhatsApp" aria-label={`WhatsApp ${l.name || l.phone}`}><WaIcon className="h-4 w-4" /></button>
      <button type="button" onClick={() => open([l], 'email')} className={`${iconBtn} text-[#1e3a5f] hover:bg-[#f3f5f8]`} title="Email" aria-label={`Email ${l.name || l.email}`}><Mail className="h-4 w-4" /></button>
      {canDelete && <button type="button" onClick={() => setConfirmDel([l])} className={`${iconBtn} text-red-600 hover:bg-red-50`} title="Delete" aria-label={`Delete ${l.name || l.phone}`}><Trash2 className="h-4 w-4" /></button>}
    </div>
  )

  return (
    <div className="w-full space-y-4">
      <div>
        <h1 className="text-xl font-bold text-[#0f1d33]">Bulk Sender</h1>
        <p className="text-sm text-[#5a6a82]">Message one lead, a few, or everyone matching a filter, by Email or WhatsApp. SMS is switched off for now.</p>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8a99ad]" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, phone, email or project" className="min-h-[44px] w-full rounded-lg border border-[#e8ecf2] bg-white pl-9 pr-3 text-sm text-[#0f1d33] focus:outline-none focus:ring-1 focus:ring-[#0f1d33]" />
        </div>
        <select value={source} onChange={(e) => setSource(e.target.value)} className={select} aria-label="Filter by source">
          <option value="all">All sources</option>
          {options.sources.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className={select} aria-label="Filter by status">
          <option value="all">All statuses</option>
          {options.statuses.map((s) => <option key={s} value={s.toLowerCase()}>{s}</option>)}
        </select>
      </div>

      {sel.length > 0 && (
        <div className="sticky top-2 z-20 flex flex-wrap items-center gap-2 rounded-xl border border-[#d0d7e2] bg-white p-3 shadow-sm">
          <span className="text-sm font-semibold text-[#0f1d33]">{sel.length} selected</span>
          {count > sel.length && count <= 100000 && (
            <button type="button" onClick={selectAllMatching} disabled={selectingAll} className="text-xs font-semibold text-[#1e3a5f] underline cursor-pointer disabled:opacity-60">
              {selectingAll ? 'Selecting…' : `Select all ${count.toLocaleString('en-IN')} matching${count > OUTREACH_MAX_LEADS ? ` (max ${OUTREACH_MAX_LEADS})` : ''}`}
            </button>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => open(sel, 'whatsapp')} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1ea952] px-3 text-sm font-semibold text-white hover:bg-[#178a43] cursor-pointer"><WaIcon className="h-4 w-4" /> WhatsApp</button>
            <button type="button" onClick={() => open(sel, 'email')} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0f1d33] px-3 text-sm font-semibold text-white hover:bg-[#1e3a5f] cursor-pointer"><Send className="h-4 w-4" /> Email</button>
            {canDelete && <button type="button" onClick={() => setConfirmDel(sel)} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-red-200 px-3 text-sm font-semibold text-red-600 hover:bg-red-50 cursor-pointer"><Trash2 className="h-4 w-4" /> Delete</button>}
            <button type="button" onClick={() => setPicked(new Map())} className="inline-flex h-10 w-10 items-center justify-center rounded-lg hover:bg-[#f3f5f8] cursor-pointer" aria-label="Clear selection"><X className="h-4 w-4 text-[#5a6a82]" /></button>
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-[#e8ecf2] bg-white">
        <div className="flex items-center justify-between gap-2 border-b border-[#e8ecf2] px-4 py-2.5 text-xs text-[#5a6a82]">
          <span className="flex items-center gap-2">{loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />} {count.toLocaleString('en-IN')} lead{count === 1 ? '' : 's'}</span>
          <Pager page={page} pages={pages} disabled={loading} onGo={(p) => load(p, filters())} />
        </div>

        {/* Desktop table */}
        <div className="hidden xl:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#f8fafc] text-left text-[11px] font-bold uppercase tracking-wider text-[#5a6a82]">
              <tr>
                <th className="w-10 px-4 py-2"><input type="checkbox" checked={pageAllPicked} onChange={togglePage} aria-label="Select all on this page" className="h-4 w-4 cursor-pointer" /></th>
                <th className="px-2 py-2">Name</th><th className="px-2 py-2">Mobile</th><th className="px-2 py-2">Email</th><th className="px-2 py-2">Project</th><th className="px-2 py-2">Status</th><th className="px-2 py-2">Source</th><th className="px-2 py-2">Added</th><th className="px-2 py-2">Send</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eef1f6]">
              {leads.map((l) => (
                <tr key={l.id} className={picked.has(l.id) ? 'bg-[#f3f7fc]' : ''}>
                  <td className="px-4 py-2"><input type="checkbox" checked={picked.has(l.id)} onChange={() => toggle(l)} aria-label={`Select ${l.name || l.phone}`} className="h-4 w-4 cursor-pointer" /></td>
                  <td className="px-2 py-2 font-semibold text-[#0f1d33]">{l.name || '—'}</td>
                  <td className="px-2 py-2 text-[#5a6a82]">{l.phone || '—'}</td>
                  <td className="max-w-[200px] truncate px-2 py-2 text-[#5a6a82]">{l.email || '—'}</td>
                  <td className="max-w-[160px] truncate px-2 py-2 text-[#5a6a82]">{l.project || '—'}</td>
                  <td className="px-2 py-2 capitalize text-[#5a6a82]">{l.status || '—'}</td>
                  <td className="px-2 py-2 text-[#5a6a82]">{l.source_page || 'Unassigned'}</td>
                  <td className="whitespace-nowrap px-2 py-2 text-[#8a99ad]">{fmtDate(l.created_at)}</td>
                  <td className="px-2 py-2">{actions(l)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Cards below xl */}
        <ul className="divide-y divide-[#eef1f6] xl:hidden">
          {leads.map((l) => (
            <li key={l.id} className={`flex items-start gap-3 p-3 ${picked.has(l.id) ? 'bg-[#f3f7fc]' : ''}`}>
              <input type="checkbox" checked={picked.has(l.id)} onChange={() => toggle(l)} aria-label={`Select ${l.name || l.phone}`} className="mt-1 h-5 w-5 shrink-0 cursor-pointer" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-[#0f1d33]">{l.name || '—'}</p>
                <p className="truncate text-xs text-[#5a6a82]">{[l.phone, l.email].filter(Boolean).join(' · ') || '—'}</p>
                <p className="truncate text-[11px] text-[#8a99ad]">{[l.project, l.status, l.source_page || 'Unassigned', fmtDate(l.created_at)].filter(Boolean).join(' · ')}</p>
              </div>
              {actions(l)}
            </li>
          ))}
        </ul>

        {leads.length === 0 && <p className="px-4 py-10 text-center text-sm text-[#8a99ad]">{loading ? 'Loading…' : 'No leads match these filters.'}</p>}

        <div className="flex justify-end border-t border-[#e8ecf2] px-4 py-2.5"><Pager page={page} pages={pages} disabled={loading} onGo={(p) => load(p, filters())} /></div>
      </div>

      {composer && <MessageComposer leads={composer.leads} initialChannel={composer.channel} onClose={() => setComposer(null)} />}

      {confirmDel && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4" onClick={() => !deleting && setConfirmDel(null)}>
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()} role="alertdialog" aria-modal="true">
            <h2 className="text-base font-bold text-[#0f1d33]">Delete {confirmDel.length} lead{confirmDel.length === 1 ? '' : 's'}?</h2>
            <p className="mt-1 text-sm text-[#5a6a82]">This permanently removes {confirmDel.length === 1 ? (confirmDel[0].name || 'this lead') : 'them'} and their history. It cannot be undone.</p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" disabled={deleting} onClick={() => setConfirmDel(null)} className="min-h-[44px] rounded-lg px-4 text-sm font-semibold text-[#5a6a82] hover:bg-[#f3f5f8] cursor-pointer">Cancel</button>
              <button type="button" disabled={deleting} onClick={doDelete} className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60 cursor-pointer">{deleting && <Loader2 className="h-4 w-4 animate-spin" />} Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function Pager({ page, pages, disabled, onGo }: { page: number; pages: number; disabled: boolean; onGo: (p: number) => void }) {
  return (
    <div className="flex items-center gap-1 text-xs text-[#5a6a82]">
      <button type="button" disabled={disabled || page <= 1} onClick={() => onGo(page - 1)} className="inline-flex h-9 w-9 items-center justify-center rounded-lg hover:bg-[#f3f5f8] disabled:opacity-40 cursor-pointer" aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></button>
      <span className="min-w-[70px] text-center">Page {page} of {pages}</span>
      <button type="button" disabled={disabled || page >= pages} onClick={() => onGo(page + 1)} className="inline-flex h-9 w-9 items-center justify-center rounded-lg hover:bg-[#f3f5f8] disabled:opacity-40 cursor-pointer" aria-label="Next page"><ChevronRight className="h-4 w-4" /></button>
    </div>
  )
}
