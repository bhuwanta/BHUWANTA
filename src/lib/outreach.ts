import { phoneMatchKey } from './lead-phone'

/**
 * Messaging leads (Bulk Sender). Shared by client and server.
 * - Email: fully custom, sent automatically (Resend).
 * - WhatsApp: automatic through the bot number inside WhatsApp's free 24-hour window, or custom text
 *   opened in the staff member's own WhatsApp (they press Send).
 * - SMS: switched off for now.
 */

export interface OutreachLead {
  id: string
  name?: string | null
  phone?: string | null
  email?: string | null
  project?: string | null
}

/** {name} → first name, {full_name}, {project}. Unknown tokens are left as typed. */
export function personalize(text: string, lead: Pick<OutreachLead, 'name' | 'project'>): string {
  const full = String(lead.name || '').trim()
  const first = full.split(/\s+/)[0] || ''
  return String(text || '')
    .replace(/\{full_name\}/gi, full || 'there')
    .replace(/\{name\}/gi, first || 'there')
    .replace(/\{project\}/gi, String(lead.project || '').trim() || 'our project')
}

export const PERSONALIZE_HINT = 'Use {name} for the first name and {project} for their project.'

/** wa.me link that opens a chat with the text typed in, or null without a valid number. */
export function whatsappChatUrl(phone: string | null | undefined, text: string): string | null {
  const key = phoneMatchKey(phone)
  return key ? `https://wa.me/${key.slice(1)}?text=${encodeURIComponent(text)}` : null
}

/** The WhatsApp bot gives phone-only leads a made-up address (917...@whatsapp.lead). It can't receive mail. */
/** Stand-ins saved when a lead has no email: the WhatsApp bot's @whatsapp.lead and the Meta sync's no-email@meta.com. */
export const isPlaceholderEmail = (email: string | null | undefined) => /@whatsapp\.lead$|^no-email@meta\.com$/i.test(String(email || '').trim())
/** A real, deliverable address, or '' (blank, malformed or a bot placeholder). */
export const realEmail = (email: string | null | undefined) => {
  const e = String(email || '').trim()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && !isPlaceholderEmail(e) ? e : ''
}
export const isValidEmail = (email: string | null | undefined) => !!realEmail(email)

/** Escapes text and turns line breaks into a simple HTML email body. */
export function textToEmailHtml(text: string): string {
  const esc = String(text || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const paras = esc.split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px">${p.replace(/\n/g, '<br>')}</p>`).join('')
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1f2937">${paras}</div>`
}

/** Max leads per send (keeps each request within the server time limit). */
export const OUTREACH_MAX_LEADS = 200

/** SMS is switched off for now. */
export const SMS_ENABLED = false
export const SMS_DISABLED_MESSAGE = 'SMS is switched off for now.'
