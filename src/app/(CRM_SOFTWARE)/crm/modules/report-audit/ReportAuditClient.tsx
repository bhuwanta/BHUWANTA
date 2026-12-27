'use client'

import { useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AlertTriangle, ArrowLeft, Check, CheckCheck, ChevronLeft, ChevronRight, Clock, Eye, RefreshCw, Send, X, XCircle } from 'lucide-react'
import CrmSelect from '@/components/ui/CrmSelect'
import { ALL_WA_REPORT_SLOTS, extractTenDigitWaPhone } from '@/lib/phone-input'
import { isLate, istDate, REPORT_LOG_DAYS, reportTotals, slotLabel, type EarlierDay, type ReportLogRow } from '@/lib/whatsapp/report-audit'

const PAGE_SIZE = 50
const field = 'min-h-[44px] rounded-lg border border-[#e8ecf2] bg-white px-3 text-base sm:text-sm text-[#0f1d33] outline-none focus:border-[#1e3a5f]'

const fmtDate = (date: string) => new Date(`${date}T00:00:00+05:30`).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })
const fmtTime = (at: string | null, reportDate: string) => {
  if (!at) return '–'
  const d = new Date(at)
  const time = d.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase()
  // Phones that were off can receive it on a later day
  return istDate(d) === reportDate ? time : `${d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short' })}, ${time}`
}
const fmtPhone = (phone: string) => { const p = extractTenDigitWaPhone(phone); return p.length === 10 ? `${p.slice(0, 5)} ${p.slice(5)}` : `+${phone}` }
const leadsText = (r: ReportLogRow) => (r.today_leads == null ? `${r.slot_leads}` : `${r.slot_leads} (today ${r.today_leads})`)

const STATUS = {
  read: { label: 'Read', icon: Eye, className: 'bg-blue-50 text-blue-700 border-blue-200' },
  delivered: { label: 'Delivered', icon: CheckCheck, className: 'bg-green-50 text-green-700 border-green-200' },
  sent: { label: 'Sent', icon: Check, className: 'bg-[#f3f5f8] text-[#1e3a5f] border-[#d5dbe5]' },
  late: { label: 'Not delivered yet', icon: Clock, className: 'bg-amber-50 text-amber-800 border-amber-200' },
  failed: { label: 'Failed', icon: XCircle, className: 'bg-red-50 text-red-700 border-red-200' },
  pending: { label: 'Not confirmed', icon: Clock, className: 'bg-amber-50 text-amber-800 border-amber-200' },
} as const

