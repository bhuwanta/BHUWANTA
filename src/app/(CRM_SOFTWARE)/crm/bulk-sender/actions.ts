'use server'

import { createServiceClient } from '@/lib/supabase/server'
import { requireAccess, requireCrmAction, getCrmStaff } from '@/lib/auth/permissions'
import { OUTREACH_MAX_LEADS, personalize, isValidEmail, textToEmailHtml, type OutreachLead } from '@/lib/outreach'
import { phoneMatchKey } from '@/lib/lead-phone'
import { splitByWindow, windowStart } from '@/lib/whatsapp-window'
import { renderBody } from '@/lib/template-format'
import { sendTemplateMessage } from '@/lib/whatsapp-templates'
import { emailConfigured, sendEmails, whatsappConfigured, sendWhatsAppText, sendWhatsAppTemplate } from '@/lib/bulk-send'
import { connFromRow, fromHeader, remainingToday, sendViaSmtp, safeSubject, uniqueByAddress, type SmtpAccountRow } from '@/lib/email/smtp'

/** reach: leads must have ALL ticked contact types (email / mobile for SMS / mobile for WhatsApp). */
export type ReachKind = 'email' | 'sms' | 'whatsapp'
export interface BulkFilters { search?: string; source?: string; status?: string; reach?: ReachKind[] }
export interface BulkLead extends OutreachLead { status: string | null; source_page: string | null; created_at: string; last_enquiry_at?: string | null; enquiry_count?: number | null }
export interface BulkStatus { key: string; name: string; color_bg?: string | null; color_text?: string | null; color_border?: string | null }
export interface SendSummary { sent: number; failed: number; skipped: number; errors: string[] }

const COLS = 'id, name, phone, email, project, status, source_page, created_at, last_enquiry_at, enquiry_count'

/** Source filter → PostgREST "or" parts (terms come from Modules → Lead Sources; Unassigned = none / 'contact'). */
async function sourceParts(source?: string): Promise<string[]> {
  if (!source || source === 'all') return []
  const { data: row } = await createServiceClient().from('lead_sources').select('key, match_terms').eq('key', source).maybeSingle()
  const parts: string[] = []
  ;((row as any)?.match_terms || [source]).forEach((t: string) => { const c = t.replace(/[,()*%]/g, ' ').trim(); if (c) parts.push(`source_page.ilike.%${c}%`) })
  if (source === 'unassigned') parts.push('source_page.is.null', 'source_page.eq.', 'source_page.ilike.contact')
  return parts
}

// Synchronous on purpose: a Supabase query builder is thenable, so returning it from an async function would run it.
function applyFilters(query: any, f: BulkFilters, srcParts: string[]) {
  const search = (f.search || '').replace(/[,()*%]/g, ' ').trim()
  if (search) query = query.or(`name.ilike.%${search}%,phone.ilike.%${search}%,email.ilike.%${search}%,project.ilike.%${search}%`)
  if (f.status && f.status !== 'all') query = query.eq('status', f.status)
  if (srcParts.length) query = query.or(srcParts.join(','))
  const reach = new Set((f.reach || []).filter((r) => r === 'email' || r === 'sms' || r === 'whatsapp'))
  // Same rules as isValidEmail / phoneMatchKey: a real address (not the bot's @whatsapp.lead placeholder), 10+ digit mobile.
  if (reach.has('email')) query = query.filter('email', 'match', '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+$').not('email', 'ilike', '%@whatsapp.lead').not('email', 'ilike', 'no-email@meta.com')
  if (reach.has('sms') || reach.has('whatsapp')) query = query.filter('phone', 'match', '([0-9][^0-9]*){10}')
  return query
}

