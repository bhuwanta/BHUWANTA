'use server'

import { revalidatePath } from 'next/cache'
import { randomUUID } from 'crypto'
import { createServiceClient } from '@/lib/supabase/server'
import { requireCrmAction, getCrmStaff } from '@/lib/auth/permissions'
import { MAX_RECHARGE, WALLET_KEY, computeWallet, normalizeWallet, spendSince, sumPricingCost, type Recharge, type WalletView } from '@/lib/whatsapp-wallet'

/** WhatsApp wallet for the Bulk Sender: recharges you record, minus what Meta reports as spent. */

const GRAPH = 'https://graph.facebook.com/v21.0'

export interface WhatsAppWalletInfo extends WalletView {
  configured: boolean
  lowAt: number
  recharges: Recharge[]
  /** ₹ per message, from WHATSAPP_COST_PER_MESSAGE */
  costPerMessage: number
  spendError?: string
  error?: string
}

async function view() { try { await requireCrmAction('bulk_sender', 'view'); return { ok: true as const } } catch { return { ok: false as const, error: 'You do not have permission to do this.' } } }
async function superAdmin() {
  try { await requireCrmAction('bulk_sender', 'edit') } catch { return { ok: false as const, error: 'You do not have permission to do this.' } }
  const staff = await getCrmStaff()
  return staff?.isSuperAdmin ? { ok: true as const } : { ok: false as const, error: 'Only the Super Admin can do this.' }
}

async function load(db: ReturnType<typeof createServiceClient>) {
  const { data } = await db.from('crm_settings').select('value').eq('key', WALLET_KEY).maybeSingle()
  try { return normalizeWallet(data?.value ? JSON.parse(data.value) : null) } catch { return normalizeWallet(null) }
}

async function save(db: ReturnType<typeof createServiceClient>, w: ReturnType<typeof normalizeWallet>) {
  return db.from('crm_settings').upsert({ key: WALLET_KEY, value: JSON.stringify(w), updated_at: new Date().toISOString() })
}

const costPerMessage = () => { const n = Number(process.env.WHATSAPP_COST_PER_MESSAGE); return Number.isFinite(n) && n > 0 ? n : 1 }

/** What Meta says was spent on messages since `since` (₹). Meta updates this about once a day. */
async function fetchSpend(since: Date): Promise<{ spend: number | null; error?: string }> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN
  const waba = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID
  const missing = [!waba && 'WHATSAPP_BUSINESS_ACCOUNT_ID', !token && 'WHATSAPP_ACCESS_TOKEN'].filter(Boolean)
  if (missing.length) return { spend: null, error: `${missing.join(' and ')} ${missing.length > 1 ? 'are' : 'is'} not set on this server, so the spend cannot be read.` }
  try {
    const start = Math.floor(since.getTime() / 1000), end = Math.floor(Date.now() / 1000)
    const fields = `pricing_analytics.start(${start}).end(${end}).granularity(MONTHLY).dimensions(["PRICING_CATEGORY"])`
    const res = await fetch(`${GRAPH}/${encodeURIComponent(waba as string)}?fields=${encodeURIComponent(fields)}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })
    const json = await res.json()
    if (!res.ok) return { spend: null, error: json?.error?.message || `Meta error ${res.status}` }
    return { spend: sumPricingCost(json) }
  } catch (e: any) {
    return { spend: null, error: e?.message || 'Could not reach Meta' }
  }
}

export async function getWhatsAppWallet(): Promise<WhatsAppWalletInfo> {
  const base = { configured: false, recharged: 0, spend: null, balance: 0, low: false, empty: false, lowAt: 0, recharges: [] as Recharge[], costPerMessage: costPerMessage() }
  const auth = await view()
  if (!auth.ok) return { ...base, error: auth.error }
  const db = createServiceClient()
  const w = await load(db)
  const since = spendSince(w)
  const spendRes = since ? await fetchSpend(since) : { spend: 0 as number | null, error: undefined }
  const v = computeWallet(w, spendRes.spend)
  return { ...v, configured: !!process.env.WHATSAPP_ACCESS_TOKEN, lowAt: w.lowAt, recharges: w.recharges.slice(-5).reverse(), costPerMessage: costPerMessage(), spendError: spendRes.error }
}

/** Records a recharge you made in Meta's Billing Hub. Super Admin only. */
export async function addWhatsAppRecharge(amount: number, note?: string): Promise<{ success: boolean; error?: string }> {
  const auth = await superAdmin()
  if (!auth.ok) return { success: false, error: auth.error }
  const n = Math.round(Number(amount) * 100) / 100
  if (!Number.isFinite(n) || n <= 0 || n > MAX_RECHARGE) return { success: false, error: `Enter an amount between ₹1 and ₹${MAX_RECHARGE.toLocaleString('en-IN')}.` }
  const db = createServiceClient()
  const w = await load(db)
  w.recharges.push({ id: randomUUID(), amount: n, at: new Date().toISOString(), note: String(note || '').trim().slice(0, 80) || undefined })
  const { error } = await save(db, normalizeWallet(w))
  if (error) return { success: false, error: error.message }
  revalidatePath('/crm/bulk-sender')
  return { success: true }
}

/** Removes a recharge entered by mistake. Super Admin only. */
export async function removeWhatsAppRecharge(id: string): Promise<{ success: boolean; error?: string }> {
  const auth = await superAdmin()
  if (!auth.ok) return { success: false, error: auth.error }
  const db = createServiceClient()
  const w = await load(db)
  const { error } = await save(db, { ...w, recharges: w.recharges.filter((r) => r.id !== id) })
  if (error) return { success: false, error: error.message }
  revalidatePath('/crm/bulk-sender')
  return { success: true }
}

/** The balance below which the card turns amber ("recharge soon"). Super Admin only. */
export async function setWhatsAppLowBalance(amount: number): Promise<{ success: boolean; error?: string }> {
  const auth = await superAdmin()
  if (!auth.ok) return { success: false, error: auth.error }
  const n = Number(amount)
  if (!Number.isFinite(n) || n < 0 || n > MAX_RECHARGE) return { success: false, error: 'Enter a valid amount.' }
  const db = createServiceClient()
  const w = await load(db)
  const { error } = await save(db, { ...w, lowAt: n })
  if (error) return { success: false, error: error.message }
  return { success: true }
}
