'use client'

import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Loader2, Mail, Phone, Search, Send, Smartphone, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { phoneMatchKey } from '@/lib/lead-phone'
import { OUTREACH_MAX_LEADS, SMS_DISABLED_MESSAGE, isValidEmail, realEmail } from '@/lib/outreach'
import { deleteBulkLeads, getBulkLeads, getBulkLeadsForSelection, type BulkFilters, type BulkLead, type BulkStatus, type ReachKind } from './actions'
import CrmSelect from '@/components/ui/CrmSelect'
import CrmMultiSelect from '@/components/ui/CrmMultiSelect'
import { EmailQuotaCard, SmsWalletDisabled, WhatsAppWalletCard } from './WalletCards'
import MessageComposer, { type MessageChannel } from './MessageComposer'
import BackCloses from '@/components/BackCloses'

const PAGE_SIZE = 10
const SMS_ENABLED = false

const WhatsAppGlyph = (p: React.SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...p}>
    <path d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.61-.92-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.22 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2-1.41.25-.7.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35M12.05 21.78h-.01a9.87 9.87 0 0 1-5.03-1.38l-.36-.21-3.74.98 1-3.65-.24-.37a9.86 9.86 0 0 1-1.51-5.26c0-5.45 4.44-9.88 9.89-9.88 2.64 0 5.12 1.03 6.99 2.9a9.82 9.82 0 0 1 2.89 6.99c0 5.45-4.44 9.88-9.88 9.88M20.52 3.45A11.82 11.82 0 0 0 12.05 0C5.5 0 .16 5.34.16 11.89c0 2.1.55 4.14 1.59 5.95L.06 24l6.3-1.65a11.88 11.88 0 0 0 5.68 1.45h.01c6.55 0 11.89-5.34 11.89-11.89 0-3.18-1.24-6.17-3.48-8.41" />
  </svg>
)

/**
 * Bulk Sender: search + filter leads, select one / some / all, and send a custom message by
 * Email or WhatsApp (SMS is switched off for now). Wide screens: table. Phones and tablets: cards.
 */
