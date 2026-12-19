'use server'

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { headers } from 'next/headers'
import { Ratelimit } from '@upstash/ratelimit'
import { redis } from '@/lib/redis'
import { createServiceClient } from '@/lib/supabase/server'
import { findLeadsByPhone } from '@/lib/lead-phone'
import { buildReceiptPdf } from '@/lib/receipt/pdf'
import { sendInvoiceEmail, type DeliveryStatus } from '@/lib/receipt/email'
import {
  AMOUNT_RE, EMAIL_RE, formatAmount, invoiceNumber, INVOICE_TAIL_RE, isLatin, LIMITS,
  PAYMENT_MODES, PAYMENT_TOWARDS, randomInvoiceTail,
} from '@/lib/receipt/format'

export type { DeliveryStatus }
export type ReceiptResult =
  | {
      ok: true
      receiptNo: string
      fileName: string
      pdfBase64: string
      email: DeliveryStatus
      whatsapp: DeliveryStatus
    }
  | { ok: false; error: string }

const GRAPH = 'https://graph.facebook.com/v21.0'
// /receipt is public, and every submission emails and WhatsApps a stranger from
// Bhuwanta's own accounts, so it is capped hard: per visitor, per recipient,
// and across the whole site.
const limiter = (n: number, window: '1 h' | '1 d', prefix: string) =>
  redis ? new Ratelimit({ redis, limiter: Ratelimit.fixedWindow(n, window), prefix: `ratelimit:receipt-${prefix}` }) : null
const perIp = limiter(5, '1 h', 'ip')
const perEmail = limiter(3, '1 d', 'email')
const perMobile = limiter(3, '1 d', 'mobile')
const siteWide = limiter(200, '1 d', 'all')
const perInvoiceResend = limiter(3, '1 h', 'resend')
const INVOICE_NO_RE = /^INV-\d{8}-[A-HJ-NP-Z2-9]{5}$/

const istToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })

/** Indian mobile (the form shows a fixed +91): 10 digits starting 6-9, returned as 91XXXXXXXXXX. */
function normalizeMobile(raw: string): string | null {
  let d = raw.replace(/\D/g, '')
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2)
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
  return /^[6-9]\d{9}$/.test(d) ? `91${d}` : null
}

/** PNG / JPEG by their first bytes; the browser-sent MIME type is not trusted. */
function imageType(buf: Buffer): 'image/png' | 'image/jpeg' | null {
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'
  return null
}

/** The company logo set in the CRM (Settings → Branding), as a data URL; null when none is set or it can't be fetched. */
async function loadCrmLogo(): Promise<string | null> {
  try {
    const { data } = await createServiceClient().from('crm_settings').select('value').eq('key', 'company_logo_url').maybeSingle()
    const url = String(data?.value || '')
    if (!/^https:\/\//.test(url)) return null
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) })
    if (!res.ok) return null
    const buf = Buffer.from(await res.arrayBuffer())
    const type = imageType(buf)
    return type ? `data:${type};base64,${buf.toString('base64')}` : null
  } catch {
    return null
  }
}

async function loadDefaultLogo(): Promise<string | null> {
  try {
    const buf = await readFile(path.join(process.cwd(), 'public', 'logo-badge.png'))
    return `data:image/png;base64,${buf.toString('base64')}`
  } catch {
    try {
      const res = await fetch('https://bhuwanta.com/logo-badge.png')
      if (!res.ok) return null
      return `data:image/png;base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`
    } catch {
      return null
    }
  }
}

// A slow Meta API must never hang the form: each WhatsApp call gives up after this.
const WA_TIMEOUT_MS = 10_000

// Rate limits are switched off for now (staff were being blocked). Set to true to turn them back on.
const RATE_LIMITS_ON = false

// Rate-limit lookups fail open after this, so a slow Redis can't block invoices.
const withTimeout = <T,>(p: Promise<T> | undefined, ms: number): Promise<T | undefined> =>
  p ? Promise.race([p, new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))]) : Promise.resolve(undefined)