export async function getBulkSenderOptions() {
  await requireAccess('bulk_sender')
  const db = createServiceClient()
  const [st, so] = await Promise.all([
    db.from('lead_statuses').select('key, name, color_bg, color_text, color_border').order('sort_order', { ascending: true }).order('name', { ascending: true }),
    db.from('lead_sources').select('key, name').order('sort_order', { ascending: true }),
  ])
  return {
    statuses: ((st.data || []) as any[]).map((s) => ({ key: String(s.key), name: String(s.name), color_bg: s.color_bg, color_text: s.color_text, color_border: s.color_border })) as BulkStatus[],
    sources: ((so.data || []) as any[]).map((s) => ({ key: String(s.key), name: String(s.name) })),
  }
}

export async function getBulkLeads(filters: BulkFilters, page = 1, size = 25): Promise<{ data: BulkLead[]; count: number }> {
  await requireAccess('bulk_sender')
  const p = Math.max(1, page), n = Math.min(Math.max(1, size), 100)
  let q = createServiceClient().from('leads').select(COLS, { count: 'exact' })
  q = applyFilters(q, filters, await sourceParts(filters.source))
  const { data, count, error } = await q.order('last_enquiry_at', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }).range((p - 1) * n, p * n - 1)
  if (error) return { data: [], count: 0 }
  return { data: (data || []) as BulkLead[], count: count || 0 }
}

/** "Select all N matching": every lead for the filters, capped at the send limit. */
export async function getBulkLeadsForSelection(filters: BulkFilters): Promise<{ data: BulkLead[]; total: number }> {
  await requireAccess('bulk_sender')
  let q = createServiceClient().from('leads').select(COLS, { count: 'exact' })
  q = applyFilters(q, filters, await sourceParts(filters.source))
  const { data, count } = await q.order('last_enquiry_at', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }).limit(OUTREACH_MAX_LEADS)
  return { data: (data || []) as BulkLead[], total: count || 0 }
}

/** Super Admin only (needs edit access on Bulk Sender too). */
export async function deleteBulkLeads(ids: string[]): Promise<{ deleted: number } | { error: string }> {
  try { await requireCrmAction('bulk_sender', 'edit') } catch { return { error: 'You do not have permission to do this.' } }
  const staff = await getCrmStaff()
  if (!staff?.isSuperAdmin) return { error: 'Only the Super Admin can delete leads.' }
  const list = Array.from(new Set(ids || [])).slice(0, OUTREACH_MAX_LEADS)
  if (!list.length) return { error: 'No leads selected.' }
  const db = createServiceClient()
  await db.from('lead_activities').delete().in('lead_id', list)
  const { error, count } = await db.from('leads').delete({ count: 'exact' }).in('id', list)
  if (error) return { error: 'Could not delete. Please try again.' }
  return { deleted: count ?? list.length }
}

async function loadLeads(ids: string[]): Promise<OutreachLead[]> {
  const list = Array.from(new Set(ids || [])).slice(0, OUTREACH_MAX_LEADS)
  if (!list.length) return []
  const { data } = await createServiceClient().from('leads').select('id, name, phone, email, project').in('id', list)
  return (data || []) as OutreachLead[]
}

async function logMany(rows: { lead_id: string; activity_type: string; details: string }[]) {
  if (!rows.length) return
  try { await createServiceClient().from('lead_activities').insert(rows.map((r) => ({ ...r, description: r.details }))) } catch { /* history is best-effort */ }
}

export async function getMessagingSetup() {
  await requireAccess('bulk_sender')
  const { count } = await createServiceClient().from('smtp_accounts').select('id', { count: 'exact', head: true }).eq('is_active', true)
  return { email: emailConfigured() || (count || 0) > 0, waBot: whatsappConfigured(), waCost: Number(process.env.WHATSAPP_TEMPLATE_COST || 1) }
}

/** "Send from" choices: Resend (when set up) plus every active SMTP account set up by the Super Admin in Modules. */
export interface EmailSender { id: string; kind: 'resend' | 'smtp'; label: string; from: string; remaining: number | null; /** The daily limit saved in Modules */ limit: number | null }

