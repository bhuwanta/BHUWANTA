'use client'

import { useMemo, useState } from 'react'
import { Download, FileSpreadsheet, Loader2, Plus, Search, IndianRupee, ReceiptText, CalendarDays, Mail, MessageCircle, X } from 'lucide-react'
import type { ReceiptRow } from '@/lib/receipt/saved'
import { PAYMENT_MODES, PAYMENT_TOWARDS, formatAmount } from '@/lib/receipt/format'
import { downloadReceiptPdf } from './actions'

const inr = (n: number) => `₹ ${formatAmount(n)}`
const fmtDate = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00+05:30`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
const invDate = (r: ReceiptRow) => (r.invoice_date ?? r.created_at).slice(0, 10)
const field = 'rounded-lg border border-[#e8ecf2] bg-white px-3 py-2 text-sm text-[#0f1d33] focus:border-[#c4a55a] focus:outline-none focus:ring-1 focus:ring-[#c4a55a]'

function Status({ s, icon: Icon, label }: { s: string | null; icon: typeof Mail; label: string }) {
  const ok = s === 'sent'
  return (
    <span title={s ?? 'not attempted'} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${ok ? 'bg-emerald-50 text-emerald-700' : s ? 'bg-amber-50 text-amber-700' : 'bg-gray-100 text-gray-500'}`}>
      <Icon className="h-3 w-3" /> {label} {ok ? '✓' : s ? '!' : '–'}
    </span>
  )
}

/** CSV cell: quoted, and formula-looking text neutralised so Excel won't execute it. */
const csvCell = (v: unknown) => {
  let s = String(v ?? '')
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return `"${s.replace(/"/g, '""')}"`
}