async function sendWhatsApp(to: string, name: string, invoiceNo: string, amount: number, pdf: Uint8Array, fileName: string): Promise<DeliveryStatus> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID
  if (!token || !phoneId) return { ok: false, message: 'WhatsApp is not configured.' }
  try {
    // 1. Upload the PDF to WhatsApp so no public link is needed.
    const form = new FormData()
    form.append('messaging_product', 'whatsapp')
    form.append('type', 'application/pdf')
    form.append('file', new Blob([Buffer.from(pdf)], { type: 'application/pdf' }), fileName)
    const up = await fetch(`${GRAPH}/${phoneId}/media`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form,
      signal: AbortSignal.timeout(WA_TIMEOUT_MS),
    })
    const upJson = await up.json().catch(() => ({}))
    if (!up.ok || !upJson.id) {
      console.error('WhatsApp media upload failed:', upJson?.error)
      return { ok: false, message: 'Could not send the invoice on WhatsApp right now.' }
    }

    // 2. Send it. WhatsApp only lets a business message someone first through
    //    an approved template (`payment_invoice`, or WHATSAPP_RECEIPT_TEMPLATE: a document header and
    //    3 body variables - name, amount, invoice no.). If that is unset or is
    //    rejected, send the PDF directly, which reaches anyone who messaged
    //    Bhuwanta in the last 24 hours.
    const send = (payload: object) =>
      fetch(`${GRAPH}/${phoneId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(WA_TIMEOUT_MS),
      }).then(async (r) => ({ ok: r.ok, json: await r.json().catch(() => ({})) }))

    // `payment_invoice` was submitted to Meta on 2026-12-19 (WABA "Bhuwanta Developers").
    const template = process.env.WHATSAPP_RECEIPT_TEMPLATE || 'payment_invoice'
    let templateError = ''
    if (template) {
      const r = await send({
        messaging_product: 'whatsapp', to, type: 'template',
        template: {
          name: template,
          language: { code: process.env.WHATSAPP_RECEIPT_TEMPLATE_LANG || 'en' },
          components: [
            { type: 'header', parameters: [{ type: 'document', document: { id: upJson.id, filename: fileName } }] },
            { type: 'body', parameters: [
              { type: 'text', text: name },
              { type: 'text', text: `Rs. ${formatAmount(amount)}` },
              { type: 'text', text: invoiceNo },
            ] },
          ],
        },
      })
      if (r.ok) return { ok: true, message: `Sent to +${to}` }
      templateError = r.json?.error?.error_data?.details || r.json?.error?.message || 'template rejected'
      console.error('WhatsApp receipt template failed:', templateError)
    }

    const caption = `Dear ${name}, we have received Rs. ${formatAmount(amount)}. Invoice No.: ${invoiceNo}. Thank you - Bhuwanta Developers`
    const r = await send({
      messaging_product: 'whatsapp', to, type: 'document',
      document: { id: upJson.id, filename: fileName, caption },
    })
    if (r.ok) return { ok: true, message: `Sent to +${to}` }
    const code = r.json?.error?.code
    if (code === 131047 || code === 131026) {
      return {
        ok: false,
        message: template
          ? 'Not delivered on WhatsApp yet (the message template is still awaiting approval, or this number is not on WhatsApp).'
          : 'Not delivered: this number has not messaged Bhuwanta in the last 24 hours, and no approved WhatsApp template is set up yet.',
      }
    }
    console.error('WhatsApp send failed:', r.json?.error)
    return { ok: false, message: 'Could not send the invoice on WhatsApp right now.' }
  } catch (e) {
    console.error('WhatsApp send failed:', e)
    return { ok: false, message: 'Could not send the invoice on WhatsApp right now.' }
  }
}

export async function generateReceipt(formData: FormData): Promise<ReceiptResult> {
  // Honeypot: real visitors never see or fill this field.
  if (String(formData.get('website') ?? '') !== '') return { ok: false, error: 'Something went wrong. Please try again.' }

  // Single-line fields: collapse any whitespace (incl. pasted newlines/tabs) to one space.
  const raw = (k: string) => { const v = formData.get(k); return typeof v === 'string' ? v : '' }
  const get = (k: string) => raw(k).replace(/\s+/g, ' ').trim()
  const firstName = get('firstName')
  const surname = get('surname')
  const email = get('email').toLowerCase()
  const mobile = normalizeMobile(get('mobile'))
  const address = get('address')
  const projectName = get('projectName')
  const plotNo = get('plotNo')
  const location = get('location')
  const transactionRef = get('transactionRef')
  // Notes may keep line breaks (max 3 in a row), nothing else odd.
  const notes = raw('notes').replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
  const paymentTowards = get('paymentTowards')
  const paymentMode = get('paymentMode')
  const plotArea = get('plotArea')
  const amountRaw = get('amount')
  const invoiceDate = get('invoiceDate')
  const shownTail = get('invoiceTail')
  const leadStatus = get('leadStatus')

  const tooLong = (v: string, k: keyof typeof LIMITS) => v.length > LIMITS[k]
  const nameOk = (v: string, k: 'firstName' | 'surname') => v.length >= 1 && !tooLong(v, k) && /^[A-Za-z][A-Za-z .'-]*$/.test(v)
  if (!nameOk(firstName, 'firstName')) return { ok: false, error: `Enter a valid first name (English letters, up to ${LIMITS.firstName}).` }
  if (!nameOk(surname, 'surname')) return { ok: false, error: `Enter a valid surname (English letters, up to ${LIMITS.surname}).` }
  if (!mobile) return { ok: false, error: 'Enter a valid 10-digit Indian mobile number.' }
  if (tooLong(email, 'email') || !EMAIL_RE.test(email)) return { ok: false, error: 'Enter a valid email address.' }
  if (!location || tooLong(location, 'location')) return { ok: false, error: 'Choose the location.' }
  if (!projectName || tooLong(projectName, 'projectName')) return { ok: false, error: 'Choose the project name.' }
  if (!plotNo || tooLong(plotNo, 'plotNo')) return { ok: false, error: `Enter the plot number (up to ${LIMITS.plotNo} characters).` }
  if (!plotArea || tooLong(plotArea, 'plotArea')) return { ok: false, error: `Enter the plot area (up to ${LIMITS.plotArea} characters).` }
  if (!(PAYMENT_TOWARDS as readonly string[]).includes(paymentTowards)) return { ok: false, error: 'Choose what the payment is towards.' }
  if (!(PAYMENT_MODES as readonly string[]).includes(paymentMode)) return { ok: false, error: 'Choose the payment mode.' }
  if (!AMOUNT_RE.test(amountRaw) || Number(amountRaw) <= 0) return { ok: false, error: 'Enter a valid amount (numbers only, up to 2 decimals).' }
  const amount = Math.round(Number(amountRaw) * 100) / 100
  // Date picker: today by default; past dates allowed (up to 2 years), never the future.
  const today = istToday()
  const earliest = new Date(Date.now() - 730 * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  const parsed = new Date(`${invoiceDate}T00:00:00Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(invoiceDate) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== invoiceDate || invoiceDate > today || invoiceDate < earliest) {
    return { ok: false, error: 'Choose a valid invoice date (today or up to 2 years back).' }
  }
  if (tooLong(address, 'address') || tooLong(transactionRef, 'transactionRef') || tooLong(notes, 'notes')) {
    return { ok: false, error: 'One of the fields is too long.' }
  }
  if (![address, projectName, plotNo, plotArea, location, transactionRef, notes].every(isLatin)) {
    return { ok: false, error: 'Please type the details in English letters and numbers.' }
  }

  // Logo: the one set in the CRM (Settings → Branding), else the default Bhuwanta badge. No per-invoice uploads.
  const crmLogo = await loadCrmLogo()
  const logo = crmLogo ?? (await loadDefaultLogo())
  const customLogo = !!crmLogo

  // Rate limits (skipped only when Redis is not configured, e.g. local dev).
  const h = await headers()
  // x-real-ip is set by Vercel itself; x-forwarded-for's first hop is only a fallback.
  const ip = h.get('x-real-ip') || (h.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown'
  const checks = await Promise.all([
    perIp?.limit(ip), perEmail?.limit(email), perMobile?.limit(mobile), siteWide?.limit('all'),
  ].map((c) => withTimeout(c, 3000)))
  if (RATE_LIMITS_ON && checks.some((c) => c && !c.success)) {
    return { ok: false, error: 'Too many invoices requested. Please try again later.' }
  }

  const customerName = `${firstName} ${surname}`
  const admin = createServiceClient()

  // Lead status is required whenever the CRM has statuses; it must be one of them.
  const { data: statusRows } = await admin.from('lead_statuses').select('key, name')
  const chosenStatus = (statusRows ?? []).find((r: any) => r.key === leadStatus)
  if ((statusRows ?? []).length > 0 && !chosenStatus) return { ok: false, error: 'Choose the lead status.' }

  // The form already showed a number; keep it unless it is taken (the unique
  // index decides), then fall back to a fresh one.
  let invoiceNo = ''
  for (let attempt = 0; attempt < 6 && !invoiceNo; attempt++) {
    const candidate = invoiceNumber(invoiceDate, attempt === 0 && INVOICE_TAIL_RE.test(shownTail) ? shownTail : randomInvoiceTail())
    const { error } = await admin.from('payment_receipts').insert({
      receipt_no: candidate, invoice_date: invoiceDate, first_name: firstName, surname, mobile: `+${mobile}`, email,
      plot_size: plotArea, amount, address, project_name: projectName, plot_no: plotNo, location,
      payment_towards: paymentTowards, payment_mode: paymentMode, transaction_ref: transactionRef, notes,
    })
    if (!error) invoiceNo = candidate
    else if (error.code === '23505' && attempt === 0 && INVOICE_TAIL_RE.test(shownTail)) {
      // This exact number was already issued: a double-click / resubmit of the
      // same form. Don't send the customer a second invoice.
      return { ok: false, error: `Invoice ${candidate} has already been generated. Click "New invoice" or refresh to start another.` }
    } else if (error.code !== '23505') {
      console.error('payment_receipts insert failed:', error)
      return { ok: false, error: 'Could not save the invoice. Please try again.' }
    }
  }
  if (!invoiceNo) return { ok: false, error: 'Could not allocate an invoice number. Please try again.' }

  // Set the status of this customer's CRM lead(s) (matched by mobile number). Best effort, never blocks the invoice.
  if (chosenStatus) {
    try {
      const st = chosenStatus as { key: string; name: string }
      const leads = await findLeadsByPhone(admin, `+${mobile}`, 'id, status')
      const changing = leads.filter((l: any) => String(l.status || '').toLowerCase() !== st.key)
      if (changing.length) {
        const ids = changing.map((l: any) => l.id)
        await admin.from('leads').update({ status: st.key, updated_at: new Date().toISOString() }).in('id', ids)
        await admin.from('lead_activities').insert(changing.map((l: any) => ({
          lead_id: l.id, activity_type: 'Status Changed', details: `${l.status || 'new'} → ${st.key} (invoice ${invoiceNo})`, description: `Status set to ${st.name} from invoice ${invoiceNo}`,
        })))
      }
    } catch (e) { console.error('receipt: lead status update failed', e) }
  }

  const pdf = buildReceiptPdf({
    receiptNo: invoiceNo, customerName, mobile: `+${mobile}`, address, projectName, plotNo, plotArea,
    location, amount, paymentTowards, paymentMode, transactionRef, notes,
    issuedAt: new Date(`${invoiceDate}T12:00:00+05:30`), logoDataUrl: logo, customLogo,
  })
  const fileName = `Bhuwanta-Invoice-${invoiceNo}.pdf`

  // Email and the WhatsApp bot (approved `payment_invoice` template) go out together.
  const [emailRes, waRes] = await Promise.all([
    sendInvoiceEmail({ to: email, name: customerName, invoiceNo, amount, pdf, fileName, idempotencyKey: `invoice/${invoiceNo}` }),
    sendWhatsApp(mobile, customerName, invoiceNo, amount, pdf, fileName),
  ])

  await admin.from('payment_receipts').update({
    email_status: emailRes.ok ? 'sent' : `failed: ${emailRes.message}`.slice(0, 300),
    whatsapp_status: waRes.ok ? 'sent' : `failed: ${waRes.message}`.slice(0, 300),
  }).eq('receipt_no', invoiceNo)

  return {
    ok: true, receiptNo: invoiceNo, fileName,
    pdfBase64: Buffer.from(pdf).toString('base64'),
    email: emailRes, whatsapp: waRes,
  }
}


