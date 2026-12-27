'use server'

import { randomUUID } from 'node:crypto'
import QRCode from 'qrcode'
import { createServiceClient } from '@/lib/supabase/server'
import { requireCrmAction } from '@/lib/auth/permissions'
import { canSeeLead, visibleLeadIds } from '@/lib/auth/lead-access'
import { dialablePhoneNumber } from '@/lib/phone-input'
import { phoneMatchKey } from '@/lib/lead-phone'
import { getSiteUrl } from '@/lib/site-url'
import { pushConfigured, sendDialSignal } from '@/lib/fcm'
import { updateLeadStatus } from './actions'
import { hashSecret, isUuid, newPairingCode, PAIRING_MINUTES } from '@/lib/calls/phone'
import { callPhoneKey, expireRequests, staffName } from '@/lib/calls/server'
import {
  CALL_NOTE_MAX, CALL_VIEW_COLUMNS, DIAL_SECONDS, formatAgo, isPhoneConnected, phoneProblems, toCallView, type CallView,
} from '@/lib/calls/shared'

const NO = 'You do not have permission to do this.'
const MAX_CALLS_PER_MINUTE = 6
/** Someone else called this person this recently: ask before calling again. */
const RECENT_CALL_MINUTES = 30

/**
 * Who a phone belongs to now, when it was paired again with another login after this one. The app keeps one
 * login at a time, so the earlier pairing never answers again.
 */
async function phoneMovedTo(db: ReturnType<typeof createServiceClient>, phone: { id: string; push_token: string | null; created_at: string }): Promise<string | null> {
  if (!phone.push_token) return null
  const { data } = await db.from('call_devices').select('user_id, created_at').eq('push_token', phone.push_token).is('revoked_at', null)
    .neq('id', phone.id).gt('created_at', phone.created_at).order('created_at', { ascending: false }).limit(1)
  return data?.[0] ? staffName(db, data[0].user_id) : null
}
const movedMessage = (name: string) => `This phone is now paired with ${name}’s login. A phone works for one login at a time: pair it again here to use it for yours.`

export interface MyPhone { /** Set when the phone was later paired with someone else's login */ movedTo?: string | null; paired: boolean; connected: boolean; model: string; lastSeen: string | null; problems: string[]; /** recordings still on the phone */ waiting: number }

export async function getMyPhone(): Promise<MyPhone | null> {
  let staff
  try { staff = await requireCrmAction('leads', 'edit') } catch { return null }
  const db = createServiceClient()
  const { data } = await db.from('call_devices').select('id, model, created_at, last_seen_at, push_token, health').eq('user_id', staff.id).is('revoked_at', null).maybeSingle()
  if (!data) return { paired: false, connected: false, model: '', lastSeen: null, problems: [], waiting: 0 }
  const movedTo = await phoneMovedTo(db, data)
  return {
    movedTo, paired: true, connected: !movedTo && isPhoneConnected(data.last_seen_at), model: data.model, lastSeen: data.last_seen_at,
    problems: phoneProblems(data.health, !!data.push_token), waiting: Number(data.health?.waiting) || 0,
  }
}

/**
 * "Check now": signals this person's phone. The id belongs to no call, so the phone asks for it, is told there is
 * nothing to dial, and that answer updates "last seen". The browser then watches for the new time.
 */
export async function checkMyPhone(): Promise<{ ok: true; lastSeen: string } | { ok: false; error: string }> {
  let staff
  try { staff = await requireCrmAction('leads', 'edit') } catch { return { ok: false, error: NO } }
  const db = createServiceClient()
  const { data: phone } = await db.from('call_devices').select('id, created_at, last_seen_at, push_token').eq('user_id', staff.id).is('revoked_at', null).maybeSingle()
  if (!phone) return { ok: false, error: 'No phone is paired with your login yet.' }
  if (!phone.push_token) return { ok: false, error: 'Finish the setup in the Bhuwanta Caller app on your phone.' }
  const movedTo = await phoneMovedTo(db, phone)
  if (movedTo) return { ok: false, error: movedMessage(movedTo) }
  const sent = await sendDialSignal(phone.push_token, randomUUID())
  if (sent.ok) return { ok: true, lastSeen: phone.last_seen_at }
  if (sent.gone) await db.from('call_devices').update({ push_token: null }).eq('id', phone.id)
  return { ok: false, error: sent.gone ? 'The app was removed from your phone. Install it and pair again.' : 'The signal to your phone could not be sent. Please try again.' }
}

/** Disconnects this person's own phone at once: it can no longer dial or upload. Nobody else's phone is touched. */
export async function removeMyPhone(): Promise<{ ok: true } | { ok: false; error: string }> {
  let staff
  try { staff = await requireCrmAction('leads', 'edit') } catch { return { ok: false, error: NO } }
  const { error } = await createServiceClient().from('call_devices').update({ revoked_at: new Date().toISOString(), push_token: null })
    .eq('user_id', staff.id).is('revoked_at', null)
  return error ? { ok: false, error: 'Could not remove the phone. Please try again.' } : { ok: true }
}