export async function getEmailSenders(): Promise<EmailSender[]> {
  await requireAccess('bulk_sender')
  const list: EmailSender[] = []
  if (emailConfigured()) list.push({ id: 'resend', kind: 'resend', label: 'Resend', from: process.env.RESEND_FROM_EMAIL || 'noreply@bhuwanta.com', remaining: null, limit: null })
  const { data } = await createServiceClient().from('smtp_accounts')
    .select('id, label, from_email, daily_limit, sent_today, sent_day').eq('is_active', true).order('created_at', { ascending: true })
  ;((data || []) as any[]).forEach((a) => list.push({ id: a.id, kind: 'smtp', label: a.label, from: a.from_email, remaining: remainingToday(a), limit: a.daily_limit }))
  return list
}

/**
 * Sends 50 at a time and stops in good time before the server ends the request (60 seconds, see page.tsx).
 * Otherwise a slow mail server would leave emails sent with no history, and staff would send them all again.
 */
async function sendInParts<M, R extends { ok: boolean; error?: string; id?: string; via?: string }>(mails: M[], send: (part: M[]) => Promise<R[]>): Promise<{ ok: boolean; error?: string; id?: string; via?: string }[]> {
  const started = Date.now()
  const results: { ok: boolean; error?: string; id?: string; via?: string }[] = []
  for (let i = 0; i < mails.length; i += 50) {
    const part = mails.slice(i, i + 50)
    results.push(...(Date.now() - started > 30_000 ? part.map(() => ({ ok: false, error: 'Not sent: the mail server is slow today. Send again to the leads marked “Email Failed”.' })) : await send(part)))
  }
  return results
}

/** sender: 'resend' or an SMTP account id. */
export async function sendEmailToLeads(ids: string[], subject: string, body: string, sender = 'resend'): Promise<SendSummary | { error: string }> {
  try { await requireCrmAction('bulk_sender', 'edit') } catch { return { error: 'You do not have permission to send messages.' } }
  const subj = String(subject || '').trim().slice(0, 200), text = String(body || '').trim().slice(0, 10000)
  if (!subj || !text) return { error: 'Enter a subject and a message.' }
  let smtp: SmtpAccountRow | null = null
  if (sender === 'resend') {
    if (!emailConfigured()) return { error: 'Email is not set up yet.' }
  } else {
    if (!/^[0-9a-f-]{36}$/i.test(String(sender))) return { error: 'Pick who to send from.' }
    const { data } = await createServiceClient().from('smtp_accounts').select('*').eq('id', sender).eq('is_active', true).maybeSingle()
    if (!data) return { error: 'That SMTP account is not available. Pick another sender.' }
    smtp = data as SmtpAccountRow
  }
  const leads = await loadLeads(ids)
  if (!leads.length) return { error: 'No leads selected.' }
  const valid = leads.filter((l) => isValidEmail(l.email))
  // Two leads with the same email get one email, not two.
  const withEmail = uniqueByAddress(valid.map((l) => String(l.email))).map((i) => valid[i])
  const skipped = leads.length - withEmail.length
  if (!withEmail.length) return { error: 'None of the selected leads has a valid email.' }
  const mails = withEmail.map((l) => {
    const t = personalize(text, l)
    return { to: String(l.email).trim(), subject: safeSubject(personalize(subj, l)), html: textToEmailHtml(t), text: t }
  })
  let results: { ok: boolean; error?: string; id?: string; via?: string }[]
  if (smtp) {
    let conn
    try { conn = connFromRow(smtp) } catch { return { error: 'The SMTP password cannot be read. Ask the Super Admin to re-enter it in Modules.' } }
    const db = createServiceClient()
    // Take the whole batch out of today's limit first, in one database step, so two people
    // sending at the same moment can't both squeeze past the limit. Unsent ones are given back after.
    const { data: reserved, error: resErr } = await db.rpc('smtp_reserve', { p_id: smtp.id, p_n: mails.length })
    if (resErr || reserved == null) {
      const left = remainingToday(smtp)
      return { error: `${smtp.from_email} can send ${left} more email${left === 1 ? '' : 's'} today. Choose fewer leads or another sender.` }
    }
    try {
      results = await sendInParts(mails, (part) => sendViaSmtp(conn, fromHeader(smtp.from_name, smtp.from_email), part))
    } catch {
      results = mails.map(() => ({ ok: false, error: 'Could not reach the mail server.' }))
    }
    const ok = results.filter((r) => r.ok).length
    if (ok < mails.length) await db.rpc('smtp_add_sent', { p_id: smtp.id, p_n: -(mails.length - ok) })
    const firstErr = results.find((r) => !r.ok)?.error
    await db.from('smtp_accounts').update({ last_error: ok ? null : firstErr || null }).eq('id', smtp.id)
  } else {
    results = await sendInParts(mails, sendEmails)
  }
  const errors = new Set<string>()
  let sent = 0, failed = 0
  const logs = withEmail.map((l, i) => {
    const r = results[i]
    if (r?.ok) sent++; else { failed++; if (r?.error) errors.add(r.error) }
    const address = smtp ? smtp.from_email : r?.via // Resend's limit was finished: sent from this SMTP address
    const via = address ? ` [via ${address}]` : ''
    return { lead_id: l.id, activity_type: r?.ok ? 'Email Sent' : 'Email Failed', details: `${personalize(subj, l)}${via}${r?.ok ? '' : ` (${r?.error || 'failed'})`}` }
  })
  await logMany(logs)
  return { sent, failed, skipped, errors: Array.from(errors).slice(0, 3) }
}

