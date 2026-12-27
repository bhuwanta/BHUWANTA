import { randomUUID } from 'node:crypto'
import { Resend, type CreateEmailOptions } from 'resend'
import { createServiceClient } from '@/lib/supabase/server'
import { connFromRow, fromHeader, remainingToday, sendViaSmtp, type MailOut, type SendResult, type SmtpAccountRow } from './smtp'

/**
 * Every email the website, CRM and BDCP send goes through here. Resend first; when Resend cannot send
 * (daily or monthly limit finished, key or domain trouble, outage), the same email goes out through the
 * SMTP accounts the Super Admin set up in Modules, in the order they were added.
 * Same shape as the Resend client: `const { data, error } = await mailer.emails.send({...})`, and it never throws.
 */

export type MailPayload = Pick<CreateEmailOptions, 'from' | 'to' | 'subject' | 'cc' | 'bcc' | 'replyTo' | 'attachments'> & { html?: string; text?: string }
export interface MailError { name: string; message: string; statusCode?: number | null }
export type MailResult =
  | { data: { id: string; /** The SMTP address it went out from, when Resend could not send it */ via?: string }; error: null }
  | { data: null; error: MailError }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const QUOTA = new Set(['daily_quota_exceeded', 'monthly_quota_exceeded'])
const TEMPORARY = new Set(['rate_limit_exceeded', 'application_error', 'internal_server_error', 'concurrent_idempotent_requests'])
/** The email itself is wrong (bad address, bad attachment): no other sender would do better. */
const BAD_EMAIL = new Set(['missing_required_field', 'invalid_attachment', 'invalid_parameter', 'invalid_idempotency_key', 'invalid_idempotent_request'])

/** Resend has this very email and is still working on it: another sender would deliver it twice. */
const ALREADY_THERE = 'concurrent_idempotent_requests'
/** Resend's own client waits for ever. Slower than this counts as an outage. */
const TRY_MS = 12_000
/** No new try after this long, so the SMTP accounts still get their turn before the server stops the request. */
const TRIES_MS = 20_000

const isTemporary = (e: MailError) => !QUOTA.has(e.name) && (TEMPORARY.has(e.name) || (e.statusCode ?? 0) >= 500)
/** Whether another sender could still deliver this email. `validation_error` is also used for an unverified domain (403). */
export const canUseBackup = (e: MailError) => e.name !== ALREADY_THERE && !BAD_EMAIL.has(e.name) && !(e.name === 'validation_error' && e.statusCode !== 401 && e.statusCode !== 403)

const asError = (e: unknown): MailError => {
  const x = (e || {}) as Partial<MailError>
  return { name: x.name && x.name !== 'Error' ? x.name : 'application_error', message: x.message || 'Could not reach Resend', statusCode: x.statusCode ?? null }
}

const list = (v?: string | string[]) => (Array.isArray(v) ? v : v ? [v] : [])
const people = (m: MailPayload) => list(m.to).length + list(m.cc).length + list(m.bcc).length
const nameIn = (from: string) => /^\s*"?([^"<]*?)"?\s*</.exec(from)?.[1] || ''

function toSmtp(m: MailPayload, a: SmtpAccountRow): MailOut {
  return {
    // The mail server only accepts its own address as sender, so keep the name and use the account's address
    from: fromHeader(nameIn(m.from || '') || a.from_name, a.from_email),
    to: m.to, cc: m.cc, bcc: m.bcc, replyTo: m.replyTo, subject: m.subject || '', html: m.html, text: m.text,
    attachments: m.attachments?.map((f) => ({
      filename: f.filename || 'attachment', contentType: f.contentType,
      // Resend takes base64 text or bytes; bytes are the same everywhere
      content: typeof f.content === 'string' ? Buffer.from(f.content, 'base64') : f.content,
    })),
  }
}