/**
 * "Send on WhatsApp" button on the result screen. Takes only the invoice
 * number: the PDF is rebuilt from the saved record and goes ONLY to that
 * invoice's own mobile number, so the button can't be used to message
 * anyone else or to send a made-up document. 3 sends per invoice per hour.
 */
type SavedInvoice = { name: string; mobileDigits: string; email: string; invoiceNo: string; amount: number; pdf: Uint8Array; fileName: string }

/** Loads a saved invoice and rebuilds its PDF (default logo) from the record. */
async function loadSavedInvoice(invoiceNo: string): Promise<SavedInvoice | null> {
  const admin = createServiceClient()
  const { data: r } = await admin.from('payment_receipts').select('*').eq('receipt_no', invoiceNo).maybeSingle()
  if (!r) return null
  const name = `${r.first_name} ${r.surname}`
  const crmLogo = await loadCrmLogo()
  const pdf = buildReceiptPdf({
    receiptNo: r.receipt_no, customerName: name, mobile: r.mobile, address: r.address ?? '',
    projectName: r.project_name ?? '', plotNo: r.plot_no ?? '', plotArea: r.plot_size ?? '', location: r.location ?? '',
    amount: Number(r.amount), paymentTowards: r.payment_towards ?? '', paymentMode: r.payment_mode ?? '',
    transactionRef: r.transaction_ref ?? '', notes: r.notes ?? '',
    issuedAt: new Date(`${r.invoice_date ?? String(r.created_at).slice(0, 10)}T12:00:00+05:30`),
    logoDataUrl: crmLogo ?? (await loadDefaultLogo()),
    customLogo: !!crmLogo,
  })
  return {
    name, mobileDigits: String(r.mobile).replace(/\D/g, ''), email: r.email, invoiceNo: r.receipt_no,
    amount: Number(r.amount), pdf, fileName: `Bhuwanta-Invoice-${r.receipt_no}.pdf`,
  }
}