/** SMS is switched off for now. */
export async function sendSmsToLeads(): Promise<{ error: string }> {
  return { error: 'SMS is switched off for now.' }
}

/** Staff opened WhatsApp on their own phone for this lead. */
export async function logOutreach(leadId: string, kind: 'whatsapp', text: string) {
  await requireCrmAction('bulk_sender', 'edit')
  await logMany([{ lead_id: leadId, activity_type: 'WhatsApp Opened', details: String(text || '').slice(0, 500) }])
}

/** Phone keys of people who messaged the bot in the last 24 hours (the window belongs to the number). */
async function activeWindowKeys(): Promise<Set<string>> {
  const db = createServiceClient()
  const { data: acts } = await db.from('lead_activities').select('lead_id').eq('activity_type', 'Incoming WhatsApp message').gte('created_at', windowStart().toISOString()).limit(5000)
  const leadIds = Array.from(new Set(((acts || []) as any[]).map((a) => a.lead_id).filter(Boolean)))
  const keys = new Set<string>()
  for (let i = 0; i < leadIds.length; i += 200) {
    const { data } = await db.from('leads').select('phone').in('id', leadIds.slice(i, i + 200))
    ;((data || []) as any[]).forEach((l) => { const k = phoneMatchKey(l.phone); if (k) keys.add(k) })
  }
  return keys
}

export async function getWhatsAppBotWindow(ids: string[]) {
  await requireAccess('bulk_sender')
  const leads = await loadLeads(ids)
  const { inWindow, outside, noPhone } = splitByWindow(leads, await activeWindowKeys())
  return { inWindow: inWindow.length, outside: outside.length, noPhone: noPhone.length }
}

