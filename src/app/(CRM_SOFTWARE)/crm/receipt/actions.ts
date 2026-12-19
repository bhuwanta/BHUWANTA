'use server'

import { randomInt } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { requireCrmAction } from '@/lib/auth/permissions'
import { createServiceClient } from '@/lib/supabase/server'
import { buildReceiptPdf } from '@/lib/receipt/pdf'
import { formatAmount, PLOT_UNITS } from '@/lib/receipt/format'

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
// No 0/O/1/I so a voucher number read over the phone is never ambiguous.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function newReceiptNo(): string {
  const now = new Date()
  const yymm = `${String(now.getFullYear()).slice(2)}${String(now.getMonth() + 1).padStart(2, '0')}`
  let tail = ''
  for (let i = 0; i < 6; i++) tail += ALPHABET[randomInt(ALPHABET.length)]
  return `BHW-${yymm}-${tail}`
}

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
    const buf = await readFile(path.join(process.cwd(), 'public', 'logo-receipt.png'))
    return `data:image/png;base64,${buf.toString('base64')}`
  } catch {
    try {
      const res = await fetch('https://bhuwanta.com/logo-receipt.png')
      if (!res.ok) return null
      return `data:image/png;base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`
    } catch {
      return null
    }
  }
}

async function sendEmail(to: string, name: string, receiptNo: string, amount: number, pdf: Uint8Array, fileName: string): Promise<DeliveryStatus> {
  if (!process.env.RESEND_API_KEY) return { ok: false, message: 'Email is not configured.' }
  try {
    const { Resend } = await import('resend')
    const resend = new Resend(process.env.RESEND_API_KEY)
    const { error } = await resend.emails.send({
      from: process.env.RESEND_FROM_EMAIL || 'info@bhuwanta.com',
      to,
      subject: `Payment receipt ${receiptNo} - Bhuwanta`,
      html: `
        <div style="font-family:sans-serif;max-width:520px;margin:0 auto;border:1px solid #e8ecf2;border-radius:12px;overflow:hidden">
          <div style="background:#0f1d33;padding:22px 24px;border-bottom:3px solid #c4a55a">
            <h2 style="color:#fff;margin:0;font-size:20px">Payment Receipt</h2>
          </div>
          <div style="padding:26px 24px;color:#5a6a82;font-size:15px;line-height:1.6">
            <p style="margin-top:0">Dear <strong style="color:#0f1d33">${esc(name)}</strong>,</p>
            <p>Thank you. We have received your payment of
              <strong style="color:#0f1d33">Rs. ${formatAmount(amount)}</strong>.
              Your receipt is attached to this email.</p>
            <p style="margin-bottom:0">Payment Voucher No.:
              <strong style="color:#c4a55a">${esc(receiptNo)}</strong></p>
          </div>
        </div>`,
      attachments: [{ filename: fileName, content: Buffer.from(pdf).toString('base64') }],
    })
    return error ? { ok: false, message: error.message } : { ok: true, message: `Sent to ${to}` }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : 'Email failed.' }
  }
}

