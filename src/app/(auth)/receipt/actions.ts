'use server'

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { headers } from 'next/headers'
import { Ratelimit } from '@upstash/ratelimit'
import { redis } from '@/lib/redis'
import { createServiceClient } from '@/lib/supabase/server'
import { buildReceiptPdf } from '@/lib/receipt/pdf'
import { formatAmount, invoiceNumber, INVOICE_TAIL_RE, isLatin, PAYMENT_MODES, PAYMENT_TOWARDS, randomInvoiceTail } from '@/lib/receipt/format'

export interface DeliveryStatus { ok: boolean; message: string }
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

const istToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** 10-digit Indian numbers get 91; otherwise digits as typed (must include country code). */
function normalizeMobile(raw: string): string | null {
  let d = raw.replace(/\D/g, '')
  if (d.startsWith('0')) d = d.replace(/^0+/, '')
  if (d.length === 10) d = '91' + d
  return d.length >= 11 && d.length <= 15 ? d : null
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

async function sendEmail(to: string, name: string, invoiceNo: string, amount: number, pdf: Uint8Array, fileName: string): Promise<DeliveryStatus> {
  if (!process.env.RESEND_API_KEY) return { ok: false, message: 'Email is not configured.' }
  try {
    const { Resend } = await import('resend')
    const resend = new Resend(process.env.RESEND_API_KEY)
    const copyTo = (process.env.RECEIPT_COPY_EMAIL || 'info@bhuwanta.com').toLowerCase()
    const { error } = await resend.emails.send({
      from: process.env.RESEND_FROM_EMAIL || 'info@bhuwanta.com',
      to,
      // Office copy of every invoice (set RECEIPT_COPY_EMAIL to change it).
      ...(copyTo && copyTo !== to ? { bcc: copyTo } : {}),
      subject: `Payment invoice ${invoiceNo} - Bhuwanta`,
      html: `
        <div style="font-family:sans-serif;max-width:520px;margin:0 auto;border:1px solid #e8ecf2;border-radius:12px;overflow:hidden">
          <div style="background:#0b3d20;padding:22px 24px;border-bottom:3px solid #d4a017">
            <h2 style="color:#f2c230;margin:0;font-size:20px">Payment Invoice</h2>
          </div>
          <div style="padding:26px 24px;color:#46544c;font-size:15px;line-height:1.6">
            <p style="margin-top:0">Dear <strong style="color:#0b3d20">${esc(name)}</strong>,</p>
            <p>Thank you. We have received your payment of
              <strong style="color:#0b3d20">Rs. ${formatAmount(amount)}</strong>.
              Your invoice is attached to this email.</p>
            <p style="margin-bottom:0">Invoice No.:
              <strong style="color:#d4a017">${esc(invoiceNo)}</strong></p>
          </div>
        </div>`,
      attachments: [{ filename: fileName, content: Buffer.from(pdf).toString('base64') }],
    })
    return error ? { ok: false, message: error.message } : { ok: true, message: `Sent to ${to} (copy to info@bhuwanta.com)` }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : 'Email failed.' }
  }
}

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
    })
    const upJson = await up.json().catch(() => ({}))
    if (!up.ok || !upJson.id) {
      return { ok: false, message: upJson?.error?.message || 'Could not upload the invoice to WhatsApp.' }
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
      console.error('WhatsApp receipt template failed:', r.json?.error)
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
          ? `Not delivered. Template "${template}" failed (${templateError}) and this number has not messaged Bhuwanta in the last 24 hours.`
          : 'Not delivered: this number has not messaged Bhuwanta in the last 24 hours, and no approved WhatsApp template is set up yet.',
      }
    }
    return { ok: false, message: r.json?.error?.message || 'WhatsApp rejected the message.' }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : 'WhatsApp failed.' }
  }
}