/** A QR code for this person's own phone. Making a new one cancels the last one. */
export async function createPairingCode(): Promise<{ code: string; qr: string; expiresAt: string } | { error: string }> {
  let staff
  try { staff = await requireCrmAction('leads', 'edit') } catch { return { error: NO } }
  if (!pushConfigured()) return { error: 'Phone calling is not set up on the server yet. Ask the Super Admin to add the Firebase keys.' }
  const db = createServiceClient()
  const code = newPairingCode()
  const expiresAt = new Date(Date.now() + PAIRING_MINUTES * 60_000).toISOString()
  await db.from('call_pairing_codes').delete().eq('user_id', staff.id).is('used_at', null)
  const { error } = await db.from('call_pairing_codes').insert({ code_hash: hashSecret(code), user_id: staff.id, expires_at: expiresAt })
  if (error) return { error: 'Could not make a code. Please try again.' }
  const qr = await QRCode.toDataURL(`bhuwantacaller://pair?${new URLSearchParams({ s: getSiteUrl(), c: code })}`, { margin: 1, width: 320 })
  return { code, qr, expiresAt }
}

export type StartCallResult =
  | { ok: true; callId: string; number: string }
  | { ok: false; error: string; needsPhone?: boolean; recent?: boolean }

/**
 * Tells this person's own phone to call this lead. The browser sends a lead id, never a number,
 * and the number is checked here, so a lead made from a public form cannot hide a dial code.
 */
export async function startCall(leadId: string, callAnyway = false): Promise<StartCallResult> {
  let staff
  try { staff = await requireCrmAction('leads', 'edit') } catch { return { ok: false, error: NO } }
  if (!isUuid(leadId)) return { ok: false, error: 'Lead not found.' }
  const db = createServiceClient()
  // Read together: someone is waiting for the phone to ring.
  const [{ data: lead }, { data: phone }, callerName, allowed] = await Promise.all([
    db.from('leads').select('id, phone').eq('id', leadId).maybeSingle(),
    db.from('call_devices').select('id, created_at, push_token').eq('user_id', staff.id).is('revoked_at', null).maybeSingle(),
    staffName(db, staff.id),
    canSeeLead(staff, leadId),
  ])
  if (!lead || !allowed) return { ok: false, error: 'Lead not found.' }
  const number = dialablePhoneNumber(lead.phone || '')
  if (!number) return { ok: false, error: 'This lead has no valid phone number.' }

  if (!phone) return { ok: false, needsPhone: true, error: 'No phone is paired with your login yet.' }
  if (!phone.push_token) return { ok: false, needsPhone: true, error: 'Finish the setup in the Bhuwanta Caller app on your phone.' }

  const [movedTo] = await Promise.all([phoneMovedTo(db, phone), expireRequests(db, { deviceId: phone.id })])
  if (movedTo) return { ok: false, needsPhone: true, error: movedMessage(movedTo) }
  const since = (ms: number) => new Date(Date.now() - ms).toISOString()
  const { data: lately } = await db.from('lead_calls').select('status, requested_at').eq('user_id', staff.id).eq('source', 'crm').gte('requested_at', since(60_000))
  if ((lately || []).length >= MAX_CALLS_PER_MINUTE) return { ok: false, error: 'Too many calls in one minute. Please wait a moment.' }
  if ((lately || []).some((c: any) => c.status === 'dialing' && c.requested_at >= since(10_000))) return { ok: false, error: 'Your phone is already dialling.' }

  if (!callAnyway) {
    const { data: other } = await db.from('lead_calls').select('user_name, requested_at').eq('phone_key', callPhoneKey(number)).neq('user_id', staff.id)
      .in('status', ['requested', 'dialing', 'ended']).gte('requested_at', since(RECENT_CALL_MINUTES * 60_000)).order('requested_at', { ascending: false }).limit(1)
    if (other?.[0]) return { ok: false, recent: true, error: `${other[0].user_name || 'Someone else'} called this person ${formatAgo(other[0].requested_at)}.` }
  }

  const { data: call, error } = await db.from('lead_calls').insert({
    lead_id: lead.id, phone_key: callPhoneKey(number), user_id: staff.id, user_name: callerName, device_id: phone.id,
    direction: 'outgoing', source: 'crm', status: 'requested', expires_at: new Date(Date.now() + DIAL_SECONDS * 1000).toISOString(),
  }).select('id').maybeSingle()
  if (error?.code === '23505') return { ok: false, error: 'Your phone is already dialling.' }
  if (error || !call) return { ok: false, error: 'Could not start the call. Please try again.' }

  const sent = await sendDialSignal(phone.push_token, call.id)
  if (!sent.ok) {
    await db.from('lead_calls').update({ status: 'failed', fail_reason: 'signal' }).eq('id', call.id).eq('status', 'requested')
    if (sent.gone) await db.from('call_devices').update({ push_token: null }).eq('id', phone.id)
    return { ok: false, needsPhone: sent.gone, error: sent.gone ? 'The app was removed from your phone. Install it and pair again.' : 'The signal to your phone could not be sent. Please try again.' }
  }
  return { ok: true, callId: call.id, number }
}

