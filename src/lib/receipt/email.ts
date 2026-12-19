import { Resend } from 'resend'
import { formatAmount } from './format'

export interface DeliveryStatus { ok: boolean; message: string; id?: string }

export interface InvoiceEmail {
  to: string
  name: string
  invoiceNo: string
  amount: number
  pdf: Uint8Array
  fileName: string
  /**
   * Resend keeps an idempotency key for 24 h: a retry with the same key is
   * never delivered twice. Use a fresh key for a deliberate "send again".
   */
  idempotencyKey: string
  /** Office copy (bcc). Defaults to RECEIPT_COPY_EMAIL or info@bhuwanta.com. */
  copyTo?: string | null
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const ATTEMPTS = 4
const TIMEOUT_MS = 15_000
// Worth another try: rate limits, Resend-side errors, network failures, timeouts.
const RETRYABLE = new Set(['rate_limit_exceeded', 'application_error', 'internal_server_error', 'concurrent_idempotent_requests'])

/**
 * Sends the invoice PDF by email. Never throws: always resolves to a status.
 * Retries temporary failures (network, timeout, 429, 5xx) with backoff, using
 * one idempotency key so a retry can't produce a second email.
 */
export async function sendInvoiceEmail(e: InvoiceEmail): Promise<DeliveryStatus> {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) return { ok: false, message: 'Email is not configured.' }
  const from = process.env.RESEND_FROM_EMAIL || 'info@bhuwanta.com'
  const copyTo = (e.copyTo === undefined ? process.env.RECEIPT_COPY_EMAIL || 'info@bhuwanta.com' : e.copyTo || '').toLowerCase()
  const amount = `Rs. ${formatAmount(e.amount)}`

  const payload = {
    from: `Bhuwanta Developers <${from.replace(/^.*<|>.*$/g, '')}>`,
    to: [e.to],
    ...(copyTo && copyTo !== e.to.toLowerCase() ? { bcc: [copyTo] } : {}),
    replyTo: from.replace(/^.*<|>.*$/g, ''),
    subject: `Payment invoice ${e.invoiceNo} - Bhuwanta Developers`,
    text: `Dear ${e.name},\n\nThank you. We have received your payment of ${amount}.\nYour invoice ${e.invoiceNo} is attached to this email.\n\nBhuwanta Developers`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;border:1px solid #e8ecf2;border-radius:12px;overflow:hidden">
        <div style="background:#0b3d20;padding:22px 24px;border-bottom:3px solid #d4a017">
          <h2 style="color:#f2c230;margin:0;font-size:20px">Payment Invoice</h2>
        </div>
        <div style="padding:26px 24px;color:#46544c;font-size:15px;line-height:1.6">
          <p style="margin-top:0">Dear <strong style="color:#0b3d20">${esc(e.name)}</strong>,</p>
          <p>Thank you. We have received your payment of <strong style="color:#0b3d20">${esc(amount)}</strong>.
            Your invoice is attached to this email.</p>
          <p style="margin-bottom:0">Invoice No.: <strong style="color:#b8860b">${esc(e.invoiceNo)}</strong></p>
        </div>
        <div style="background:#0b3d20;color:#fff;font-size:12px;text-align:center;padding:10px">Bhuwanta Developers Pvt. Ltd.</div>
      </div>`,
    attachments: [{ filename: e.fileName, content: Buffer.from(e.pdf).toString('base64'), contentType: 'application/pdf' }],
  }

  const resend = new Resend(apiKey)
  let last = 'unknown error'
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      const res = await Promise.race([
        resend.emails.send(payload, { idempotencyKey: e.idempotencyKey }),
        sleep(TIMEOUT_MS).then(() => { throw new Error('timeout') }),
      ])
      if (!res.error) return { ok: true, message: `Sent to ${e.to}`, id: res.data?.id }
      const err = res.error as { name?: string; message?: string; statusCode?: number | null }
      last = `${err.name ?? 'error'}: ${err.message ?? ''}`
      const retry = RETRYABLE.has(err.name ?? '') || (err.statusCode ?? 0) >= 500 || err.statusCode === 429
      if (!retry) break
    } catch (x) {
      last = x instanceof Error ? x.message : String(x) // network failure or timeout: retry
    }
    if (attempt < ATTEMPTS) await sleep(500 * 3 ** (attempt - 1)) // 0.5s, 1.5s, 4.5s
  }
  console.error(`Invoice email ${e.invoiceNo} to ${e.to} failed:`, last)
  return { ok: false, message: 'The email could not be sent. Please check the address and use "Send email again".' }
}