/** Sends through the SMTP accounts only. One result per email, in order. Never throws. */
export async function sendByBackup(emails: MailPayload[]): Promise<({ ok: true; id: string; via: string } | { ok: false; error: string })[]> {
  const results: ({ ok: true; id: string; via: string } | { ok: false; error: string })[] = emails.map(() => ({ ok: false, error: 'No SMTP account is set up in Modules.' }))
  try {
    const db = createServiceClient()
    const { data } = await db.from('smtp_accounts').select('*').eq('is_active', true).order('created_at', { ascending: true })
    let waiting = emails.map((_, i) => i)
    const unsure = new Set<number>() // may have arrived: never sent again from another account
    for (const account of (data || []) as SmtpAccountRow[]) {
      if (!waiting.length) break
      const fail = (indexes: number[], error: string) => indexes.forEach((i) => { results[i] = { ok: false, error } })
      // As many as today's limit allows. Mail servers count people, not emails.
      let left = remainingToday(account)
      const batch = waiting.filter((i) => { const n = people(emails[i]); if (n > left) return false; left -= n; return true })
      // Those that do not fit wait for the next account, and keep this reason when there is none
      fail(waiting.filter((i) => !batch.includes(i)), `${account.from_email} has reached its daily limit.`)
      if (!batch.length) continue
      const count = batch.reduce((n, i) => n + people(emails[i]), 0)
      const { data: reserved, error } = await db.rpc('smtp_reserve', { p_id: account.id, p_n: count })
      if (error || reserved == null) { fail(batch, `${account.from_email} has reached its daily limit.`); continue }
      let sent: SendResult[]
      try { sent = await sendViaSmtp(connFromRow(account), fromHeader(account.from_name, account.from_email), batch.map((i) => toSmtp(emails[i], account))) }
      catch { sent = batch.map(() => ({ ok: false, error: 'The SMTP password cannot be read. Enter it again in Modules.' })) }
      let back = 0
      batch.forEach((i, n) => {
        const r = sent[n]
        if (r.ok) results[i] = { ok: true, id: r.id || '', via: account.from_email }
        else {
          results[i] = { ok: false, error: r.error || 'The mail server rejected the email.' }
          if (r.unsure) unsure.add(i); else back += people(emails[i])
        }
      })
      if (back) await db.rpc('smtp_add_sent', { p_id: account.id, p_n: -back })
      const anySent = batch.some((i) => results[i].ok)
      const firstError = sent.find((r) => !r.ok)?.error
      const refused = sent.flatMap((r) => r.refused || [])
      if (refused.length) console.error(`[email] ${account.from_email}: the mail server refused ${refused.length} of the addresses in a group email`)
      await db.from('smtp_accounts').update({ last_error: refused.length ? `These addresses were refused: ${refused.join(', ')}`.slice(0, 300) : anySent ? null : firstError || null }).eq('id', account.id)
      waiting = waiting.filter((i) => !results[i].ok && !unsure.has(i)) // the next account tries what is left
    }
  } catch (e) {
    console.error('[email] SMTP backup failed:', e instanceof Error ? e.message : e)
    results.forEach((r, i) => { if (!r.ok) results[i] = { ok: false, error: 'The SMTP backup could not be used.' } })
  }
  return results
}

/** Gives up waiting after a while. The promise itself keeps its own result. */
function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  return Promise.race([work, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('Resend did not answer in time.')), ms) })]).finally(() => clearTimeout(timer))
}

/** Resend, trying again after a short wait when the trouble is temporary. The key stops a second try from delivering twice. */
async function viaResend<T>(call: (resend: Resend, key: string) => Promise<{ data: T | null; error: unknown }>, key: string = randomUUID()): Promise<{ data: T; error: null } | { data: null; error: MailError }> {
  if (!process.env.RESEND_API_KEY) return { data: null, error: { name: 'missing_api_key', message: 'Email is not set up (RESEND_API_KEY).' } }
  const resend = new Resend(process.env.RESEND_API_KEY)
  let error: MailError = asError(null)
  const started = Date.now()
  for (const wait of [0, 600, 1500]) {
    if (Date.now() - started > TRIES_MS) break
    if (wait) await sleep(wait)
    try {
      const r = await within(call(resend, key), TRY_MS)
      if (!r.error) return { data: r.data as T, error: null }
      error = asError(r.error)
    } catch (e) { error = asError(e) }
    if (!isTemporary(error)) break
  }
  return { data: null, error }
}

const both = (resend: MailError, smtp: string): MailError => ({ ...resend, message: `${resend.message} SMTP backup: ${smtp}` })

export const mailer = {
  emails: {
    async send(email: MailPayload, options?: { idempotencyKey?: string }): Promise<MailResult> {
      const first = await viaResend<{ id: string }>((r, idempotencyKey) => r.emails.send(email as CreateEmailOptions, { idempotencyKey }), options?.idempotencyKey)
      if (!first.error) return { data: { id: first.data?.id || '' }, error: null }
      if (!canUseBackup(first.error)) return { data: null, error: first.error }
      const [second] = await sendByBackup([email])
      if (!second.ok) return { data: null, error: both(first.error, second.error) }
      console.warn(`[email] Resend could not send (${first.error.name}); sent from ${second.via} instead`)
      return { data: { id: second.id, via: second.via }, error: null }
    },
  },
  /** Up to 100 different emails. Resend takes or refuses a batch as a whole. One result per email, in order. */
  async sendBatch(emails: MailPayload[]): Promise<MailResult[]> {
    if (!emails.length) return []
    const first = await viaResend<{ data: { id: string }[] }>((r, idempotencyKey) => r.batch.send(emails as CreateEmailOptions[], { idempotencyKey }))
    if (!first.error) return emails.map((_, i) => ({ data: { id: first.data?.data?.[i]?.id || '' }, error: null }))
    const { error } = first
    if (!canUseBackup(error)) return emails.map(() => ({ data: null, error }))
    console.warn(`[email] Resend could not send ${emails.length} emails (${error.name}); using the SMTP accounts instead`)
    return (await sendByBackup(emails)).map((r) => (r.ok ? { data: { id: r.id, via: r.via }, error: null } : { data: null, error: both(error, r.error) }))
  },
}