/**
 * Notes for one call, and the lead's status after it. People edit their own calls; Call Recordings → Edit
 * can correct anyone's notes. A status needs Leads → Edit, and changes the lead only when it is picked
 * for the first time or changed, so correcting an old note never moves a lead back.
 */
export async function saveCallNote(callId: string, input: { note: string; status?: string; leadId?: string | null }): Promise<{ ok: true } | { ok: false; error: string }> {
  const manager = await requireCrmAction('recordings', 'edit').catch(() => null)
  const seller = await requireCrmAction('leads', 'edit').catch(() => null)
  const staff = manager ?? seller
  const status = input?.status
  if (!staff || (status !== undefined && !seller)) return { ok: false, error: NO }
  if (!isUuid(callId)) return { ok: false, error: 'Call not found.' }
  const db = createServiceClient()
  if (status !== undefined) {
    const { data: known } = await db.from('lead_statuses').select('key').eq('key', String(status)).maybeSingle()
    if (!known) return { ok: false, error: 'Please choose a status.' }
  }
  const { data: call } = await db.from('lead_calls').select('user_id, result').eq('id', callId).maybeSingle()
  if (!call) return { ok: false, error: 'Call not found.' }
  if (!manager && call.user_id !== staff.id) return { ok: false, error: 'You can only add notes to your own calls.' }

  const { error } = await db.from('lead_calls').update({
    note: String(input.note || '').trim().slice(0, CALL_NOTE_MAX) || null, noted_at: new Date().toISOString(), ...(status !== undefined ? { result: status } : {}),
  }).eq('id', callId)
  if (error) return { ok: false, error: 'Could not save. Please try again.' }

  if (status !== undefined && status !== call.result && isUuid(input.leadId)) {
    const { data: lead } = await db.from('leads').select('status').eq('id', input.leadId).maybeSingle()
    if (lead && (lead.status || 'new') !== status) {
      const r = await updateLeadStatus(input.leadId, status)
      if (!r.success) {
        await db.from('lead_calls').update({ result: call.result ?? null }).eq('id', callId) // so saving again tries again
        return { ok: false, error: 'Notes saved, but the lead status could not be changed. Please try again.' }
      }
    }
  }
  return { ok: true }
}

export interface LeadCallSummary { calls: number; recordings: number; needsNote: boolean }

/** Call counts for the leads on screen, found by phone number so duplicate leads share them. */
export async function getCallSummaries(leadIds: string[]): Promise<Record<string, LeadCallSummary>> {
  let staff
  try { staff = await requireCrmAction('leads', 'view') } catch { return {} }
  const ids = await visibleLeadIds(staff, (Array.isArray(leadIds) ? leadIds : []).filter(isUuid).slice(0, 100))
  if (!ids.length) return {}
  const db = createServiceClient()
  const { data: leads } = await db.from('leads').select('id, phone').in('id', ids)
  const keyOf = new Map<string, string>((leads || []).map((l: any) => [l.id, phoneMatchKey(l.phone)]))
  const keys = [...new Set([...keyOf.values()].filter(Boolean))]
  const cols = 'id, lead_id, phone_key, user_id, result, note, duration_seconds, recording_status'
  const [byKey, byLead] = await Promise.all([
    keys.length ? db.from('lead_calls').select(cols).in('phone_key', keys).in('status', ['dialing', 'ended']).limit(5000) : { data: [] },
    db.from('lead_calls').select(cols).in('lead_id', ids).in('status', ['dialing', 'ended']).limit(5000),
  ])
  const calls = [...new Map([...(byKey.data || []), ...(byLead.data || [])].map((c: any) => [c.id, c])).values()]
  const out: Record<string, LeadCallSummary> = {}
  for (const id of ids) {
    const key = keyOf.get(id)
    const mine = calls.filter((c: any) => c.lead_id === id || (key && c.phone_key === key))
    if (mine.length) out[id] = {
      calls: mine.length, recordings: mine.filter((c: any) => c.recording_status === 'saved').length,
      needsNote: mine.some((c: any) => c.user_id === staff.id && !c.result && !c.note && c.duration_seconds > 0),
    }
  }
  return out
}

/** Every call with this lead, newest first. */
export async function getLeadCalls(leadId: string): Promise<{ data: CallView[]; error?: string }> {
  let staff
  try { staff = await requireCrmAction('leads', 'view') } catch { return { data: [], error: NO } }
  if (!isUuid(leadId) || !(await canSeeLead(staff, leadId))) return { data: [], error: 'Lead not found.' }
  const db = createServiceClient()
  const { data: lead } = await db.from('leads').select('phone').eq('id', leadId).maybeSingle()
  if (!lead) return { data: [], error: 'Lead not found.' }
  const key = phoneMatchKey(lead.phone)
  const { data, error } = await db.from('lead_calls').select(CALL_VIEW_COLUMNS).in('status', ['dialing', 'ended'])
    .or(key ? `lead_id.eq.${leadId},phone_key.eq."${key}"` : `lead_id.eq.${leadId}`).order('requested_at', { ascending: false }).limit(200)
  if (error) return { data: [], error: 'Could not load the calls.' }
  return { data: (data || []).map(toCallView) }
}
