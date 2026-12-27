import nodemailer from 'nodemailer'
import { openSecret } from './secret-box'

/** Server-only SMTP sending. Accounts live in smtp_accounts (set up in Modules by the Super Admin). */

export interface SmtpAccountRow {
  id: string; label: string; from_name: string; from_email: string
  host: string; port: number; secure: boolean; username: string; password_enc: string
  daily_limit: number; sent_today: number; sent_day: string; is_active: boolean
}

export interface SmtpConn { host: string; port: number; secure: boolean; username: string; password: string }
export interface MailOut {
  to: string | string[]; subject: string; html?: string; text?: string
  /** Replaces the account's own sender line */
  from?: string
  cc?: string | string[]; bcc?: string | string[]; replyTo?: string | string[]
  attachments?: { filename: string; content?: Buffer; contentType?: string }[]
}
export type SendResult = {
  ok: boolean; error?: string; id?: string
  /** The server went silent after taking the email, so it may have been delivered: sending it again could deliver it twice */
  unsure?: boolean
  /** Sent, but the server refused these addresses of a group email */
  refused?: string[]
}

/**
 * The only server accounts may use. Fixed on the server, never taken from the browser:
 * otherwise a changed host would send the saved password to someone else's server,
 * or make our server connect to internal addresses.
 */
export const GMAIL_SMTP = { host: 'smtp.gmail.com', port: 465, secure: true } as const

/** Subjects go into an email header: no line breaks, sensible length. */
export function safeSubject(s: string): string {
  return String(s || '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, 200)
}

/** One email per address: two leads with the same email get it once. Returns kept indexes. */
export function uniqueByAddress(addresses: string[]): number[] {
  const seen = new Set<string>(); const keep: number[] = []
  addresses.forEach((a, i) => { const k = String(a || '').trim().toLowerCase(); if (k && !seen.has(k)) { seen.add(k); keep.push(i) } })
  return keep
}

/** IST calendar day, matching the database's day reset. */
export function istToday(now = new Date()): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10)
}

/** Emails still allowed today for an account (the count resets on a new IST day). */
export function remainingToday(a: Pick<SmtpAccountRow, 'daily_limit' | 'sent_today' | 'sent_day'>, now = new Date()): number {
  const used = a.sent_day === istToday(now) ? a.sent_today : 0
  return Math.max(0, a.daily_limit - used)
}

/** Turns SMTP server errors into something a CRM user can act on. */
export function friendlySmtpError(e: any): string {
  const msg = String(e?.response || e?.message || e || '')
  const code = String(e?.code || '')
  if (code === 'EAUTH' || /535|534|Username and Password not accepted|BadCredentials|Application-specific password/i.test(msg))
    return 'Login failed. Check the email and use an App Password (not the normal password).'
  if (/550 5\.4\.5|Daily user sending limit|sending limit exceeded/i.test(msg)) return 'This account hit its daily sending limit. Try again tomorrow.'
  if (code === 'ETIMEDOUT' || code === 'ECONNECTION' || code === 'ESOCKET' || code === 'ECONNREFUSED')
    return 'Could not connect to the mail server. Check the host, port and SSL setting.'
  if (code === 'EENVELOPE') return 'The recipient address was rejected.'
  return msg.slice(0, 200) || 'The mail server rejected the email.'
}

/** Trouble in the middle of sending. A connection that never opened or a refused login or address is a clear "not sent". */
function maybeDelivered(e: any): boolean {
  return e?.timeoutType === 'SOCKET_TIMEOUT' || e?.message === 'Timeout' || (e?.code === 'ESOCKET' && /ECONNRESET|EPIPE/.test(String(e?.message)))
}

function transport(c: SmtpConn, pool: boolean) {
  return nodemailer.createTransport({
    host: c.host, port: c.port, secure: c.secure,
    requireTLS: !c.secure, // port 587: upgrade with STARTTLS, never send the password in plain text
    auth: { user: c.username, pass: c.password },
    connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000,
    ...(pool ? { pool: true, maxConnections: 3, maxMessages: 100, rateDelta: 1000, rateLimit: 5 } : {}),
  } as any)
}

export function connFromRow(row: SmtpAccountRow): SmtpConn {
  return { ...GMAIL_SMTP, username: row.username, password: openSecret(row.password_enc) }
}

export function fromHeader(name: string, email: string): string {
  const n = String(name || '').replace(/["<>\r\n]/g, '').trim()
  return n ? `"${n}" <${email}>` : email
}

/** Logs in and sends one test email. Used before an account is saved. */
export async function verifySmtp(c: SmtpConn, from: string, testTo: string): Promise<SendResult> {
  const t = transport(c, false)
  try {
    await t.verify()
    const sender = c.username
    const when = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })
    const esc = (v: string) => v.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string))
    const info = await t.sendMail({
      from, to: testTo, subject: `Test email: ${sender} is connected to Bhuwanta CRM`,
      text: `This is a test email sent FROM ${sender} TO ${testTo}.\n\n${sender} is now connected to Bhuwanta CRM. Bulk Sender users can pick it under "Send from".\n\nYou received this because ${testTo} was entered as the test address. Nothing changes for this inbox (${testTo}).\n\nSent ${when} IST.`,
      html: `<p>This is a test email sent <b>from ${esc(sender)}</b> to <b>${esc(testTo)}</b>.</p>`
        + `<p><b>${esc(sender)}</b> is now connected to Bhuwanta CRM. Bulk Sender users can pick it under &quot;Send from&quot;.</p>`
        + `<p style="color:#5a6a82">You received this because ${esc(testTo)} was entered as the test address. Nothing changes for this inbox (${esc(testTo)}).</p>`
        + `<p style="color:#8a99ad;font-size:12px">Sent ${esc(when)} IST.</p>`,
    })
    return { ok: true, id: info.messageId }
  } catch (e) {
    return { ok: false, error: friendlySmtpError(e) }
  } finally { t.close() }
}

/** Sends one by one over a pooled connection (about 5 per second). One result per email, in order. */
export async function sendViaSmtp(c: SmtpConn, from: string, emails: MailOut[]): Promise<SendResult[]> {
  const t = transport(c, true)
  try {
    return await Promise.all(emails.map(async (e) => {
      try {
        const info = await t.sendMail({ ...e, from: e.from || from, subject: safeSubject(e.subject) })
        const refused = (info.rejected || []).map((r: any) => String(r?.address || r))
        return { ok: true, id: info.messageId, ...(refused.length ? { refused } : {}) }
      } catch (err) {
        return maybeDelivered(err)
          ? { ok: false, unsure: true, error: 'The mail server stopped answering while sending. The email may have arrived: check before sending it again.' }
          : { ok: false, error: friendlySmtpError(err) }
      }
    }))
  } finally { t.close() }
}
