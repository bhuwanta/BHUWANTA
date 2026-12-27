'use client'

import { useMemo, useState } from 'react'
import { Download, FileSpreadsheet, Loader2, Plus, Search, IndianRupee, ReceiptText, CalendarDays, ChevronDown, Trash2, X } from 'lucide-react'
import type { ReceiptRow } from '@/lib/receipt/saved'
import { PAYMENT_MODES, PAYMENT_TOWARDS, formatAmount } from '@/lib/receipt/format'
import CrmSelect from '@/components/ui/CrmSelect'
import { deleteReceipts, downloadReceiptPdf } from './actions'

const inr = (n: number) => `₹ ${formatAmount(n)}`
const fmtDate = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00+05:30`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
const invDate = (r: ReceiptRow) => (r.invoice_date ?? r.created_at).slice(0, 10)
const field = 'rounded-lg border border-[#e8ecf2] bg-white px-3 py-2 text-sm text-[#0f1d33] focus:border-[#c4a55a] focus:outline-none focus:ring-1 focus:ring-[#c4a55a]'


/** CSV cell: quoted, and formula-looking text neutralised so Excel won't execute it. */
const csvCell = (v: unknown) => {
  let s = String(v ?? '')
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return `"${s.replace(/"/g, '""')}"`
}

export default function ReceiptsClient({ rows: initialRows, canDelete }: { rows: ReceiptRow[]; canDelete: boolean }) {
  const [rows, setRows] = useState(initialRows)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [deleting, setDeleting] = useState(false)
  const [q, setQ] = useState('')
  const [mode, setMode] = useState('')
  const [towards, setTowards] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return rows.filter((r) => {
      const d = invDate(r)
      if (mode && r.payment_mode !== mode) return false
      if (towards && r.payment_towards !== towards) return false
      if (from && d < from) return false
      if (to && d > to) return false
      if (!needle) return true
      return [r.receipt_no, r.first_name, r.surname, `${r.first_name} ${r.surname}`, r.mobile, r.email, r.project_name, r.plot_no, r.location, r.transaction_ref]
        .some((v) => String(v ?? '').toLowerCase().includes(needle))
    })
  }, [rows, q, mode, towards, from, to])

  const total = filtered.reduce((s, r) => s + Number(r.amount), 0)
  const thisMonth = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7)
  const monthTotal = rows.filter((r) => invDate(r).startsWith(thisMonth)).reduce((s, r) => s + Number(r.amount), 0)
  const filtersOn = q || mode || towards || from || to

  // Only rows still visible count as selected, so a filter never hides what gets deleted.
  const visibleSelected = filtered.filter((r) => selected.has(r.receipt_no))
  const allVisibleSelected = filtered.length > 0 && visibleSelected.length === filtered.length
  function toggle(no: string) {
    setSelected((s) => { const n = new Set(s); if (n.has(no)) n.delete(no); else n.add(no); return n })
  }
  function toggleAll() {
    setSelected(allVisibleSelected ? new Set() : new Set(filtered.map((r) => r.receipt_no)))
  }
  async function removeSelected() {
    const nos = visibleSelected.map((r) => r.receipt_no)
    if (!nos.length || deleting) return
    if (!window.confirm(`Permanently delete ${nos.length} receipt${nos.length > 1 ? 's' : ''}? This cannot be undone.\n\n${nos.slice(0, 10).join('\n')}${nos.length > 10 ? `\n…and ${nos.length - 10} more` : ''}`)) return
    setDeleting(true)
    setError(null)
    try {
      const res = await deleteReceipts(nos)
      if (!res.ok) { setError(res.error); return }
      const gone = new Set(res.deleted)
      setRows((rs) => rs.filter((r) => !gone.has(r.receipt_no)))
      setSelected(new Set())
    } catch {
      setError('Could not delete. Please try again.')
    } finally {
      setDeleting(false)
    }
  }

  async function download(no: string) {
    if (busy) return
    setBusy(no)
    setError(null)
    try {
      const res = await downloadReceiptPdf(no)
      if (!res.ok) { setError(res.error); return }
      const bytes = Uint8Array.from(atob(res.pdfBase64), (c) => c.charCodeAt(0))
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
      const a = document.createElement('a')
      a.href = url
      a.download = res.fileName
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch {
      setError('Could not download the PDF. Please try again.')
    } finally {
      setBusy(null)
    }
  }

  function exportCsv() {
    const head = ['Invoice No', 'Invoice Date', 'First Name', 'Surname', 'Mobile', 'Email', 'Address', 'Location', 'Project', 'Plot No', 'Plot Area', 'Amount', 'Payment Towards', 'Payment Mode', 'Transaction / Cheque No', 'Notes', 'Email', 'WhatsApp', 'Created At']
    const body = filtered.map((r) => [r.receipt_no, invDate(r), r.first_name, r.surname, r.mobile, r.email, r.address, r.location, r.project_name, r.plot_no, r.plot_size, Number(r.amount).toFixed(2), r.payment_towards, r.payment_mode, r.transaction_ref, r.notes, r.email_status, r.whatsapp_status, r.created_at])
    const csv = '﻿' + [head, ...body].map((row) => row.map(csvCell).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `bhuwanta-receipts-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const DownloadBtn = ({ no }: { no: string }) => (
    <button onClick={() => download(no)} disabled={!!busy} title="Download PDF"
      className="inline-flex items-center gap-1.5 rounded-lg border border-[#e8ecf2] bg-white px-3 py-1.5 max-lg:min-h-10 max-lg:px-4 text-xs font-semibold text-[#0f1d33] hover:border-[#c4a55a] hover:text-[#b08d3e] disabled:opacity-50">
      {busy === no ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} PDF
    </button>
  )

  return (
    <div className="space-y-4 sm:space-y-6 lg:p-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[#0f1d33]">Receipts</h1>
          <p className="text-sm text-[#5a6a82]">Every payment invoice generated from bhuwanta.com/receipt.</p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <button onClick={exportCsv} disabled={!filtered.length} className="inline-flex items-center justify-center gap-2 max-lg:min-h-11 rounded-lg border border-[#e8ecf2] bg-white px-4 py-2 text-sm font-semibold text-[#0f1d33] hover:bg-[#f3f5f8] disabled:opacity-50">
            <FileSpreadsheet className="h-4 w-4" /> Export CSV
          </button>
          <a href="/receipt" target="_blank" rel="noopener" className="gradient-gold inline-flex items-center justify-center gap-2 max-lg:min-h-11 rounded-lg px-4 py-2 text-sm font-semibold text-white shadow-sm">
            <Plus className="h-4 w-4" /> New invoice
          </a>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-3 sm:gap-4">
        {[
          { icon: ReceiptText, label: filtersOn ? 'Receipts (filtered)' : 'Total receipts', value: filtered.length.toLocaleString('en-IN') },
          { icon: IndianRupee, label: filtersOn ? 'Amount (filtered)' : 'Total amount', value: inr(total) },
          { icon: CalendarDays, label: 'This month', value: inr(monthTotal) },
        ].map(({ icon: Icon, label, value }) => (
          <div key={label} className="flex items-center justify-between gap-3 rounded-xl border border-[#e8ecf2] bg-white px-4 py-3 shadow-sm sm:block sm:p-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#5a6a82]"><Icon className="h-4 w-4 text-[#c4a55a]" /> {label}</div>
            <p className="truncate text-lg font-bold sm:mt-2 sm:text-xl text-[#0f1d33]">{value}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#e8ecf2] bg-white p-3 shadow-sm sm:p-4 lg:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto]">
        <label className="relative col-span-2 lg:col-span-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5a6a82]" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, invoice no., mobile, email, project, plot…" className={`${field} w-full pl-9`} aria-label="Search receipts" />
        </label>
        <CrmSelect value={towards} onChange={setTowards} ariaLabel="Payment towards"
          options={[{ value: '', label: 'All payment types' }, ...PAYMENT_TOWARDS.map((t) => ({ value: t, label: t }))]}
          buttonClassName={`${field} flex w-full cursor-pointer items-center justify-between gap-2 text-left`} />
        <CrmSelect value={mode} onChange={setMode} ariaLabel="Payment mode"
          options={[{ value: '', label: 'All modes' }, ...PAYMENT_MODES.map((m) => ({ value: m, label: m }))]}
          buttonClassName={`${field} flex w-full cursor-pointer items-center justify-between gap-2 text-left`} />
        <label className="min-w-0 text-xs font-semibold text-[#5a6a82]"><span className="mb-1 block lg:hidden">From</span><input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={`${field} w-full font-normal`} aria-label="From date" title="From date" /></label>
        <label className="min-w-0 text-xs font-semibold text-[#5a6a82]"><span className="mb-1 block lg:hidden">To</span><input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={`${field} w-full font-normal`} aria-label="To date" title="To date" /></label>
        {filtersOn ? (
          <button onClick={() => { setQ(''); setMode(''); setTowards(''); setFrom(''); setTo('') }} className="inline-flex items-center justify-center gap-1 max-lg:col-span-2 max-lg:min-h-10 max-lg:border max-lg:border-[#e8ecf2] rounded-lg px-3 py-2 text-sm font-semibold text-[#5a6a82] hover:bg-[#f3f5f8]">
            <X className="h-4 w-4" /> Clear
          </button>
        ) : <span className="hidden lg:block" />}
      </div>

      {error && <div className="rounded-lg bg-red-50 p-3 text-sm text-red-600">{error}</div>}

      {canDelete && visibleSelected.length > 0 && (
        <div className="sticky -top-2 lg:top-2 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 shadow-sm">
          <p className="text-sm font-semibold text-[#0f1d33]">{visibleSelected.length} selected</p>
          <div className="flex gap-2">
            <button onClick={() => setSelected(new Set())} className="rounded-lg px-3 py-2 text-sm font-semibold text-[#5a6a82] hover:bg-white">Clear</button>
            <button onClick={removeSelected} disabled={deleting} className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-red-700 disabled:opacity-60">
              {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Delete
            </button>
          </div>
        </div>
      )}

      {!filtered.length ? (
        <div className="rounded-xl border border-dashed border-[#d5dbe5] bg-white p-12 text-center text-sm text-[#5a6a82]">
          {rows.length ? 'No receipts match these filters.' : 'No receipts yet. Invoices generated at bhuwanta.com/receipt will appear here.'}
        </div>
      ) : (
        <>
          {/* Desktop: table */}
          <div className="hidden overflow-x-auto rounded-xl border border-[#e8ecf2] bg-white shadow-sm lg:block">
            <table className="w-full min-w-[900px] whitespace-nowrap text-left text-sm">
              <thead className="bg-[#f7f8fa] text-xs uppercase tracking-wide text-[#5a6a82]">
                <tr>
                  {canDelete && (
                    <th className="w-10 px-4 py-3">
                      <input type="checkbox" checked={allVisibleSelected} onChange={toggleAll} aria-label="Select all" className="h-4 w-4 cursor-pointer accent-[#c4a55a]" />
                    </th>
                  )}
                  {['Sr. No', 'Invoice No / Date', 'Customer / Mobile', 'Project', 'Plot', 'Amount', 'Actions'].map((h) => (
                    <th key={h} className={`px-4 py-3 font-semibold ${h === 'Amount' ? 'text-right' : ''} ${h === 'Actions' ? 'text-center' : ''}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eef1f5]">
                {filtered.map((r, i) => (
                  <tr key={r.id} className={`align-middle hover:bg-[#fafbfc] ${selected.has(r.receipt_no) ? 'bg-[#fbf7ec]' : ''}`}>
                    {canDelete && (
                      <td className="px-4 py-3">
                        <input type="checkbox" checked={selected.has(r.receipt_no)} onChange={() => toggle(r.receipt_no)} aria-label={`Select ${r.receipt_no}`} className="h-4 w-4 cursor-pointer accent-[#c4a55a]" />
                      </td>
                    )}
                    <td className="px-4 py-3 text-[#5a6a82]">{i + 1}</td>
                    <td className="px-4 py-3"><div className="font-mono text-xs font-semibold text-[#b08d3e]">{r.receipt_no}</div><div className="mt-0.5 text-xs text-[#5a6a82]">{fmtDate(invDate(r))}</div></td>
                    <td className="max-w-[220px] px-4 py-3" title={`${r.first_name} ${r.surname} · ${r.email}`}>
                      <div className="truncate font-semibold text-[#0f1d33]">{r.first_name} {r.surname}</div>
                      <a href={`tel:${r.mobile}`} className="mt-0.5 block text-xs text-[#5a6a82] hover:text-[#b08d3e]">{r.mobile}</a>
                    </td>
                    <td className="max-w-[170px] truncate px-4 py-3 text-[#0f1d33]" title={`${r.project_name} · ${r.location}`}>{r.project_name}</td>
                    <td className="max-w-[150px] truncate px-4 py-3 text-[#5a6a82]" title={`Plot ${r.plot_no} · ${r.plot_size}`}>{r.plot_no} · {r.plot_size}</td>
                    <td className="px-4 py-3 text-right font-bold text-[#0f1d33]">{inr(Number(r.amount))}</td>
                    <td className="px-4 py-3 text-center"><DownloadBtn no={r.receipt_no} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Phone and tablet: cards */}
          <div className="space-y-3 lg:hidden">
            {filtered.map((r, i) => (
              <div key={r.id} className="rounded-xl border border-[#e8ecf2] bg-white p-4 shadow-sm">
                <div className="flex items-center gap-2 font-mono text-xs font-semibold text-[#b08d3e]">
                  {canDelete && (
                    <label className="crm-tap -my-2 -ml-2.5 cursor-pointer">
                      <input type="checkbox" checked={selected.has(r.receipt_no)} onChange={() => toggle(r.receipt_no)} aria-label={`Select ${r.receipt_no}`} className="cursor-pointer accent-[#c4a55a]" />
                    </label>
                  )}
                  <span className="text-[#5a6a82]">#{i + 1}</span> <span className="min-w-0 truncate">{r.receipt_no}</span>
                </div>
                <p className="mt-1.5 break-words text-base font-semibold text-[#0f1d33]">{r.first_name} {r.surname}</p>
                <p className="mt-0.5 text-sm text-[#5a6a82]">{fmtDate(invDate(r))} · {r.project_name} · Plot {r.plot_no}</p>
                <a href={`tel:${r.mobile}`} className="inline-flex min-h-10 items-center text-sm font-medium text-[#0f1d33]">{r.mobile}</a>
                <p className="truncate text-xs text-[#5a6a82]" title={r.email}>{r.email}</p>
                <div className="mt-3 flex items-center justify-between gap-3 border-t border-[#eef1f5] pt-3">
                  <p className="min-w-0 truncate text-lg font-bold text-[#0f1d33]">{inr(Number(r.amount))}</p>
                  <DownloadBtn no={r.receipt_no} />
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
