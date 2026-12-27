import { mailer } from '@/lib/email/send'

/** Server-only senders for the Bulk Sender: Resend email and WhatsApp (bot number). */

const GRAPH = 'https://graph.facebook.com/v21.0'

export function emailConfigured(): boolean {
  return !!process.env.RESEND_API_KEY
}

export interface OutgoingEmail { to: string; subject: string; html: string; text: string }

function fromAddress(): string {
  const f = process.env.RESEND_FROM_EMAIL || 'noreply@bhuwanta.com'
  return f.includes('<') ? f : `Bhuwanta Developers <${f}>`
}

/**
 * Sends in batches of 100 (Resend's limit). One result per email, in order.
 * When Resend's limit is finished, the batch goes out through the SMTP accounts: `via` then says from which address.
 */
export async function sendEmails(emails: OutgoingEmail[]): Promise<{ ok: boolean; error?: string; id?: string; via?: string }[]> {
  const from = fromAddress()
  const results: { ok: boolean; error?: string; id?: string; via?: string }[] = []
  for (let i = 0; i < emails.length; i += 100) {
    const sent = await mailer.sendBatch(emails.slice(i, i + 100).map((e) => ({ from, to: e.to, subject: e.subject, html: e.html, text: e.text })))
    sent.forEach((r) => results.push(r.error ? { ok: false, error: r.error.message } : { ok: true, id: r.data.id, via: r.data.via }))
  }
  return results
}

export function whatsappConfigured(): boolean {
  return !!process.env.WHATSAPP_ACCESS_TOKEN && !!process.env.WHATSAPP_PHONE_NUMBER_ID
}

/** Free-form text from the bot number. Only works inside the customer's 24-hour window. `to` = digits with country code. */
export async function sendWhatsAppText(to: string, body: string): Promise<{ ok: boolean; error?: string }> {
  if (!whatsappConfigured()) return { ok: false, error: 'The WhatsApp bot is not set up (WHATSAPP_ACCESS_TOKEN / WHATSAPP_PHONE_NUMBER_ID).' }
  try {
    const res = await fetch(`${GRAPH}/${encodeURIComponent(process.env.WHATSAPP_PHONE_NUMBER_ID as string)}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { body: body.slice(0, 4000), preview_url: false } }),
    })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      return { ok: false, error: String(data?.error?.message || `WhatsApp error ${res.status}`) }
    }
    return { ok: true }
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Could not reach WhatsApp' }
  }
}

/** Approved template name used outside the 24-hour window (one body variable = the message text). */
export const BULK_TEMPLATE_NAME = process.env.WHATSAPP_BULK_TEMPLATE || 'crm_bulk_message'

export async function sendWhatsAppTemplate(to: string, text: string): Promise<{ ok: boolean; error?: string }> {
  if (!whatsappConfigured()) return { ok: false, error: 'The WhatsApp bot is not set up (WHATSAPP_ACCESS_TOKEN / WHATSAPP_PHONE_NUMBER_ID).' }
  try {
    const res = await fetch(`${GRAPH}/${encodeURIComponent(process.env.WHATSAPP_PHONE_NUMBER_ID as string)}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp', to, type: 'template',
        template: { name: BULK_TEMPLATE_NAME, language: { code: process.env.WHATSAPP_BULK_TEMPLATE_LANG || 'en' },
          components: [{ type: 'body', parameters: [{ type: 'text', text: text.replace(/[\n\t]+/g, ' ').replace(/ {5,}/g, '    ').slice(0, 1024) }] }] },
      }),
    })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      return { ok: false, error: String(data?.error?.message || `WhatsApp error ${res.status}`) }
    }
    return { ok: true }
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Could not reach WhatsApp' }
  }
}
