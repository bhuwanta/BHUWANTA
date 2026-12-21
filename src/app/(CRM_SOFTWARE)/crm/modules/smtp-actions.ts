'use server'

import { createServiceClient } from '@/lib/supabase/server'
import { getCrmStaff } from '@/lib/auth/permissions'
import { isValidEmail } from '@/lib/outreach'
import { sealSecret, openSecret, secretBoxConfigured } from '@/lib/email/secret-box'
import { verifySmtp, fromHeader, remainingToday, type SmtpAccountRow } from '@/lib/email/smtp'

/** What the browser sees: never the password. */
export interface SmtpAccount {
  id: string; label: string; from_name: string; from_email: string
  host: string; port: number; secure: boolean; username: string
  daily_limit: number; remaining_today: number; is_active: boolean
  verified_at: string | null; last_error: string | null
}

export interface SmtpInput {
  id?: string; label: string; from_name: string; from_email: string
  host: string; port: number; secure: boolean; username: string
  password?: string // blank on edit = keep the saved one
  daily_limit: number; is_active: boolean
}

const COLS = 'id, label, from_name, from_email, host, port, secure, username, password_enc, daily_limit, sent_today, sent_day, is_active, verified_at, last_error'

function toPublic(r: any): SmtpAccount {
  const { password_enc, sent_today, sent_day, ...rest } = r
  return { ...rest, remaining_today: remainingToday(r) }
}

async function superAdminOnly(): Promise<{ id: string } | { error: string }> {
  const staff = await getCrmStaff()
  if (!staff?.isSuperAdmin) return { error: 'Only the Super Admin can manage SMTP accounts.' }
  return { id: staff.id }
}

export async function getSmtpAccounts(): Promise<{ data: SmtpAccount[]; keyConfigured: boolean } | { error: string }> {
  const who = await superAdminOnly(); if ('error' in who) return who
  const { data, error } = await createServiceClient().from('smtp_accounts').select(COLS).order('created_at', { ascending: true })
  if (error) return { error: 'Could not load SMTP accounts.' }
  return { data: (data || []).map(toPublic), keyConfigured: secretBoxConfigured() }
}

function clean(i: SmtpInput): SmtpInput | { error: string } {
  const v: SmtpInput = {
    ...i,
    label: String(i.label || '').trim().slice(0, 60),
    from_name: String(i.from_name || '').trim().slice(0, 80),
    from_email: String(i.from_email || '').trim().toLowerCase(),
    host: String(i.host || '').trim().toLowerCase(),
    port: Math.trunc(Number(i.port)),
    secure: !!i.secure,
    username: String(i.username || '').trim(),
    password: i.password ? String(i.password).replace(/\s+/g, '') : undefined, // App Passwords are shown with spaces
    daily_limit: Math.trunc(Number(i.daily_limit)),
    is_active: i.is_active !== false,
  }
  if (!v.label) v.label = v.from_email
  if (!v.from_name) return { error: 'Enter the sender name.' }
  if (!isValidEmail(v.from_email)) return { error: 'Enter a valid from email.' }
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(v.host)) return { error: 'Enter a valid SMTP host, like smtp.gmail.com.' }
  if (!(v.port >= 1 && v.port <= 65535)) return { error: 'Enter a valid port (465 or 587).' }
  if (!v.username) return { error: 'Enter the login username (usually the full email).' }
  if (!(v.daily_limit >= 1 && v.daily_limit <= 100000)) return { error: 'Enter a daily limit.' }
  return v
}

/**
 * Saves an account after a real login + test email to the Super Admin's own inbox.
 * On edit with a blank password, the saved password is reused for the test.
 */
export async function saveSmtpAccount(input: SmtpInput, testTo: string): Promise<{ data: SmtpAccount } | { error: string }> {
  const who = await superAdminOnly(); if ('error' in who) return who
  if (!secretBoxConfigured()) return { error: 'SMTP_ENCRYPTION_KEY is missing on the server. Add it and redeploy.' }
  const v = clean(input); if ('error' in v) return v
  if (!isValidEmail(testTo)) return { error: 'Enter an email address for the test email.' }
  const db = createServiceClient()

  let password = v.password
  if (!password && v.id) {
    const { data: old } = await db.from('smtp_accounts').select('password_enc').eq('id', v.id).maybeSingle()
    if (old) password = openSecret((old as any).password_enc)
  }
  if (!password) return { error: 'Enter the App Password.' }

  const test = await verifySmtp({ host: v.host, port: v.port, secure: v.secure, username: v.username, password }, fromHeader(v.from_name, v.from_email), testTo.trim())
  if (!test.ok) return { error: test.error || 'Could not log in to the mail server.' }

  const row = {
    label: v.label, from_name: v.from_name, from_email: v.from_email, host: v.host, port: v.port, secure: v.secure,
    username: v.username, password_enc: sealSecret(password), daily_limit: v.daily_limit, is_active: v.is_active,
    verified_at: new Date().toISOString(), last_error: null, updated_at: new Date().toISOString(),
  }
  const q = v.id
    ? db.from('smtp_accounts').update(row).eq('id', v.id).select(COLS).single()
    : db.from('smtp_accounts').insert({ ...row, created_by: who.id || null }).select(COLS).single()
  const { data, error } = await q
  if (error) return { error: /duplicate|unique/i.test(error.message) ? 'This from email is already set up.' : 'Could not save. Please try again.' }
  return { data: toPublic(data) }
}

/** Turns an account on or off without re-testing it. */
export async function setSmtpActive(id: string, active: boolean): Promise<{ ok: true } | { error: string }> {
  const who = await superAdminOnly(); if ('error' in who) return who
  const { error } = await createServiceClient().from('smtp_accounts').update({ is_active: !!active, updated_at: new Date().toISOString() }).eq('id', id)
  return error ? { error: 'Could not update.' } : { ok: true }
}

export async function deleteSmtpAccount(id: string): Promise<{ ok: true } | { error: string }> {
  const who = await superAdminOnly(); if ('error' in who) return who
  const { error } = await createServiceClient().from('smtp_accounts').delete().eq('id', id)
  return error ? { error: 'Could not delete.' } : { ok: true }
}

/** Sends a fresh test email from a saved account. */
export async function testSmtpAccount(id: string, testTo: string): Promise<{ ok: true } | { error: string }> {
  const who = await superAdminOnly(); if ('error' in who) return who
  if (!isValidEmail(testTo)) return { error: 'Enter an email address for the test email.' }
  const db = createServiceClient()
  const { data } = await db.from('smtp_accounts').select(COLS).eq('id', id).maybeSingle()
  if (!data) return { error: 'Account not found.' }
  const r = data as SmtpAccountRow
  let res
  try {
    res = await verifySmtp({ host: r.host, port: r.port, secure: r.secure, username: r.username, password: openSecret(r.password_enc) }, fromHeader(r.from_name, r.from_email), testTo.trim())
  } catch { return { error: 'The saved password cannot be read. Edit the account and enter the App Password again.' } }
  await db.from('smtp_accounts').update(res.ok ? { verified_at: new Date().toISOString(), last_error: null } : { last_error: res.error }).eq('id', id)
  return res.ok ? { ok: true } : { error: res.error || 'Test failed.' }
}