export default function ReceiptsClient({ rows }: { rows: ReceiptRow[] }) {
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
      className="inline-flex items-center gap-1.5 rounded-lg border border-[#e8ecf2] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f1d33] hover:border-[#c4a55a] hover:text-[#b08d3e] disabled:opacity-50">
      {busy === no ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} PDF
    </button>
  )

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[#0f1d33]">Receipts</h1>
          <p className="text-sm text-[#5a6a82]">Every payment invoice generated from bhuwanta.com/receipt.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={exportCsv} disabled={!filtered.length} className="inline-flex items-center gap-2 rounded-lg border border-[#e8ecf2] bg-white px-4 py-2 text-sm font-semibold text-[#0f1d33] hover:bg-[#f3f5f8] disabled:opacity-50">
            <FileSpreadsheet className="h-4 w-4" /> Export CSV
          </button>
          <a href="/receipt" target="_blank" rel="noopener" className="gradient-gold inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold text-white shadow-sm">
            <Plus className="h-4 w-4" /> New invoice
          </a>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { icon: ReceiptText, label: filtersOn ? 'Receipts (filtered)' : 'Total receipts', value: filtered.length.toLocaleString('en-IN') },
          { icon: IndianRupee, label: filtersOn ? 'Amount (filtered)' : 'Total amount', value: inr(total) },
          { icon: CalendarDays, label: 'This month', value: inr(monthTotal) },
        ].map(({ icon: Icon, label, value }) => (
          <div key={label} className="rounded-xl border border-[#e8ecf2] bg-white p-4 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#5a6a82]"><Icon className="h-4 w-4 text-[#c4a55a]" /> {label}</div>
            <p className="mt-2 truncate text-xl font-bold text-[#0f1d33]">{value}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-3 rounded-xl border border-[#e8ecf2] bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto]">
        <label className="relative sm:col-span-2 lg:col-span-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5a6a82]" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, invoice no., mobile, email, project, plot…" className={`${field} w-full pl-9`} aria-label="Search receipts" />
        </label>
        <select value={towards} onChange={(e) => setTowards(e.target.value)} className={field} aria-label="Payment towards">
          <option value="">All payment types</option>
          {PAYMENT_TOWARDS.map((t) => <option key={t}>{t}</option>)}
        </select>
        <select value={mode} onChange={(e) => setMode(e.target.value)} className={field} aria-label="Payment mode">
          <option value="">All modes</option>
          {PAYMENT_MODES.map((m) => <option key={m}>{m}</option>)}
        </select>
        <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={field} aria-label="From date" title="From date" />
        <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={field} aria-label="To date" title="To date" />
        {filtersOn ? (
          <button onClick={() => { setQ(''); setMode(''); setTowards(''); setFrom(''); setTo('') }} className="inline-flex items-center justify-center gap-1 rounded-lg px-3 py-2 text-sm font-semibold text-[#5a6a82] hover:bg-[#f3f5f8]">
            <X className="h-4 w-4" /> Clear
          </button>
        ) : <span className="hidden lg:block" />}
      </div>

      {error && <div className="rounded-lg bg-red-50 p-3 text-sm text-red-600">{error}</div>}

      {!filtered.length ? (
        <div className="rounded-xl border border-dashed border-[#d5dbe5] bg-white p-12 text-center text-sm text-[#5a6a82]">
          {rows.length ? 'No receipts match these filters.' : 'No receipts yet. Invoices generated at bhuwanta.com/receipt will appear here.'}
        </div>
      ) : (
        <>
          {/* Desktop / tablet: table */}
          <div className="hidden overflow-x-auto rounded-xl border border-[#e8ecf2] bg-white shadow-sm md:block">
            <table className="w-full min-w-[1100px] text-left text-sm">
              <thead className="bg-[#f7f8fa] text-xs uppercase tracking-wide text-[#5a6a82]">
                <tr>
                  {['Invoice No', 'Date', 'Customer', 'Contact', 'Project / Plot', 'Amount', 'Towards / Mode', 'Sent', ''].map((h) => (
                    <th key={h} className={`px-4 py-3 font-semibold ${h === 'Amount' ? 'text-right' : ''}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eef1f5]">
                {filtered.map((r) => (
                  <tr key={r.id} className="align-top hover:bg-[#fafbfc]">
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-[#b08d3e]">{r.receipt_no}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-[#0f1d33]">{fmtDate(invDate(r))}</td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#0f1d33]">{r.first_name} {r.surname}</p>
                      {r.address && <p className="max-w-[220px] truncate text-xs text-[#5a6a82]" title={r.address}>{r.address}</p>}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <a href={`tel:${r.mobile}`} className="block whitespace-nowrap text-[#0f1d33] hover:text-[#b08d3e]">{r.mobile}</a>
                      <a href={`mailto:${r.email}`} className="block max-w-[200px] truncate text-[#5a6a82] hover:text-[#b08d3e]" title={r.email}>{r.email}</a>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <p className="font-semibold text-[#0f1d33]">{r.project_name}</p>
                      <p className="text-[#5a6a82]">Plot {r.plot_no} · {r.plot_size}</p>
                      <p className="text-[#5a6a82]">{r.location}</p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-bold text-[#0f1d33]">{inr(Number(r.amount))}</td>
                    <td className="px-4 py-3 text-xs">
                      <p className="text-[#0f1d33]">{r.payment_towards}</p>
                      <p className="text-[#5a6a82]">{r.payment_mode}{r.transaction_ref ? ` · ${r.transaction_ref}` : ''}</p>
                    </td>
                    <td className="px-4 py-3"><div className="flex flex-col gap-1"><Status s={r.email_status} icon={Mail} label="Email" /><Status s={r.whatsapp_status} icon={MessageCircle} label="WhatsApp" /></div></td>
                    <td className="px-4 py-3 text-right"><DownloadBtn no={r.receipt_no} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Phone: cards */}
          <div className="space-y-3 md:hidden">
            {filtered.map((r) => (
              <div key={r.id} className="rounded-xl border border-[#e8ecf2] bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-semibold text-[#b08d3e]">{r.receipt_no}</p>
                    <p className="mt-0.5 font-semibold text-[#0f1d33]">{r.first_name} {r.surname}</p>
                    <p className="text-xs text-[#5a6a82]">{fmtDate(invDate(r))} · {r.project_name} · Plot {r.plot_no}</p>
                  </div>
                  <p className="shrink-0 font-bold text-[#0f1d33]">{inr(Number(r.amount))}</p>
                </div>
                <p className="mt-2 text-xs text-[#5a6a82]">{r.payment_towards} · {r.payment_mode}</p>
                <p className="truncate text-xs text-[#5a6a82]">{r.mobile} · {r.email}</p>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1"><Status s={r.email_status} icon={Mail} label="Email" /><Status s={r.whatsapp_status} icon={MessageCircle} label="WhatsApp" /></div>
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