export async function sendWhatsAppViaBot(ids: string[], message: string): Promise<(SendSummary & { outside: number }) | { error: string }> {
  try { await requireCrmAction('bulk_sender', 'edit') } catch { return { error: 'You do not have permission to send messages.' } }
  const text = String(message || '').trim().slice(0, 2000)
  if (!text) return { error: 'Enter a message.' }
  if (!whatsappConfigured()) return { error: 'The WhatsApp bot is not set up yet.' }
  const leads = await loadLeads(ids)
  if (!leads.length) return { error: 'No leads selected.' }
  const { inWindow, outside, noPhone } = splitByWindow(leads, await activeWindowKeys())
  const errors = new Set<string>()
  const logs: { lead_id: string; activity_type: string; details: string }[] = []
  let sent = 0, failed = 0
  const queue = [...inWindow.map((l) => ({ l, free: true })), ...outside.map((l) => ({ l, free: false }))]
  for (let i = 0; i < queue.length; i += 5) {
    await Promise.all(queue.slice(i, i + 5).map(async ({ l, free }) => {
      const to = phoneMatchKey(l.phone).slice(1)
      const t = personalize(text, l)
      const r = free ? await sendWhatsAppText(to, t) : await sendWhatsAppTemplate(to, t)
      if (r.ok) sent++; else { failed++; if (r.error) errors.add(r.error) }
      logs.push({ lead_id: l.id, activity_type: r.ok ? 'Outgoing WhatsApp Message' : 'WhatsApp Failed', details: r.ok ? t : `${t} (${r.error || 'failed'})` })
    }))
  }
  await logMany(logs)
  return { sent, failed, skipped: noPhone.length, outside: 0, errors: Array.from(errors).slice(0, 3) }
}

export interface SendableTemplate {
  id: string; name: string; display_name: string | null; language: string; category: string; body: string
  header_type: string; header_media_url: string | null; email_subject: string | null
}

/** Templates the Bulk Sender can use. WhatsApp: approved ones only. Email: any template with the Email channel on. */
export async function getSendableTemplates(channel: 'whatsapp' | 'email'): Promise<SendableTemplate[]> {
  await requireAccess('bulk_sender')
  const { data } = await createServiceClient().from('message_templates')
    .select('id, name, display_name, language, category, body, header_type, header_media_url, email_subject, status, channels, has_numbered_variables')
    .contains('channels', [channel]).order('created_at', { ascending: false })
  return ((data || []) as any[])
    .filter((t) => channel === 'email' ? !!t.email_subject : t.status === 'APPROVED' && !t.has_numbered_variables && (!['IMAGE', 'VIDEO', 'DOCUMENT'].includes(t.header_type) || !!t.header_media_url))
    .map(({ status, channels, has_numbered_variables, ...t }) => t as SendableTemplate)
}

/** Sends one approved WhatsApp template to every selected lead. Template messages are paid, so there is no free-window split. */
export async function sendWhatsAppTemplateToLeads(ids: string[], templateId: string): Promise<SendSummary | { error: string }> {
  try { await requireCrmAction('bulk_sender', 'edit') } catch { return { error: 'You do not have permission to send messages.' } }
  if (!whatsappConfigured()) return { error: 'The WhatsApp bot is not set up yet.' }
  const { data: tpl } = await createServiceClient().from('message_templates').select('*').eq('id', templateId).maybeSingle()
  const t = tpl as any
  if (!t || !(t.channels || []).includes('whatsapp')) return { error: 'Template not found.' }
  if (t.status !== 'APPROVED') return { error: 'This template is not approved by WhatsApp yet.' }
  if (t.has_numbered_variables) return { error: 'This template cannot be used here.' }
  const leads = await loadLeads(ids)
  if (!leads.length) return { error: 'No leads selected.' }
  const errors = new Set<string>()
  const logs: { lead_id: string; activity_type: string; details: string }[] = []
  let sent = 0, failed = 0, skipped = 0
  const targets = leads.filter((l) => { const ok = !!phoneMatchKey(l.phone); if (!ok) skipped++; return ok })
  for (let i = 0; i < targets.length; i += 5) {
    await Promise.all(targets.slice(i, i + 5).map(async (l) => {
      const text = renderBody(t.body, l)
      const r = await sendTemplateMessage(phoneMatchKey(l.phone).slice(1), t, l)
      if (r.ok) sent++; else { failed++; if (r.error) errors.add(r.error) }
      logs.push({ lead_id: l.id, activity_type: r.ok ? 'Outgoing WhatsApp Message' : 'WhatsApp Failed', details: r.ok ? `[${t.name}] ${text}` : `[${t.name}] ${text} (${r.error || 'failed'})` })
    }))
  }
  await logMany(logs)
  return { sent, failed, skipped, errors: Array.from(errors).slice(0, 3) }
}