export default function BulkSenderClient({ options, initialLeads, initialCount, canSend, canDelete }: {
  options: { statuses: BulkStatus[]; sources: { key: string; name: string }[] }
  initialLeads: BulkLead[]; initialCount: number; canSend: boolean; canDelete: boolean
}) {
  const [leads, setLeads] = useState<BulkLead[]>(initialLeads)
  const [count, setCount] = useState(initialCount)
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [source, setSource] = useState('all')
  const [status, setStatus] = useState('all')
  const [reach, setReach] = useState<ReachKind[]>([])
  const [loading, startLoad] = useTransition()
  const [selected, setSelected] = useState<Map<string, BulkLead>>(new Map())
  const [selectingAll, setSelectingAll] = useState(false)
  const [composer, setComposer] = useState<{ leads: BulkLead[]; channel: MessageChannel } | null>(null)
  const [deleteTargets, setDeleteTargets] = useState<BulkLead[] | null>(null)
  const [deleting, setDeleting] = useState(false)
  const first = useRef(true)
  const [walletKey, setWalletKey] = useState(0)

  const filters: BulkFilters = { search, source, status, reach }
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE))

  const load = useCallback((p: number, f: BulkFilters) => {
    startLoad(async () => {
      const r = await getBulkLeads(f, p, PAGE_SIZE)
      setLeads(r.data); setCount(r.count)
    })
  }, [])

  // Filter change → back to page 1 (search is debounced). Page change → reload.
  useEffect(() => {
    if (first.current) { first.current = false; return }
    const t = setTimeout(() => { setPage(1); load(1, { search, source, status, reach }) }, search ? 350 : 0)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, source, status, reach])
  const listRef = useRef<HTMLDivElement>(null)
  const goPage = (p: number) => {
    setPage(p); load(p, { search, source, status, reach })
    if (window.matchMedia('(max-width: 1023px)').matches) listRef.current?.scrollIntoView({ block: 'start' })
  }

  const toggle = (l: BulkLead) => setSelected((prev) => { const m = new Map(prev); if (m.has(l.id)) m.delete(l.id); else m.set(l.id, l); return m })
  const pageAllSelected = leads.length > 0 && leads.every((l) => selected.has(l.id))
  const togglePage = () => setSelected((prev) => {
    const m = new Map(prev)
    if (pageAllSelected) leads.forEach((l) => m.delete(l.id)); else leads.forEach((l) => m.set(l.id, l))
    return m
  })

  const selectAllMatching = async () => {
    setSelectingAll(true)
    try {
      const res = await getBulkLeadsForSelection(filters)
      setSelected(new Map(res.data.map((l) => [l.id, l])))
      if (res.total > res.data.length) toast.info(`Selected the first ${res.data.length} of ${res.total}. Up to ${res.data.length} leads can be messaged at once.`)
    } finally { setSelectingAll(false) }
  }
  const selectedList = [...selected.values()]

  const open = (ls: BulkLead[], channel: MessageChannel) => {
    if (channel === 'sms') { toast.info(SMS_DISABLED_MESSAGE); return }
    if (ls.length > OUTREACH_MAX_LEADS) { toast.error(`Choose at most ${OUTREACH_MAX_LEADS} leads at a time.`); return }
    setComposer({ leads: ls, channel })
  }

  const confirmDelete = async () => {
    if (!deleteTargets) return
    setDeleting(true)
    try {
      const res = await deleteBulkLeads(deleteTargets.map((l) => l.id))
      if ('error' in res) { toast.error(res.error); return }
      toast.success(`Deleted ${res.deleted} lead${res.deleted === 1 ? '' : 's'}`)
      const gone = new Set(deleteTargets.map((l) => l.id))
      setSelected((prev) => { const m = new Map(prev); gone.forEach((id) => m.delete(id)); return m })
      setDeleteTargets(null)
      load(page, filters)
    } finally { setDeleting(false) }
  }
  useEffect(() => {
    if (!deleteTargets) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !deleting) setDeleteTargets(null) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [deleteTargets, deleting])

  const sendBtn = 'inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed'
  const iconBtn = 'inline-flex h-9 w-9 items-center justify-center rounded-lg border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed'
  const select = 'min-h-[44px] w-full appearance-none rounded-lg border border-[#e8ecf2] bg-white pl-3 pr-9 text-sm text-[#0f1d33] outline-none focus:border-[#1e3a5f] cursor-pointer'

  const dateOf = (l: BulkLead) => new Date(l.last_enquiry_at || l.created_at)
  const sourceText = (l: BulkLead) => (l.source_page && l.source_page !== 'contact' ? l.source_page : 'Unassigned')
  const statusOf = (k: string | null) => options.statuses.find((s) => s.key === (k || 'new').toLowerCase())

  const rowActions = (l: BulkLead, labelled = false) => (
    <>
      <button type="button" onClick={() => open([l], 'sms')} title={SMS_DISABLED_MESSAGE} aria-label="SMS is disabled" aria-disabled="true"
        className={labelled ? `${sendBtn} border border-[#e8ecf2] bg-[#f3f5f8] text-[#8a99ad]` : `${iconBtn} border-[#e8ecf2] bg-[#f3f5f8] text-[#8a99ad]`}>
        <Smartphone className="h-4 w-4" />{labelled && 'SMS'}
      </button>
      <button type="button" onClick={() => open([l], 'whatsapp')} disabled={!phoneMatchKey(l.phone)} title="Send WhatsApp" aria-label="Send WhatsApp"
        className={labelled ? `${sendBtn} border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100` : `${iconBtn} border-emerald-200 bg-emerald-50 text-emerald-600 hover:bg-[#25D366] hover:text-white`}>
        <WhatsAppGlyph className="h-4 w-4" />{labelled && 'WhatsApp'}
      </button>
      <button type="button" onClick={() => open([l], 'email')} disabled={!isValidEmail(l.email)} title={realEmail(l.email) ? `Send email to ${realEmail(l.email)}` : 'No email address (WhatsApp only)'} aria-label="Send email"
        className={labelled ? `${sendBtn} border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100` : `${iconBtn} border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-600 hover:text-white`}>
        <Mail className="h-4 w-4" />{labelled && 'Email'}
      </button>
      {canDelete && (
        <button type="button" onClick={() => setDeleteTargets([l])} title="Delete this lead" aria-label={`Delete ${l.name || 'lead'}`}
          className={labelled ? `${sendBtn} border border-red-200 bg-red-50 text-red-700 hover:bg-red-100` : `${iconBtn} border-red-200 bg-red-50 text-red-600 hover:bg-red-600 hover:text-white`}>
          <Trash2 className="h-4 w-4" />{labelled && 'Delete'}
        </button>
      )}
    </>
  )

  const StatusBadge = ({ l }: { l: BulkLead }) => {
    const s = statusOf(l.status)
    return (
      <span className={`inline-block max-w-full truncate rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${s ? `${s.color_bg} ${s.color_text} ${s.color_border || 'border-transparent'}` : 'border-slate-200 bg-slate-50 text-slate-600'}`}>
        {s?.name || l.status || 'New'}
      </span>
    )
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      {composer && <MessageComposer leads={composer.leads} initialChannel={composer.channel} onClose={() => { setComposer(null); setWalletKey((k) => k + 1) }} />}

      <div className="flex flex-col gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl sm:text-2xl font-bold text-[#0f1d33]"><Send className="h-6 w-6 text-[#1e3a5f]" /> Bulk Sender</h1>
          <p className="mt-1 text-sm text-[#5a6a82]">Select one lead, a few, or all of them, and send a WhatsApp message or email. SMS is switched off for now.</p>
        </div>
        <div className="flex w-full flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-start">
          <SmsWalletDisabled />
          <WhatsAppWalletCard canManage={canDelete} />
          <EmailQuotaCard refreshKey={walletKey} />
        </div>
      </div>

      {/* Selection bar */}
      {canSend && (
        <div className={`flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between ${selected.size ? 'sticky -top-2 lg:top-2 z-20 border-[#1e3a5f]/30 bg-[#eef4ff] shadow-md' : 'border-[#e8ecf2] bg-white'}`}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            {selected.size > 0 && <span className="font-semibold text-[#0f1d33]">{selected.size} selected</span>}
            {count > leads.length && (
              <button type="button" onClick={selectAllMatching} disabled={selectingAll} className="inline-flex min-h-[36px] max-lg:min-h-10 items-center gap-1.5 rounded-lg border border-[#1e3a5f]/30 bg-white px-3 text-xs font-semibold text-[#1e3a5f] shadow-xs transition-colors hover:bg-[#eef4ff] cursor-pointer disabled:opacity-60">
                {selectingAll && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Select all {count} matching
              </button>
            )}
            {selected.size > 0 && <button type="button" onClick={() => setSelected(new Map())} className="inline-flex min-h-[36px] max-lg:min-h-10 items-center rounded-lg border border-[#e8ecf2] bg-white px-3 text-xs font-semibold text-[#5a6a82] transition-colors hover:bg-[#f3f5f8] hover:text-[#0f1d33] cursor-pointer">Clear</button>}
          </div>
          <div className={`grid gap-2 sm:flex ${canDelete ? 'grid-cols-2' : 'grid-cols-3'}`}>
            <button type="button" onClick={() => open(selectedList, 'sms')} title={SMS_DISABLED_MESSAGE} aria-disabled="true" className={`${sendBtn} justify-center border border-[#e8ecf2] bg-[#f3f5f8] text-[#8a99ad]`}><Smartphone className="h-4 w-4" /> SMS</button>
            <button type="button" disabled={!selected.size} onClick={() => open(selectedList, 'whatsapp')} className={`${sendBtn} justify-center bg-[#1ea952] text-white hover:bg-[#178a43]`}><WhatsAppGlyph className="h-4 w-4" /> WhatsApp</button>
            <button type="button" disabled={!selected.size} onClick={() => open(selectedList, 'email')} className={`${sendBtn} justify-center bg-indigo-600 text-white hover:bg-indigo-700`}><Mail className="h-4 w-4" /> Email</button>
            {canDelete && (
              <button type="button" disabled={!selected.size} onClick={() => setDeleteTargets(selectedList)} className={`${sendBtn} justify-center border border-red-200 bg-white text-red-700 hover:bg-red-50`}><Trash2 className="h-4 w-4" /> Delete</button>
            )}
          </div>
        </div>
      )}

      {/* Pagination (top) */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-[#5a6a82]">
        <span>{count} lead{count === 1 ? '' : 's'}</span>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => goPage(Math.max(1, page - 1))} disabled={page <= 1 || loading} className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#e8ecf2] bg-white disabled:opacity-40 cursor-pointer" aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></button>
          <span className="min-w-[90px] text-center">Page {page} of {pages}</span>
          <button type="button" onClick={() => goPage(Math.min(pages, page + 1))} disabled={page >= pages || loading} className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#e8ecf2] bg-white disabled:opacity-40 cursor-pointer" aria-label="Next page"><ChevronRight className="h-4 w-4" /></button>
        </div>
      </div>

      <div ref={listRef} className="relative scroll-mt-20 rounded-xl border border-[#e8ecf2] bg-white shadow-xs">
        {loading && <div className="absolute inset-x-0 top-0 z-20 h-0.5 animate-pulse rounded-t-xl bg-[#1e3a5f]" />}
        {/* Search + filters live in the table section */}
      <div className="grid grid-cols-2 gap-2 border-b border-[#e8ecf2] p-3 lg:flex lg:items-center lg:gap-3 lg:p-4">
        <label className="relative col-span-2 block lg:min-w-0 lg:flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8a99ad]" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, phone, email or project"
            className="min-h-[44px] w-full rounded-lg border border-[#e8ecf2] bg-white pl-9 pr-9 text-sm text-[#0f1d33] outline-none focus:border-[#1e3a5f]" aria-label="Search leads" />
          {search && <button type="button" onClick={() => setSearch('')} className="absolute right-1 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-[#8a99ad] hover:text-[#0f1d33] cursor-pointer" aria-label="Clear search"><X className="h-4 w-4" /></button>}
        </label>
        <CrmSelect className="min-w-0 lg:w-44 lg:shrink-0" value={source} onChange={setSource} ariaLabel="Filter by source"
          options={[{ value: 'all', label: 'All sources' }, ...options.sources.map((x) => ({ value: x.key, label: x.name }))]} />
        <CrmSelect className="min-w-0 lg:w-44 lg:shrink-0" value={status} onChange={setStatus} ariaLabel="Filter by status"
          options={[{ value: 'all', label: 'All statuses' }, ...options.statuses.map((x) => ({ value: x.key, label: x.name }))]} />
        <CrmMultiSelect className="col-span-2 lg:w-56 lg:shrink-0" values={reach} onChange={(v) => setReach(v as ReachKind[])} placeholder="Any contact" ariaLabel="Filter by contact: has email, mobile for SMS, or WhatsApp"
          options={[
            { value: 'email', label: 'Has email', hint: 'A real email address' },
            { value: 'sms', label: 'Has mobile (SMS)', hint: '10-digit mobile number' },
            { value: 'whatsapp', label: 'Has WhatsApp', hint: 'Mobile number for WhatsApp' },
          ]} />
      </div>

        {/* Desktop: fixed-height area (about 10 leads) that scrolls inside, header stays put. Phones and tablets scroll the page. */}
        <div className="rounded-b-xl lg:max-h-[560px] lg:overflow-y-auto lg:overscroll-contain" style={{ scrollbarWidth: 'thin', scrollbarColor: '#94a3b8 #f1f5f9' }}>
        {/* Wide screens: table that fits (fixed layout, no sideways scrolling) */}
        <table className="hidden w-full table-fixed text-left text-sm xl:table">
          <thead className="sticky top-0 z-10 border-b border-[#e8ecf2] bg-[#f3f5f8] text-xs font-semibold uppercase text-[#1e3a5f] shadow-[0_1px_0_#e8ecf2]">
            <tr>
              {canSend && (
                <th className="w-11 px-3 py-3">
                  <input type="checkbox" checked={pageAllSelected} onChange={togglePage} className="h-4 w-4 rounded border-[#cbd5e1] cursor-pointer" aria-label="Select all on this page" />
                </th>
              )}
              <th className="w-16 px-3 py-3">Sr. No</th>
              <th className="px-3 py-3">Name</th>
              <th className="w-[28%] px-3 py-3">Email / Mobile</th>
              <th className="w-[170px] px-3 py-3">Source / Status</th>
              {canSend && <th className={`${canDelete ? 'w-[196px]' : 'w-[148px]'} px-3 py-3 text-right`}>Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#e8ecf2]">
            {leads.length === 0 ? (
              <tr><td colSpan={7} className="px-6 py-12 text-center text-[#5a6a82]">No leads match these filters.</td></tr>
            ) : leads.map((l, i) => (
              <tr key={l.id} className={`align-middle transition-colors ${selected.has(l.id) ? 'bg-[#f4f8ff]' : 'hover:bg-[#f8fafc]'}`}>
                {canSend && (
                  <td className="px-3 py-2.5">
                    <input type="checkbox" checked={selected.has(l.id)} onChange={() => toggle(l)} className="h-4 w-4 rounded border-[#cbd5e1] cursor-pointer" aria-label={`Select ${l.name || 'lead'}`} />
                  </td>
                )}
                <td className="px-3 py-2.5 text-[#5a6a82]">{(page - 1) * PAGE_SIZE + i + 1}</td>
                <td className="px-3 py-2.5">
                  <div className="truncate font-semibold text-[#0f1d33]" title={l.name || ''}>{l.name || '-'}</div>
                  {(Number(l.enquiry_count) || 1) > 1 && <div className="text-[11px] font-semibold text-violet-700">Enquired {l.enquiry_count}×</div>}
                </td>
                <td className="px-3 py-2.5">
                  <div className="truncate text-[#0f1d33]" title={realEmail(l.email)}>{realEmail(l.email) || 'No email'}</div>
                  <div className="truncate text-xs text-[#8a99ad]">{l.phone || '-'}</div>
                </td>
                <td className="px-3 py-2.5">
                  <div className="mb-1"><StatusBadge l={l} /></div>
                  <span className="inline-block max-w-full truncate rounded-full bg-[#f3f5f8] px-2.5 py-0.5 text-[11px] font-medium text-[#1e3a5f]">{sourceText(l)}</span>
                </td>
                {canSend && <td className="px-3 py-2.5"><div className="flex justify-end gap-1.5">{rowActions(l)}</div></td>}
              </tr>
            ))}
          </tbody>
        </table>

        {/* Phones and tablets: cards */}
        <div className="divide-y divide-[#e8ecf2] xl:hidden">
          {canSend && leads.length > 0 && (
            <label className="flex min-h-[44px] items-center gap-3 bg-[#f8fafc] px-4 text-sm font-semibold text-[#1e3a5f]">
              <input type="checkbox" checked={pageAllSelected} onChange={togglePage} className="h-5 w-5 rounded border-[#cbd5e1]" /> Select all on this page
            </label>
          )}
          {leads.length === 0 ? (
            <p className="p-8 text-center text-sm text-[#5a6a82]">No leads match these filters.</p>
          ) : leads.map((l, i) => (
            <div key={l.id} className={`flex gap-3 p-4 ${selected.has(l.id) ? 'bg-[#f4f8ff]' : ''}`}>
              {canSend && <label className="crm-tap -m-2.5 -mt-2 shrink-0 self-start"><input type="checkbox" checked={selected.has(l.id)} onChange={() => toggle(l)} className="h-5 w-5 shrink-0 rounded border-[#cbd5e1]" aria-label={`Select ${l.name || 'lead'}`} /></label>}
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="break-words font-semibold text-[#0f1d33]">{l.name || '-'}</div>
                    <div className="text-xs text-[#8a99ad]">#{(page - 1) * PAGE_SIZE + i + 1} · {dateOf(l).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short' })}{(Number(l.enquiry_count) || 1) > 1 ? ` · Enquired ${l.enquiry_count}×` : ''}</div>
                  </div>
                  <span className="max-w-[45%] shrink-0"><StatusBadge l={l} /></span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
                  <span className="inline-flex max-w-full items-center gap-1 text-[#0f1d33]"><Mail className="h-3.5 w-3.5 shrink-0 text-[#8a99ad]" /> <span className="truncate">{realEmail(l.email) || 'No email'}</span></span>
                  <span className="inline-flex items-center gap-1 text-xs text-[#5a6a82]"><Phone className="h-3.5 w-3.5 text-[#8a99ad]" /> {l.phone || '-'}</span>
                  <span className="rounded-lg bg-[#f3f5f8] px-2 py-0.5 text-[11px] font-medium text-[#1e3a5f]">{sourceText(l)}</span>
                </div>
                {canSend && <div className="mt-2.5 grid grid-cols-2 gap-2 [&>button]:justify-center sm:flex">{rowActions(l, true)}</div>}
              </div>
            </div>
          ))}
        </div>
        </div>
      </div>

      {/* Pagination */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-[#5a6a82]">
        <span>{count} lead{count === 1 ? '' : 's'}</span>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => goPage(Math.max(1, page - 1))} disabled={page <= 1 || loading} className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#e8ecf2] bg-white disabled:opacity-40 cursor-pointer" aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></button>
          <span className="min-w-[90px] text-center">Page {page} of {pages}</span>
          <button type="button" onClick={() => goPage(Math.min(pages, page + 1))} disabled={page >= pages || loading} className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#e8ecf2] bg-white disabled:opacity-40 cursor-pointer" aria-label="Next page"><ChevronRight className="h-4 w-4" /></button>
        </div>
      </div>

      {deleteTargets && (
        <div role="dialog" aria-modal="true" aria-labelledby="bulk-delete-title" className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f1d33]/50 p-4"
          onClick={(e) => { if (e.target === e.currentTarget && !deleting) setDeleteTargets(null) }}>
          <BackCloses onBack={() => { if (!deleting) setDeleteTargets(null) }} />
          <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600"><Trash2 className="h-5 w-5" /></span>
              <div className="min-w-0">
                <h2 id="bulk-delete-title" className="text-lg font-bold text-[#0f1d33]">Delete {deleteTargets.length === 1 ? 'this lead' : `${deleteTargets.length} leads`}?</h2>
                <p className="mt-1 text-sm text-[#5a6a82]">This permanently removes {deleteTargets.length === 1 ? 'the lead' : 'these leads'} and their history (messages, emails, follow-ups) from the CRM. It can&apos;t be undone.</p>
              </div>
            </div>
            <ul className="mt-3 max-h-40 space-y-1 overflow-y-auto rounded-lg border border-[#e8ecf2] bg-[#f8fafc] p-2 text-sm">
              {deleteTargets.slice(0, 8).map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-[#0f1d33]">{l.name || '-'}</span>
                  <span className="shrink-0 text-xs text-[#5a6a82]">{l.phone || realEmail(l.email) || ''}</span>
                </li>
              ))}
              {deleteTargets.length > 8 && <li className="text-xs text-[#5a6a82]">and {deleteTargets.length - 8} more</li>}
            </ul>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setDeleteTargets(null)} disabled={deleting} className="min-h-[44px] rounded-lg border border-[#e8ecf2] bg-white text-sm font-semibold text-[#0f1d33] hover:bg-[#f3f5f8] cursor-pointer disabled:opacity-60">Cancel</button>
              <button type="button" onClick={confirmDelete} disabled={deleting} className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-red-600 text-sm font-semibold text-white hover:bg-red-700 cursor-pointer disabled:opacity-60">
                {deleting && <Loader2 className="h-4 w-4 animate-spin" />} Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
