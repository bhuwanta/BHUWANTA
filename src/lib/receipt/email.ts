import { mailer } from '@/lib/email/send'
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

/**
 * Sends the invoice PDF by email. Never throws: always resolves to a status.
 * The shared mailer retries temporary failures with one idempotency key, so a
 * retry can't produce a second email, and uses the SMTP accounts when Resend
 * cannot send (limit finished, outage).
 */
export async function sendInvoiceEmail(e: InvoiceEmail): Promise<DeliveryStatus> {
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

  const { data, error } = await mailer.emails.send(payload, { idempotencyKey: e.idempotencyKey })
  if (!error) return { ok: true, message: `Sent to ${e.to}`, id: data.id }
  console.error(`Invoice email ${e.invoiceNo} to ${e.to} failed:`, error.message)
  return { ok: false, message: 'The email could not be sent. Please check the address and use "Send email again".' }
}
