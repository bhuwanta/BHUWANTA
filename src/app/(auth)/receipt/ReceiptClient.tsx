'use client'

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import Image from 'next/image'
import { ChevronDown, Send, CheckCircle2, XCircle, Loader2, Download, FileText, Mail, MessageCircle, ImagePlus, RotateCcw } from 'lucide-react'
import { generateReceipt, resendEmail, type ReceiptResult } from './actions'
import { EMAIL_RE, LIMITS, LOGO_MAX_BYTES, PAYMENT_MODES, PAYMENT_TOWARDS, amountInWords, formatAmount, invoiceNumber, randomInvoiceTail } from '@/lib/receipt/format'

const GREEN = '#0b3d20'
const GOLD = '#d4a017'
// text-base on phones keeps iOS from zooming into a focused field.
const input =
  'w-full bg-[#f4f7f5] border border-[#dbe5df] rounded-lg px-3 py-3 sm:py-2.5 text-[#0b3d20] text-base sm:text-sm placeholder:text-[#46544c]/50 focus:outline-none focus:border-[#d4a017] focus:ring-1 focus:ring-[#d4a017]'
// Native select arrows sit flush against the edge and differ per browser; use our own.
const selectCls = `${input} appearance-none pr-10 cursor-pointer`
const OTHER = '__other__'
const star = <span className="text-red-500" aria-hidden> *</span>

export interface ProjectOption { name: string; location: string }
const label = 'block text-xs font-semibold uppercase tracking-wide text-[#46544c] mb-1.5'

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="relative rounded-2xl border border-[#0b3d20]/70 px-5 pb-5 pt-6">
      <legend className="absolute -top-3 left-4 rounded-full bg-[#0b3d20] px-4 py-1 text-[11px] font-bold tracking-wide text-white">
        {title}
      </legend>
      {children}
    </fieldset>
  )
}

