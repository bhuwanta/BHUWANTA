'use client'

import { useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import {
  CheckCircle2, XCircle, Loader2, Download, FileText, Mail, MessageCircle, ImagePlus, RotateCcw,
} from 'lucide-react'
import { generateReceipt, type ReceiptResult } from './actions'
import { PLOT_UNITS, amountInWords, formatAmount } from '@/lib/receipt/format'

const input =
  'w-full bg-[#f3f5f8] border border-[#e8ecf2] rounded-lg px-3 py-2.5 text-[#0f1d33] text-sm placeholder:text-[#5a6a82]/60 focus:outline-none focus:border-[#c4a55a] focus:ring-1 focus:ring-[#c4a55a]'
const label = 'block text-xs font-semibold uppercase tracking-wide text-[#5a6a82] mb-1.5'

export default function ReceiptClient() {
  const [firstName, setFirstName] = useState('')
  const [surname, setSurname] = useState('')
  const [mobile, setMobile] = useState('')
  const [email, setEmail] = useState('')
  const [plotSize, setPlotSize] = useState('')
  const [plotUnit, setPlotUnit] = useState<string>(PLOT_UNITS[0])
  const [amount, setAmount] = useState('')
  const [logoFile, setLogoFile] = useState<File | null>(null)
  const [logoPreview, setLogoPreview] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<Extract<ReceiptResult, { ok: true }> | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const amountNum = Number(amount)
  const words = useMemo(() => amountInWords(amountNum), [amountNum])
  const ready =
    firstName.trim() && surname.trim() && mobile.replace(/\D/g, '').length >= 10 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim()) && Number(plotSize) > 0 && amountNum > 0

  function pickLogo(f: File | null) {
    if (logoPreview) URL.revokeObjectURL(logoPreview)
    setLogoFile(f)
    setLogoPreview(f ? URL.createObjectURL(f) : null)
  }

  async function submit(formData: FormData) {
    setPending(true)
    setError(null)
    try {
      const res = await generateReceipt(formData)
      if (res.ok) setResult(res)
      else setError(res.error)
    } catch {
      setError('Something went wrong. Please try again.')
    } finally {
      setPending(false)
    }
  }

  function download() {
    if (!result) return
    const bytes = Uint8Array.from(atob(result.pdfBase64), (c) => c.charCodeAt(0))
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
    const a = document.createElement('a')
    a.href = url
    a.download = result.fileName
    a.click()
    URL.revokeObjectURL(url)
  }

  function reset() {
    setFirstName(''); setSurname(''); setMobile(''); setEmail('')
    setPlotSize(''); setAmount(''); pickLogo(null); setResult(null); setError(null)
  }

  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-[#0f1d33]">Payment Receipt</h1>
        <p className="text-sm text-[#5a6a82]">
          Fill in the details. The PDF is created, emailed and sent to WhatsApp automatically.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr]">
        {/* FORM / RESULT */}
        <div className="rounded-2xl border border-[#e8ecf2] bg-white p-6 shadow-sm sm:p-8">
          {result ? (
            <div className="space-y-6">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-50">
                  <CheckCircle2 className="h-6 w-6 text-emerald-600" />
                </span>
                <div>
                  <p className="text-lg font-bold text-[#0f1d33]">Receipt generated</p>
                  <p className="text-sm text-[#5a6a82]">
                    Payment Voucher No. <span className="font-mono font-semibold text-[#c4a55a]">{result.receiptNo}</span>
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                {[
                  { icon: Mail, name: 'Email', s: result.email },
                  { icon: MessageCircle, name: 'WhatsApp', s: result.whatsapp },
                ].map(({ icon: Icon, name, s }) => (
                  <div key={name} className={`flex items-start gap-3 rounded-lg border p-3 text-sm ${s.ok ? 'border-emerald-200 bg-emerald-50/60' : 'border-amber-200 bg-amber-50/60'}`}>
                    <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${s.ok ? 'text-emerald-600' : 'text-amber-600'}`} />
                    <div>
                      <p className="font-semibold text-[#0f1d33]">{name} {s.ok ? 'sent' : 'not sent'}</p>
                      <p className="text-[#5a6a82]">{s.message}</p>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-3">
                <button onClick={download} className="gradient-gold flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#c4a55a]/20">
                  <Download className="h-4 w-4" /> Download PDF
                </button>
                <button onClick={reset} className="flex items-center gap-2 rounded-lg border border-[#e8ecf2] px-5 py-2.5 text-sm font-semibold text-[#0f1d33] hover:bg-[#f3f5f8]">
                  <RotateCcw className="h-4 w-4" /> New receipt
                </button>
              </div>
            </div>
          ) : (
            <form action={submit} className="space-y-5">
              {error && (
                <div className="flex items-start gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-600">
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
                </div>
              )}

              {/* Logo */}
              <div>
                <span className={label}>Logo</span>
                <div className="flex items-center gap-4 rounded-lg border border-dashed border-[#d5dbe5] bg-[#f7f8fa] p-3">
                  <div className="flex h-14 w-24 items-center justify-center overflow-hidden rounded-md bg-white ring-1 ring-[#e8ecf2]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {logoPreview ? <img src={logoPreview} alt="Logo" className="max-h-full max-w-full object-contain" />
                      : <Image src="/logo.png" alt="Bhuwanta" width={96} height={52} className="object-contain" />}
                  </div>
                  <div className="text-xs text-[#5a6a82]">
                    <p>{logoFile ? logoFile.name : 'Bhuwanta logo (default)'}</p>
                    <div className="mt-1.5 flex gap-3">
                      <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1 font-semibold text-[#c4a55a]">
                        <ImagePlus className="h-3.5 w-3.5" /> Upload different logo
                      </button>
                      {logoFile && <button type="button" onClick={() => { pickLogo(null); if (fileRef.current) fileRef.current.value = '' }} className="font-semibold text-[#5a6a82]">Remove</button>}
                    </div>
                  </div>
                  <input ref={fileRef} name="logo" type="file" accept="image/png,image/jpeg" className="hidden"
                    onChange={(e) => pickLogo(e.target.files?.[0] ?? null)} />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="firstName" className={label}>First name</label>
                  <input id="firstName" name="firstName" required maxLength={60} value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder="Ravi" className={input} />
                </div>
                <div>
                  <label htmlFor="surname" className={label}>Surname</label>
                  <input id="surname" name="surname" required maxLength={60} value={surname} onChange={(e) => setSurname(e.target.value)} placeholder="Kumar" className={input} />
                </div>
                <div>
                  <label htmlFor="mobile" className={label}>Mobile number (WhatsApp)</label>
                  <div className="flex">
                    <span className="flex items-center rounded-l-lg border border-r-0 border-[#e8ecf2] bg-white px-3 text-sm text-[#5a6a82]">+91</span>
                    <input id="mobile" name="mobile" required inputMode="numeric" maxLength={15} value={mobile} onChange={(e) => setMobile(e.target.value.replace(/[^\d ]/g, ''))} placeholder="98765 43210" className={`${input} rounded-l-none`} />
                  </div>
                </div>
                <div>
                  <label htmlFor="email" className={label}>Email</label>
                  <input id="email" name="email" type="email" required maxLength={120} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="customer@email.com" className={input} />
                </div>
                <div>
                  <label htmlFor="plotSize" className={label}>Plot details (size)</label>
                  <div className="flex gap-2">
                    <input id="plotSize" name="plotSize" required inputMode="decimal" value={plotSize} onChange={(e) => setPlotSize(e.target.value.replace(/[^\d.]/g, ''))} placeholder="200" className={input} />
                    <select name="plotUnit" value={plotUnit} onChange={(e) => setPlotUnit(e.target.value)} className={`${input} w-32 shrink-0`}>
                      {PLOT_UNITS.map((u) => <option key={u}>{u}</option>)}
                    </select>
                  </div>
                </div>
                <div>
                  <label htmlFor="amount" className={label}>Amount</label>
                  <div className="flex">
                    <span className="flex items-center rounded-l-lg border border-r-0 border-[#e8ecf2] bg-white px-3 text-sm font-semibold text-[#0f1d33]">₹</span>
                    <input id="amount" name="amount" required inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} placeholder="25000" className={`${input} rounded-l-none`} />
                  </div>
                </div>
              </div>
              {words && <p className="-mt-2 text-xs text-[#5a6a82]">{words}</p>}

              <div>
                <span className={label}>Payment voucher number</span>
                <div className="rounded-lg border border-[#e8ecf2] bg-[#f7f8fa] px-3 py-2.5 text-sm text-[#5a6a82]">
                  Auto-generated when you click Generate (e.g. <span className="font-mono">BHW-2612-K7M3QX</span>)
                </div>
              </div>

              <button type="submit" disabled={pending || !ready}
                className="gradient-gold mt-2 flex w-full items-center justify-center gap-2 rounded-lg py-3 text-sm font-semibold text-white shadow-lg shadow-[#c4a55a]/20 transition-transform hover:scale-[1.01] disabled:opacity-60 disabled:hover:scale-100">
                {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
                {pending ? 'Generating & sending…' : 'Generate Receipt'}
              </button>
            </form>
          )}
        </div>

        {/* LIVE PREVIEW */}
        <div className="hidden lg:block">
          <div className="sticky top-6 overflow-hidden rounded-2xl border border-[#e8ecf2] bg-white shadow-sm">
            <div className="h-1.5 bg-[#0f1d33]" /><div className="h-0.5 bg-[#c4a55a]" />
            <div className="p-6">
              <div className="flex items-start justify-between">
                <Image src="/logo.png" alt="" width={96} height={52} className={`object-contain ${logoPreview ? 'hidden' : ''}`} />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {logoPreview && <img src={logoPreview} alt="" className="h-12 object-contain" />}
                <div className="text-right">
                  <p className="text-lg font-extrabold tracking-tight text-[#0f1d33]">PAYMENT RECEIPT</p>
                  <p className="text-[10px] text-[#5a6a82]">Payment Voucher No.</p>
                  <p className="font-mono text-sm font-bold text-[#c4a55a]">{result?.receiptNo ?? 'BHW-••••-••••••'}</p>
                </div>
              </div>

              <div className="mt-5 rounded-xl border border-[#e8ecf2] bg-[#f7f8fa] p-4">
                <p className="text-[9px] font-bold tracking-widest text-[#c4a55a]">RECEIVED WITH THANKS FROM</p>
                <p className="mt-1 text-lg font-bold uppercase text-[#0f1d33]">
                  {firstName || surname ? `${firstName} ${surname}` : 'Customer name'}
                </p>
                <dl className="mt-3 grid grid-cols-[70px_1fr] gap-y-1 text-xs">
                  <dt className="text-[#5a6a82]">Mobile</dt><dd className="font-semibold text-[#0f1d33]">{mobile ? `+91 ${mobile}` : '—'}</dd>
                  <dt className="text-[#5a6a82]">Email</dt><dd className="break-all font-semibold text-[#0f1d33]">{email || '—'}</dd>
                  <dt className="text-[#5a6a82]">Plot size</dt><dd className="font-semibold text-[#0f1d33]">{plotSize ? `${plotSize} ${plotUnit}` : '—'}</dd>
                </dl>
              </div>

              <div className="mt-4 flex items-center justify-between rounded-xl bg-[#0f1d33] p-4">
                <div>
                  <p className="text-[9px] font-bold tracking-widest text-[#c4a55a]">AMOUNT RECEIVED</p>
                  <p className="mt-1 text-2xl font-bold text-white">₹ {amountNum > 0 ? formatAmount(amountNum) : '0.00'}</p>
                </div>
                <span className="rounded-md border-2 border-[#c4a55a] px-3 py-1 text-sm font-bold text-[#c4a55a]">PAID</span>
              </div>

              <p className="mt-4 min-h-[2.5rem] text-xs text-[#0f1d33]">{words || 'Amount in words will appear here.'}</p>
              <p className="mt-6 text-center text-[10px] text-[#5a6a82]">Preview — the PDF is created when you click Generate.</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