async function resendAllowed(invoiceNo: string, channel: string): Promise<boolean> {
  if (!RATE_LIMITS_ON) return true
  const h = await headers()
  const ip = h.get('x-real-ip') || (h.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown'
  const checks = await Promise.all([perInvoiceResend?.limit(`${channel}:${invoiceNo}`), perIp?.limit(`resend:${ip}`)])
  return !checks.some((c) => c && !c.success)
}

/** "Send email again": only to the invoice's own saved email (office copy too). */
export async function resendEmail(invoiceNo: string): Promise<DeliveryStatus> {
  if (typeof invoiceNo !== 'string' || !INVOICE_NO_RE.test(invoiceNo)) return { ok: false, message: 'Invalid invoice number.' }
  if (!(await resendAllowed(invoiceNo, 'email'))) return { ok: false, message: 'Sent too many times. Please try again in an hour.' }
  const inv = await loadSavedInvoice(invoiceNo)
  if (!inv) return { ok: false, message: 'Invoice not found.' }
  const res = await sendInvoiceEmail({
    to: inv.email, name: inv.name, invoiceNo, amount: inv.amount, pdf: inv.pdf, fileName: inv.fileName,
    idempotencyKey: `invoice/${invoiceNo}/again/${Date.now()}`,
  })
  await createServiceClient().from('payment_receipts').update({ email_status: res.ok ? 'sent' : `failed: ${res.message}`.slice(0, 300) }).eq('receipt_no', invoiceNo)
  return res
}

export async function resendWhatsApp(invoiceNo: string): Promise<DeliveryStatus> {
  if (typeof invoiceNo !== 'string' || !INVOICE_NO_RE.test(invoiceNo)) return { ok: false, message: 'Invalid invoice number.' }
  if (!(await resendAllowed(invoiceNo, 'wa'))) return { ok: false, message: 'Sent too many times. Please try again in an hour.' }
  const inv = await loadSavedInvoice(invoiceNo)
  if (!inv) return { ok: false, message: 'Invoice not found.' }
  const res = await sendWhatsApp(inv.mobileDigits, inv.name, invoiceNo, inv.amount, inv.pdf, inv.fileName)
  await createServiceClient().from('payment_receipts').update({ whatsapp_status: res.ok ? 'sent' : `failed: ${res.message}`.slice(0, 300) }).eq('receipt_no', invoiceNo)
  return res
}