/** Tick-box choice. One option can be ticked; tap it again to clear. */
function Ticks({ name, options, value, onChange }: { name: string; options: readonly string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 lg:grid-cols-3">
      {options.map((o) => {
        const on = value === o
        return (
          <label key={o} className={`flex min-h-[48px] cursor-pointer items-center gap-3 rounded-lg border px-3.5 py-2.5 text-sm font-medium transition-colors ${on ? 'border-[#0b3d20] bg-[#0b3d20]/5 text-[#0b3d20]' : 'border-[#dbe5df] bg-white text-[#46544c] hover:border-[#0b3d20]/50'}`}>
            <input type="checkbox" name={on ? name : undefined} value={o} checked={on} onChange={() => onChange(on ? '' : o)} className="sr-only" />
            <span aria-hidden className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 ${on ? 'border-[#0b3d20] bg-[#0b3d20]' : 'border-[#9fb3a7] bg-white'}`}>
              {on && <svg viewBox="0 0 12 12" className="h-3 w-3 text-white" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 6.5l2.2 2.2L9.5 3.5" /></svg>}
            </span>
            {o}
          </label>
        )
      })}
    </div>
  )
}

/** `today` is the current date in India (YYYY-MM-DD): the default and latest allowed invoice date. */
export default function ReceiptClient({ projects, today, initialTail, statuses = [] }: { projects: ProjectOption[]; today: string; initialTail: string; statuses?: { key: string; name: string }[] }) {
  const [firstName, setFirstName] = useState('')
  const [surname, setSurname] = useState('')
  const [mobile, setMobile] = useState('')
  const [email, setEmail] = useState('')
  const [address, setAddress] = useState('')
  const [leadStatus, setLeadStatus] = useState('')
  const [projectSel, setProjectSel] = useState('')
  const [projectOther, setProjectOther] = useState('')
  const [locationSel, setLocationSel] = useState('')
  const [locationOther, setLocationOther] = useState('')
  const [invoiceDate, setInvoiceDate] = useState(today)
  const [invoiceTail, setInvoiceTail] = useState(initialTail)
  const [plotNo, setPlotNo] = useState('')
  const [plotArea, setPlotArea] = useState('')
  const [amount, setAmount] = useState('')
  const [towards, setTowards] = useState('')
  const [mode, setMode] = useState('')
  const [txn, setTxn] = useState('')
  const [notes, setNotes] = useState('')
  const [logoFile, setLogoFile] = useState<File | null>(null)
  const [logoPreview, setLogoPreview] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<Extract<ReceiptResult, { ok: true }> | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  // Blocks a second submit in the same tick, before `pending` re-renders the button.
  const submitting = useRef(false)
  // Freeze the page behind the "Generating…" box so it can't scroll (incl. iOS rubber-banding).
  useEffect(() => {
    if (!pending) return
    const { body, documentElement: html } = document
    const prev = [body.style.overflow, html.style.overflow, body.style.touchAction]
    body.style.overflow = 'hidden'; html.style.overflow = 'hidden'; body.style.touchAction = 'none'
    return () => { [body.style.overflow, html.style.overflow, body.style.touchAction] = prev }
  }, [pending])
  const [resending, setResending] = useState<'' | 'email' | 'whatsapp'>('')

  const locations = useMemo(() => Array.from(new Set(projects.map((p) => p.location).filter(Boolean))), [projects])
  const projectName = (projectSel === OTHER ? projectOther : projectSel).trim()
  const location = (locationSel === OTHER ? locationOther : locationSel).trim()

  // Location comes first and narrows the project list; "Other" shows every project.
  const projectChoices = useMemo(
    () => (locationSel && locationSel !== OTHER ? projects.filter((p) => p.location === locationSel) : projects),
    [projects, locationSel],
  )

  function chooseLocation(v: string) {
    setLocationSel(v)
    setProjectSel('')
    setProjectOther('')
  }

  const amountNum = Number(amount)
  const words = useMemo(() => amountInWords(amountNum), [amountNum])
  const ready =
    firstName.trim() && surname.trim() && /^[6-9]\d{9}$/.test(mobile) &&
    EMAIL_RE.test(email.trim()) && projectName && plotNo.trim() && invoiceDate &&
    plotArea.trim() && location && amountNum > 0 && towards && mode

  function pickLogo(f: File | null) {
    if (f && (!['image/png', 'image/jpeg'].includes(f.type) || f.size > LOGO_MAX_BYTES)) {
      setError('Logo must be a PNG or JPG under 500 KB.')
      if (fileRef.current) fileRef.current.value = ''
      return
    }
    if (logoPreview) URL.revokeObjectURL(logoPreview)
    setLogoFile(f)
    setLogoPreview(f ? URL.createObjectURL(f) : null)
  }

  // onSubmit (not <form action>): a form action runs inside a React transition, so the
  // "Generating…" state would only paint after the server had already answered.
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (submitting.current) return
    submitting.current = true
    const formData = new FormData(e.currentTarget)
    flushSync(() => { setPending(true); setError(null) })
    try {
      // Never leave the form locked: give up waiting after 60 s.
      const res = await Promise.race([
        generateReceipt(formData),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 60_000)),
      ])
      if (res.ok) { setResult(res); window.scrollTo({ top: 0, behavior: 'smooth' }) }
      else setError(res.error)
    } catch (e) {
      setError(e instanceof Error && e.message === 'timeout'
        ? 'This is taking too long. The invoice may still have been created - check before trying again.'
        : 'Something went wrong. Please check your connection and try again.')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } finally {
      setPending(false)
      submitting.current = false
    }
  }

  async function sendEmailAgain() {
    if (!result || resending) return
    setResending('email')
    try {
      const st = await resendEmail(result.receiptNo)
      setResult((r) => (r ? { ...r, email: st } : r))
    } catch {
      setResult((r) => (r ? { ...r, email: { ok: false, message: 'Could not send right now. Please try again.' } } : r))
    } finally {
      setResending('')
    }
  }

  // Opens WhatsApp on this device, in a chat with the customer, with the message typed in.
  function whatsappLink() {
    if (!result) return '#'
    const name = `${firstName} ${surname}`.trim()
    const text = `Dear ${name}, thank you for your payment of Rs. ${formatAmount(Number(amount))} to Bhuwanta Developers. Your invoice number is ${result.receiptNo}. - Bhuwanta Developers`
    return `https://wa.me/91${mobile.replace(/\D/g, '').slice(-10)}?text=${encodeURIComponent(text)}`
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
    setFirstName(''); setSurname(''); setMobile(''); setEmail(''); setAddress(''); setProjectSel(''); setProjectOther('')
    setPlotNo(''); setPlotArea(''); setLocationSel(''); setLocationOther(''); setAmount(''); setTowards(''); setMode('')
    setInvoiceDate(today)
    setInvoiceTail(randomInvoiceTail())
    setTxn(''); setNotes(''); pickLogo(null); setResult(null); setError(null)
  }

  return (
    <div className="min-h-screen bg-[#f4f7f5]">
      {/* Header, same green + gold as the invoice */}
      <header style={{ background: GREEN, borderBottom: `4px solid ${GOLD}` }}>
        <div className="mx-auto max-w-3xl px-4 py-6 text-center sm:py-8">
          <h1 className="text-2xl font-bold tracking-wide text-[#f2c230] sm:text-4xl">Bhuwanta Developers</h1>
          <p className="mt-1 text-sm text-white/85 sm:text-base">Payment Invoice Generator</p>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-3 py-6 sm:px-4 sm:py-8">
        {result ? (
          <div className="mx-auto max-w-xl space-y-6 rounded-2xl border border-[#dbe5df] bg-white p-6 shadow-sm sm:p-8">
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50">
                <CheckCircle2 className="h-7 w-7 text-emerald-600" />
              </span>
              <div>
                <p className="text-lg font-bold text-[#0b3d20]">Receipt generated successfully</p>
                <p className="text-sm text-[#46544c]">
                  Invoice No. <span className="font-mono font-semibold text-[#b8860b]">{result.receiptNo}</span>
                </p>
              </div>
            </div>
            <div className="space-y-2.5">
              <div className={`flex flex-col gap-3 rounded-lg border p-3 text-sm sm:flex-row sm:items-center ${result.email.ok ? 'border-emerald-200 bg-emerald-50/60' : 'border-amber-200 bg-amber-50/60'}`}>
                <div className="flex flex-1 items-start gap-3">
                  <Mail className={`mt-0.5 h-4 w-4 shrink-0 ${result.email.ok ? 'text-emerald-600' : 'text-amber-600'}`} />
                  <div className="min-w-0">
                    <p className="font-semibold text-[#0b3d20]">Email {result.email.ok ? 'sent' : 'not sent'}</p>
                    <p className="break-words text-[#46544c]">{result.email.message}</p>
                  </div>
                </div>
                <button type="button" onClick={sendEmailAgain} disabled={!!resending}
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-[#0b3d20] px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#0f5129] disabled:cursor-wait disabled:opacity-60">
                  {resending === 'email' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  {resending === 'email' ? 'Sending…' : result.email.ok ? 'Send again' : 'Send email'}
                </button>
              </div>
              <div className={`flex flex-col gap-3 rounded-lg border p-3 text-sm sm:flex-row sm:items-center ${result.whatsapp.ok ? 'border-emerald-200 bg-emerald-50/60' : 'border-amber-200 bg-amber-50/60'}`}>
                <div className="flex flex-1 items-start gap-3">
                  <MessageCircle className={`mt-0.5 h-4 w-4 shrink-0 ${result.whatsapp.ok ? 'text-emerald-600' : 'text-amber-600'}`} />
                  <div className="min-w-0">
                    <p className="font-semibold text-[#0b3d20]">WhatsApp {result.whatsapp.ok ? 'sent' : 'not sent'}</p>
                    <p className="break-words text-[#46544c]">{result.whatsapp.message}</p>
                    <p className="mt-1 break-words text-xs text-[#46544c]/80">Use the button to also message +91 {mobile} from your own phone.</p>
                  </div>
                </div>
                <a href={whatsappLink()} target="_blank" rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-[#25D366] px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#1ebe5a]">
                  <MessageCircle className="h-4 w-4" /> WhatsApp
                </a>
              </div>
            </div>
            <div className="flex flex-wrap gap-3">
              <button onClick={download} className="flex items-center gap-2 rounded-lg bg-[#0b3d20] px-5 py-2.5 text-sm font-semibold text-white shadow hover:bg-[#0f5129]">
                <Download className="h-4 w-4" /> Download PDF
              </button>
              <button onClick={reset} className="flex items-center gap-2 rounded-lg border border-[#dbe5df] px-5 py-2.5 text-sm font-semibold text-[#0b3d20] hover:bg-[#f4f7f5]">
                <RotateCcw className="h-4 w-4" /> New invoice
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} aria-busy={pending} className={`${pending ? 'pointer-events-none select-none [&_fieldset]:opacity-60' : ''} space-y-8 rounded-2xl border border-[#dbe5df] bg-white p-4 shadow-sm sm:p-8`}>
            {error && (
              <div className="flex items-start gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-600">
                <XCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
              </div>
            )}
            {/* Honeypot: hidden from people, filled by bots */}
            <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" />

            {/* Logo, centred */}
            <div className="flex flex-col items-center text-center">
              <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-full sm:h-28 sm:w-28" style={{ background: logoPreview ? '#fff' : GREEN, boxShadow: `0 0 0 3px ${GOLD}` }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {logoPreview ? <img src={logoPreview} alt="Logo" className="max-h-full max-w-full object-contain p-2" />
                  : <Image src="/logo-badge.png" alt="Bhuwanta Developers" width={112} height={112} priority />}
              </div>
              <p className="mt-2 text-xs text-[#46544c]">{logoFile ? logoFile.name : 'Bhuwanta logo (default)'}</p>
              <div className="mt-1 flex gap-4 text-xs">
                <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1 font-semibold text-[#b8860b]">
                  <ImagePlus className="h-3.5 w-3.5" /> Use a different logo
                </button>
                {logoFile && <button type="button" onClick={() => { pickLogo(null); if (fileRef.current) fileRef.current.value = '' }} className="font-semibold text-[#46544c]">Remove</button>}
              </div>
              <input ref={fileRef} name="logo" type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => pickLogo(e.target.files?.[0] ?? null)} />
            </div>

            {/* Invoice date + number, first thing on the form */}
            <div className="rounded-2xl border border-[#d4a017]/60 bg-[#fdf8ea] p-4 sm:p-5">
                <div className="grid gap-4 sm:grid-cols-2">
                <div><label htmlFor="invoiceDate" className={label}>Invoice date{star}</label>
                  <input id="invoiceDate" name="invoiceDate" type="date" required max={today} value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} className={input} /></div>
                <div><span className={label}>Invoice number</span>
                  <input type="hidden" name="invoiceTail" value={invoiceTail} />
                  <div className="flex min-h-[46px] items-center rounded-lg border border-[#dbe5df] bg-white px-3 font-mono text-base font-semibold tracking-wide text-[#0b3d20] sm:text-sm">
                    {invoiceNumber(invoiceDate || today, invoiceTail)}
                  </div></div>
              </div>
            </div>

            <Section title="CUSTOMER DETAILS">
              <div className="grid gap-4 sm:grid-cols-2">
                <div><label htmlFor="firstName" className={label}>First name{star}</label>
                  <input id="firstName" name="firstName" required maxLength={LIMITS.firstName} value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder="Ravi" className={input} /></div>
                <div><label htmlFor="surname" className={label}>Surname{star}</label>
                  <input id="surname" name="surname" required maxLength={LIMITS.surname} value={surname} onChange={(e) => setSurname(e.target.value)} placeholder="Kumar Reddy" className={input} /></div>
                <div><label htmlFor="mobile" className={label}>Mobile number (WhatsApp){star}</label>
                  <div className="flex">
                    <span className="flex items-center rounded-l-lg border border-r-0 border-[#dbe5df] bg-white px-3 text-sm text-[#46544c]">+91</span>
                    <input id="mobile" name="mobile" type="tel" required inputMode="numeric" autoComplete="tel-national" maxLength={10} pattern="[6-9][0-9]{9}" title="10-digit mobile number" value={mobile} onChange={(e) => setMobile(e.target.value.replace(/\D/g, '').slice(0, 10))} placeholder="9876543210" className={`${input} rounded-l-none`} />
                  </div></div>
                <div><label htmlFor="email" className={label}>Email{star}</label>
                  <input id="email" name="email" type="email" required maxLength={LIMITS.email} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="customer@email.com" className={input} /></div>
                <div className="sm:col-span-2"><label htmlFor="address" className={label}>Address <span className="font-normal normal-case">(optional)</span></label>
                  <input id="address" name="address" maxLength={LIMITS.address} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Flat 201, Sri Sai Residency, Madhapur, Hyderabad - 500081" className={input} /></div>
                {statuses.length > 0 && (
                  <div className="sm:col-span-2"><label htmlFor="leadStatus" className={label}>Lead status <span className="font-normal normal-case">(optional, updates this customer&apos;s lead in the CRM)</span></label>
                    <div className="relative">
                      <select id="leadStatus" name="leadStatus" value={leadStatus} onChange={(e) => setLeadStatus(e.target.value)} className={selectCls}>
                        <option value="">Keep current status</option>
                        {statuses.map((st) => <option key={st.key} value={st.key}>{st.name}</option>)}
                      </select>
                      <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#0b3d20]" />
                    </div>
                  </div>
                )}
              </div>
            </Section>

            <Section title="PLOT DETAILS">
              <input type="hidden" name="projectName" value={projectName} />
              <input type="hidden" name="location" value={location} />
              <div className="grid gap-4 sm:grid-cols-2">
                <div><label htmlFor="locationSel" className={label}>Location{star}</label>
                  <div className="relative">
                  <select id="locationSel" required value={locationSel} onChange={(e) => chooseLocation(e.target.value)} className={selectCls}>
                    <option value="" disabled>Select a location</option>
                    {locations.map((l) => <option key={l} value={l}>{l}</option>)}
                    <option value={OTHER}>Other…</option>
                  </select>
                  <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#0b3d20]" />
                  </div>
                  {locationSel === OTHER && <input aria-label="Location" required maxLength={LIMITS.location} value={locationOther} onChange={(e) => setLocationOther(e.target.value)} placeholder="Type the location" className={`${input} mt-2`} />}
                </div>
                <div><label htmlFor="projectSel" className={label}>Project name{star}</label>
                  <div className="relative">
                  <select id="projectSel" required disabled={!locationSel} value={projectSel} onChange={(e) => setProjectSel(e.target.value)} className={`${selectCls} disabled:cursor-not-allowed disabled:opacity-60`}>
                    <option value="" disabled>{locationSel ? 'Select a project' : 'Select a location first'}</option>
                    {projectChoices.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
                    <option value={OTHER}>Other…</option>
                  </select>
                  <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#0b3d20]" />
                  </div>
                  {projectSel === OTHER && <input aria-label="Project name" required maxLength={LIMITS.projectName} value={projectOther} onChange={(e) => setProjectOther(e.target.value)} placeholder="Type the project name" className={`${input} mt-2`} />}
                </div>
                <div><label htmlFor="plotNo" className={label}>Plot no.{star}</label>
                  <input id="plotNo" name="plotNo" required maxLength={LIMITS.plotNo} value={plotNo} onChange={(e) => setPlotNo(e.target.value)} placeholder="A-42" className={input} /></div>
                <div><label htmlFor="plotArea" className={label}>Plot area / Plot size{star}</label>
                  <input id="plotArea" name="plotArea" required maxLength={LIMITS.plotArea} value={plotArea} onChange={(e) => setPlotArea(e.target.value)} placeholder="200 Sq. Yds" className={input} /></div>
              </div>
            </Section>

            <Section title="PAYMENT DETAILS">
              <div className="space-y-5">
                <div>
                  <label htmlFor="amount" className={label}>Amount{star}</label>
                  <div className="flex">
                    <span className="flex items-center rounded-l-lg border border-r-0 border-[#dbe5df] bg-white px-3 text-sm font-semibold text-[#0b3d20]">₹</span>
                    <input id="amount" name="amount" required inputMode="decimal" value={amount} onChange={(e) => { const v = e.target.value.replace(/[^\d.]/g, ''); if (/^\d{0,9}(\.\d{0,2})?$/.test(v)) setAmount(v) }} placeholder="250000" className={`${input} rounded-l-none`} />
                  </div>
                </div>
                <div>
                  <span className={label}>In words <span className="font-normal normal-case">(automatic)</span></span>
                  <div aria-live="polite" className="min-h-[46px] rounded-lg border border-[#dbe5df] bg-[#f4f7f5] px-3 py-3 text-sm font-semibold text-[#0b3d20] sm:py-2.5">
                    {words ? <><span className="mr-2 text-[#b8860b]">₹ {formatAmount(amountNum)}</span>{words}</> : <span className="font-normal text-[#46544c]/60">Appears as you type the amount</span>}
                  </div>
                </div>
                <div><span className={label}>Payment towards{star}</span><Ticks name="paymentTowards" options={PAYMENT_TOWARDS} value={towards} onChange={setTowards} /></div>
                <div><span className={label}>Payment mode{star}</span><Ticks name="paymentMode" options={PAYMENT_MODES} value={mode} onChange={setMode} /></div>
                <div><label htmlFor="transactionRef" className={label}>Transaction / Cheque no. <span className="font-normal normal-case">(optional)</span></label>
                  <input id="transactionRef" name="transactionRef" maxLength={LIMITS.transactionRef} value={txn} onChange={(e) => setTxn(e.target.value)} placeholder="UPI/4412908817" className={input} /></div>
                <div><label htmlFor="notes" className={label}>Notes <span className="font-normal normal-case">(optional)</span></label>
                  <textarea id="notes" name="notes" maxLength={LIMITS.notes} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Balance due within 30 days of booking." className={input} />
                  <p className="mt-1 text-right text-xs text-[#46544c]/70">{notes.length}/{LIMITS.notes}</p></div>

              </div>
            </Section>

            <button type="submit" disabled={pending || !ready}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0b3d20] py-4 text-base font-semibold text-white shadow-lg shadow-[#0b3d20]/20 transition hover:bg-[#0f5129] disabled:cursor-not-allowed disabled:opacity-50"
              style={{ borderBottom: `3px solid ${GOLD}` }}>
              {pending ? <Loader2 className="h-5 w-5 animate-spin" /> : <FileText className="h-5 w-5" />}
              {pending ? 'Generating… please wait' : 'Generate Receipt'}
            </button>
            <p className="-mt-4 text-center text-xs text-[#46544c]">The invoice PDF is sent to the email and WhatsApp number above.</p>
            {pending && (
              <div role="status" aria-live="polite" onWheel={(e) => e.preventDefault()} onTouchMove={(e) => e.preventDefault()} className="fixed inset-0 z-50 flex touch-none overscroll-none items-center justify-center bg-[#0b3d20]/40 p-6 backdrop-blur-sm">
                <div className="flex w-full max-w-xs flex-col items-center gap-3 rounded-2xl bg-white p-6 text-center shadow-2xl">
                  <Loader2 className="h-10 w-10 animate-spin text-[#d4a017]" />
                  <p className="text-base font-bold text-[#0b3d20]">Generating receipt…</p>
                  <p className="text-sm text-[#46544c]">Creating the PDF and emailing it. Please don&apos;t close this page.</p>
                </div>
              </div>
            )}
          </form>
        )}
      </main>
    </div>
  )
}