export async function generateReceipt(formData: FormData): Promise<ReceiptResult> {
  // Honeypot: real visitors never see or fill this field.
  if (String(formData.get('website') ?? '') !== '') return { ok: false, error: 'Something went wrong. Please try again.' }

  const get = (k: string) => String(formData.get(k) ?? '').trim()
  const firstName = get('firstName')
  const surname = get('surname')
  const email = get('email').toLowerCase()
  const mobile = normalizeMobile(get('mobile'))
  const address = get('address')
  const projectName = get('projectName')
  const plotNo = get('plotNo')
  const location = get('location')
  const transactionRef = get('transactionRef')
  const notes = get('notes')
  const paymentTowards = get('paymentTowards')
  const paymentMode = get('paymentMode')
  const plotArea = get('plotArea')
  const amount = Math.round(Number(get('amount')) * 100) / 100
  const invoiceDate = get('invoiceDate')
  const shownTail = get('invoiceTail')

  const nameOk = (s: string) => s.length >= 1 && s.length <= 60 && /^[A-Za-z][A-Za-z .'-]*$/.test(s)
  if (!nameOk(firstName)) return { ok: false, error: 'Enter a valid first name (English letters).' }
  if (!nameOk(surname)) return { ok: false, error: 'Enter a valid surname (English letters).' }
  if (!mobile) return { ok: false, error: 'Enter a valid mobile number.' }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) return { ok: false, error: 'Enter a valid email address.' }
  if (projectName.length < 1 || projectName.length > 80) return { ok: false, error: 'Enter the project name.' }
  if (plotNo.length < 1 || plotNo.length > 30) return { ok: false, error: 'Enter the plot number.' }
  if (plotArea.length < 1 || plotArea.length > 40) return { ok: false, error: 'Enter the plot area.' }
  if (location.length < 1 || location.length > 80) return { ok: false, error: 'Choose the location.' }
  if (!(PAYMENT_TOWARDS as readonly string[]).includes(paymentTowards)) return { ok: false, error: 'Choose what the payment is towards.' }
  if (!(PAYMENT_MODES as readonly string[]).includes(paymentMode)) return { ok: false, error: 'Choose the payment mode.' }
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) return { ok: false, error: 'Enter a valid amount.' }
  // Date picker: today by default; past dates allowed (up to 2 years), never the future.
  const today = istToday()
  const earliest = new Date(Date.now() - 730 * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  if (!/^\d{4}-\d{2}-\d{2}$/.test(invoiceDate) || Number.isNaN(Date.parse(invoiceDate)) || invoiceDate > today || invoiceDate < earliest) {
    return { ok: false, error: 'Choose a valid invoice date (today or earlier).' }
  }
  if (address.length > 200 || transactionRef.length > 60 || notes.length > 300) {
    return { ok: false, error: 'One of the fields is too long.' }
  }
  if (![address, projectName, plotNo, plotArea, location, transactionRef, notes].every(isLatin)) {
    return { ok: false, error: 'Please type the details in English letters and numbers.' }
  }

  // Optional logo override: PNG/JPEG only, 1 MB max.
  let logo = await loadDefaultLogo()
  let customLogo = false
  const logoFile = formData.get('logo')
  if (logoFile instanceof File && logoFile.size > 0) {
    if (!['image/png', 'image/jpeg'].includes(logoFile.type) || logoFile.size > 1_000_000) {
      return { ok: false, error: 'Logo must be a PNG or JPG under 1 MB.' }
    }
    logo = `data:${logoFile.type};base64,${Buffer.from(await logoFile.arrayBuffer()).toString('base64')}`
    customLogo = true
  }

  // Rate limits (skipped only when Redis is not configured, e.g. local dev).
  const h = await headers()
  const ip = (h.get('x-forwarded-for') || '').split(',')[0].trim() || h.get('x-real-ip') || 'unknown'
  const checks = await Promise.all([
    perIp?.limit(ip), perEmail?.limit(email), perMobile?.limit(mobile), siteWide?.limit('all'),
  ])
  if (checks.some((c) => c && !c.success)) {
    return { ok: false, error: 'Too many invoices requested. Please try again later.' }
  }

  const customerName = `${firstName} ${surname}`
  const admin = createServiceClient()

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
    else if (error.code !== '23505') {
      console.error('payment_receipts insert failed:', error)
      return { ok: false, error: 'Could not save the invoice. Please try again.' }
    }
  }
  if (!invoiceNo) return { ok: false, error: 'Could not allocate an invoice number. Please try again.' }

  const pdf = buildReceiptPdf({
    receiptNo: invoiceNo, customerName, mobile: `+${mobile}`, address, projectName, plotNo, plotArea,
    location, amount, paymentTowards, paymentMode, transactionRef, notes,
    issuedAt: new Date(`${invoiceDate}T12:00:00+05:30`), logoDataUrl: logo, customLogo,
  })
  const fileName = `Bhuwanta-Invoice-${invoiceNo}.pdf`

  const [emailRes, waRes] = await Promise.all([
    sendEmail(email, customerName, invoiceNo, amount, pdf, fileName),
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