async function sendWhatsApp(to: string, name: string, receiptNo: string, amount: number, pdf: Uint8Array, fileName: string): Promise<DeliveryStatus> {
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
      return { ok: false, message: upJson?.error?.message || 'Could not upload the receipt to WhatsApp.' }
    }

    // 2. Send it. An approved template (WHATSAPP_RECEIPT_TEMPLATE) is required
    //    to start a conversation; without one, WhatsApp only delivers if the
    //    customer messaged in the last 24 hours.
    const template = process.env.WHATSAPP_RECEIPT_TEMPLATE
    const caption = `Dear ${name}, we have received Rs. ${formatAmount(amount)}. Payment Voucher No.: ${receiptNo}. Thank you - Bhuwanta`
    const payload = template
      ? {
          messaging_product: 'whatsapp', to, type: 'template',
          template: {
            name: template,
            language: { code: process.env.WHATSAPP_RECEIPT_TEMPLATE_LANG || 'en' },
            components: [
              { type: 'header', parameters: [{ type: 'document', document: { id: upJson.id, filename: fileName } }] },
              { type: 'body', parameters: [
                { type: 'text', text: name },
                { type: 'text', text: `Rs. ${formatAmount(amount)}` },
                { type: 'text', text: receiptNo },
              ] },
            ],
          },
        }
      : {
          messaging_product: 'whatsapp', to, type: 'document',
          document: { id: upJson.id, filename: fileName, caption },
        }
    const res = await fetch(`${GRAPH}/${phoneId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const json = await res.json().catch(() => ({}))
    if (res.ok) return { ok: true, message: `Sent to +${to}` }
    const code = json?.error?.code
    if (code === 131047 || code === 131026) {
      return { ok: false, message: 'Not delivered: this number has not messaged Bhuwanta in the last 24 hours, so WhatsApp needs an approved template to reach them (or they are not on WhatsApp).' }
    }
    return { ok: false, message: json?.error?.message || 'WhatsApp rejected the message.' }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : 'WhatsApp failed.' }
  }
}

export async function generateReceipt(formData: FormData): Promise<ReceiptResult> {
  let staff
  try {
    staff = await requireCrmAction()
  } catch {
    return { ok: false, error: 'You are not signed in to the CRM.' }
  }

  const get = (k: string) => String(formData.get(k) ?? '').trim()
  const firstName = get('firstName')
  const surname = get('surname')
  const email = get('email').toLowerCase()
  const mobile = normalizeMobile(get('mobile'))
  const sizeNum = Number(get('plotSize'))
  const unit = get('plotUnit')
  const amount = Math.round(Number(get('amount')) * 100) / 100

  const nameOk = (s: string) => s.length >= 1 && s.length <= 60 && /^[\p{L}][\p{L} .'-]*$/u.test(s)
  if (!nameOk(firstName)) return { ok: false, error: 'Enter a valid first name.' }
  if (!nameOk(surname)) return { ok: false, error: 'Enter a valid surname.' }
  if (!mobile) return { ok: false, error: 'Enter a valid mobile number.' }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) return { ok: false, error: 'Enter a valid email address.' }
  if (!Number.isFinite(sizeNum) || sizeNum <= 0 || sizeNum > 1_000_000) return { ok: false, error: 'Enter a valid plot size.' }
  if (!(PLOT_UNITS as readonly string[]).includes(unit)) return { ok: false, error: 'Choose a plot size unit.' }
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) return { ok: false, error: 'Enter a valid amount.' }

  // Optional logo override: PNG/JPEG only, 1 MB max.
  let logo = await loadDefaultLogo()
  const logoFile = formData.get('logo')
  if (logoFile instanceof File && logoFile.size > 0) {
    if (!['image/png', 'image/jpeg'].includes(logoFile.type) || logoFile.size > 1_000_000) {
      return { ok: false, error: 'Logo must be a PNG or JPG under 1 MB.' }
    }
    logo = `data:${logoFile.type};base64,${Buffer.from(await logoFile.arrayBuffer()).toString('base64')}`
  }

  const plotSize = `${sizeNum.toLocaleString('en-IN', { maximumFractionDigits: 2 })} ${unit}`
  const admin = createServiceClient()

  // Voucher numbers are random; the unique index decides, we just retry.
  let receiptNo = ''
  for (let attempt = 0; attempt < 6 && !receiptNo; attempt++) {
    const candidate = newReceiptNo()
    const { error } = await admin.from('payment_receipts').insert({
      receipt_no: candidate, first_name: firstName, surname, mobile: `+${mobile}`,
      email, plot_size: plotSize, amount, created_by: staff.id,
    })
    if (!error) receiptNo = candidate
    else if (error.code !== '23505') {
      console.error('payment_receipts insert failed:', error)
      return { ok: false, error: 'Could not save the receipt. Please try again.' }
    }
  }
  if (!receiptNo) return { ok: false, error: 'Could not allocate a voucher number. Please try again.' }

  const pdf = buildReceiptPdf({
    receiptNo, firstName, surname, mobile: `+${mobile}`, email, plotSize, amount,
    issuedAt: new Date(), logoDataUrl: logo,
  })
  const fileName = `Bhuwanta-Receipt-${receiptNo}.pdf`
  const fullName = `${firstName} ${surname}`

  const [emailRes, waRes] = await Promise.all([
    sendEmail(email, fullName, receiptNo, amount, pdf, fileName),
    sendWhatsApp(mobile, fullName, receiptNo, amount, pdf, fileName),
  ])

  await admin.from('payment_receipts').update({
    email_status: emailRes.ok ? 'sent' : `failed: ${emailRes.message}`.slice(0, 300),
    whatsapp_status: waRes.ok ? 'sent' : `failed: ${waRes.message}`.slice(0, 300),
  }).eq('receipt_no', receiptNo)

  return {
    ok: true, receiptNo, fileName,
    pdfBase64: Buffer.from(pdf).toString('base64'),
    email: emailRes, whatsapp: waRes,
  }
}