function StatusBadge({ row, now }: { row: ReportLogRow; now: number }) {
  const { label, icon: Icon, className } = STATUS[isLate(row, now) ? 'late' : row.status]
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold ${className}`}><Icon className="h-3.5 w-3.5" /> {label}</span>
}

const problem = (r: ReportLogRow, now: number) =>
  r.status === 'failed' ? r.error || 'WhatsApp could not deliver this message'
    : r.status === 'pending' ? 'No answer was saved for this send'
      : isLate(r, now) ? 'Phone may be off or without internet' : ''

const TestTag = () => <span className="rounded bg-[#f3f5f8] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#5a6a82]">Test</span>

export default function ReportAuditClient({ rows, loadFailed, missed, earlier, now }: {
  rows: ReportLogRow[]
  loadFailed: boolean
  missed: { date: string; slot: string }[]
  /** null = WhatsApp's totals could not be loaded */
  earlier: EarlierDay[] | null
  now: number
}) {
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [person, setPerson] = useState('')
  const [slot, setSlot] = useState('')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const change = (set: (v: string) => void) => (v: string) => { set(v); setPage(1) }

  const today = istDate(new Date(now))
  const oldest = istDate(new Date(now - REPORT_LOG_DAYS * 86400000))
  const people = useMemo(() => {
    const byPhone = new Map<string, string>()
    // Rows are newest first: keep each person's latest name
    for (const r of rows) if (!byPhone.get(r.phone_number)) byPhone.set(r.phone_number, r.recipient_name || '')
    return [...byPhone].map(([value, name]) => ({ value, label: name || fmtPhone(value) })).sort((a, b) => a.label.localeCompare(b.label))
  }, [rows])

  const filtered = useMemo(() => rows.filter((r) =>
    (!from || r.report_date >= from) && (!to || r.report_date <= to) && (!person || r.phone_number === person) && (!slot || r.slot_code === slot)
    && (!status || (status === 'late' ? isLate(r, now) : r.status === status))), [rows, from, to, person, slot, status, now])
  const totals = useMemo(() => reportTotals(filtered), [filtered])
  const filtersOn = !!(from || to || person || slot || status)
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const current = Math.min(page, pages)
  const visible = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)

  const select = `${field} flex w-full cursor-pointer items-center justify-between gap-2 text-left`

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <Link href="/crm/modules" className="-ml-1 inline-flex min-h-[40px] items-center gap-1.5 px-1 text-sm font-semibold text-[#5a6a82] hover:text-[#0f1d33]"><ArrowLeft className="h-4 w-4" /> Modules</Link>
          <h1 className="text-2xl font-bold text-[#0f1d33]">Audit Log of Reports</h1>
          <p className="text-sm text-[#5a6a82]">WhatsApp leads reports from the last {REPORT_LOG_DAYS} days: who was sent each one, and whether it arrived.</p>
        </div>
        <button onClick={() => startRefresh(() => router.refresh())} disabled={refreshing} className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#e8ecf2] bg-white px-4 text-sm font-semibold text-[#0f1d33] hover:bg-[#f3f5f8] disabled:opacity-60">
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {loadFailed && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">The audit log could not be loaded fully. Please refresh.</div>}

      {missed.length > 0 && (
        <details className="rounded-xl border border-red-200 bg-red-50 text-sm text-red-800">
          <summary className="flex min-h-[44px] cursor-pointer items-center gap-2 px-4 py-2 font-semibold"><AlertTriangle className="h-4 w-4 shrink-0" /> Report did not run {missed.length} {missed.length === 1 ? 'time' : 'times'}. Nobody was sent a report.</summary>
          <ul className="flex max-h-48 flex-wrap gap-2 overflow-y-auto px-4 pb-4">
            {missed.map((m) => <li key={`${m.date}-${m.slot}`} className="rounded-full border border-red-200 bg-white px-3 py-1 text-xs font-medium">{fmtDate(m.date)}, {slotLabel(m.slot)}</li>)}
          </ul>
        </details>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {[
          { icon: Send, label: 'Sent', value: totals.sent },
          { icon: CheckCheck, label: 'Delivered', value: totals.delivered },
          { icon: Eye, label: 'Read', value: totals.read },
          { icon: XCircle, label: 'Failed', value: totals.failed },
        ].map(({ icon: Icon, label, value }) => (
          <div key={label} className="rounded-xl border border-[#e8ecf2] bg-white p-4 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#5a6a82]"><Icon className="h-4 w-4 text-[#c4a55a]" /> {label}</div>
            <p className="mt-2 text-xl font-bold text-[#0f1d33]">{value.toLocaleString('en-IN')}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-3 rounded-xl border border-[#e8ecf2] bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1.2fr_1fr_1.2fr_auto] lg:items-end">
        <label className="grid min-w-0 gap-1 text-xs font-semibold text-[#5a6a82]">From
          <input type="date" value={from} min={oldest} max={to || today} onChange={(e) => change(setFrom)(e.target.value)} className={`${field} w-full min-w-0 font-normal`} />
        </label>
        <label className="grid min-w-0 gap-1 text-xs font-semibold text-[#5a6a82]">To
          <input type="date" value={to} min={from || oldest} max={today} onChange={(e) => change(setTo)(e.target.value)} className={`${field} w-full min-w-0 font-normal`} />
        </label>
        <div className="grid min-w-0 gap-1 text-xs font-semibold text-[#5a6a82]">Person
          <CrmSelect value={person} onChange={change(setPerson)} ariaLabel="Person" options={[{ value: '', label: 'Everyone' }, ...people]} buttonClassName={`${select} font-normal`} />
        </div>
        <div className="grid min-w-0 gap-1 text-xs font-semibold text-[#5a6a82]">Report
          <CrmSelect value={slot} onChange={change(setSlot)} ariaLabel="Report time" options={[{ value: '', label: 'All times' }, ...ALL_WA_REPORT_SLOTS.map((s) => ({ value: s, label: slotLabel(s) }))]} buttonClassName={`${select} font-normal`} />
        </div>
        <div className="grid min-w-0 gap-1 text-xs font-semibold text-[#5a6a82]">Status
          <CrmSelect value={status} onChange={change(setStatus)} ariaLabel="Status"
            options={[{ value: '', label: 'All' }, ...(['read', 'delivered', 'sent', 'late', 'failed', 'pending'] as const).map((s) => ({ value: s, label: STATUS[s].label }))]} buttonClassName={`${select} font-normal`} />
        </div>
        {filtersOn && (
          <button onClick={() => { setFrom(''); setTo(''); setPerson(''); setSlot(''); setStatus(''); setPage(1) }} className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-lg px-3 text-sm font-semibold text-[#5a6a82] hover:bg-[#f3f5f8]"><X className="h-4 w-4" /> Clear</button>
        )}
      </div>

      {!visible.length ? (
        <div className="rounded-xl border border-dashed border-[#d5dbe5] bg-white p-8 text-center text-sm text-[#5a6a82] sm:p-12">
          {rows.length ? 'No reports match these filters.' : 'No reports logged yet. The next scheduled report will appear here.'}
        </div>
      ) : (
        <div>
          {/* Desktop: table */}
          <div className="hidden overflow-x-auto rounded-xl border border-[#e8ecf2] bg-white shadow-sm lg:block">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#f7f8fa] text-xs uppercase tracking-wide text-[#5a6a82]">
                <tr>{['Date', 'Report', 'Person', 'Leads in report', 'Status', 'Sent', 'Delivered', 'Read', 'Problem'].map((h) => <th key={h} scope="col" className="px-4 py-3 font-semibold">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-[#eef1f5]">
                {visible.map((r) => (
                  <tr key={r.id} className="align-middle hover:bg-[#fafbfc]">
                    <td className="whitespace-nowrap px-4 py-3 text-[#0f1d33]">{fmtDate(r.report_date)}</td>
                    <td className="whitespace-nowrap px-4 py-3 font-semibold text-[#0f1d33]"><span className="inline-flex items-center gap-2">{slotLabel(r.slot_code)} {r.is_test && <TestTag />}</span></td>
                    <td className="px-4 py-3"><div className="font-semibold text-[#0f1d33]">{r.recipient_name || 'No name'}</div><div className="whitespace-nowrap text-xs text-[#5a6a82]">{fmtPhone(r.phone_number)}</div></td>
                    <td className="whitespace-nowrap px-4 py-3 text-[#5a6a82]">{leadsText(r)}</td>
                    <td className="px-4 py-3"><StatusBadge row={r} now={now} /></td>
                    {[r.sent_at, r.delivered_at, r.read_at].map((at, i) => <td key={i} className="whitespace-nowrap px-4 py-3 text-[#5a6a82]">{fmtTime(at, r.report_date)}</td>)}
                    <td className="min-w-[140px] max-w-[240px] px-4 py-3 text-xs text-[#5a6a82] [overflow-wrap:anywhere]">{problem(r, now) || '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Phone / tablet: cards */}
          <div className="grid gap-3 md:grid-cols-2 lg:hidden">
            {visible.map((r) => (
              <div key={r.id} className="min-w-0 rounded-xl border border-[#e8ecf2] bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[#0f1d33]">{r.recipient_name || 'No name'}</p>
                    <p className="text-xs text-[#5a6a82]">{fmtPhone(r.phone_number)}</p>
                  </div>
                  <StatusBadge row={r} now={now} />
                </div>
                <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-[#0f1d33]"><span><strong>{slotLabel(r.slot_code)}</strong> report, {fmtDate(r.report_date)}</span> {r.is_test && <TestTag />}</p>
                <p className="text-xs text-[#5a6a82]">Leads in report: {leadsText(r)}</p>
                <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-[#eef1f5] pt-3 text-xs">
                  {([['Sent', r.sent_at], ['Delivered', r.delivered_at], ['Read', r.read_at]] as const).map(([label, at]) => (
                    <div key={label}><dt className="text-[#5a6a82]">{label}</dt><dd className="font-semibold text-[#0f1d33]">{fmtTime(at, r.report_date)}</dd></div>
                  ))}
                </dl>
                {problem(r, now) && <p className="mt-2 text-xs text-[#5a6a82] [overflow-wrap:anywhere]">{problem(r, now)}</p>}
              </div>
            ))}
          </div>

          <div className="mt-4 flex items-center justify-between gap-3 text-sm text-[#5a6a82]">
            <p>{((current - 1) * PAGE_SIZE + 1).toLocaleString('en-IN')} to {((current - 1) * PAGE_SIZE + visible.length).toLocaleString('en-IN')} of {filtered.length.toLocaleString('en-IN')}</p>
            {pages > 1 && (
              <div className="flex items-center gap-2">
                {([[-1, 'Previous page', ChevronLeft], [1, 'Next page', ChevronRight]] as const).map(([step, label, Icon]) => (
                  <button key={label} aria-label={label} onClick={() => setPage(current + step)} disabled={current + step < 1 || current + step > pages}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[#e8ecf2] bg-white text-[#0f1d33] hover:bg-[#f3f5f8] disabled:opacity-40"><Icon className="h-4 w-4" /></button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <p className="text-xs text-[#5a6a82]">Test sends are not counted in the totals. Someone who has turned off read receipts in WhatsApp stays at Delivered even after reading.</p>

      {earlier === null ? (
        <p className="rounded-lg border border-[#e8ecf2] bg-white p-3 text-sm text-[#5a6a82]">WhatsApp’s totals for earlier days could not be loaded right now.</p>
      ) : earlier.length > 0 && (
        <section className="space-y-3">
          <div>
            <h2 className="text-lg font-bold text-[#0f1d33]">Earlier totals</h2>
            <p className="text-sm text-[#5a6a82]">Before this log started, WhatsApp kept only counts, so the person was not recorded. Each box shows delivered / sent, and red means some did not arrive in that half hour. One that arrives late is counted in a later box. Test and chat messages sent at the same time can be included.</p>
          </div>
          <div className="max-h-[70dvh] overflow-auto overscroll-contain rounded-xl border border-[#e8ecf2] bg-white shadow-sm">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="sticky top-0 bg-[#f7f8fa] text-xs text-[#5a6a82]">
                <tr><th scope="col" className="px-2 py-3 font-semibold sm:px-4">Date</th>{ALL_WA_REPORT_SLOTS.map((s) => <th key={s} scope="col" className="whitespace-nowrap px-1 py-3 text-center text-[11px] font-semibold sm:px-4 sm:text-xs">{slotLabel(s)}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-[#eef1f5]">
                {earlier.map((d) => (
                  <tr key={d.date}>
                    <th scope="row" className="whitespace-nowrap px-2 py-2.5 font-medium text-[#0f1d33] sm:px-4">{fmtDate(d.date).replace(/ \d{4}$/, '')}</th>
                    {ALL_WA_REPORT_SLOTS.map((s) => {
                      const t = d.slots[s]
                      return <td key={s} className={`whitespace-nowrap px-1 py-2.5 text-center sm:px-4 ${t && t.delivered < t.sent ? 'font-bold text-red-700' : 'text-[#5a6a82]'}`}>{t ? `${t.delivered} / ${t.sent}` : '–'}</td>
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}
