// Not a Server Action module on purpose: everything exported from a
// 'use server' file becomes publicly callable. This runs only from
// server-side actions (registration-status, payout-rules).

// Commission payout engine — HIERARCHY.md §3b/§10 item 3, in two halves:
//  - buildPayoutPlan, when a sale is SUBMITTED: walks the seller's real
//    upline chain and records who earns and at what rates.
//  - runCommissionPayout, from markRegistrationDoneAction: applies the
//    tiered-percentage-difference formula (commission.ts, pure/no I/O) to
//    that saved plan, then marks the sale done and writes one
//    S_sales_payouts row per participant in a single database step.
// Neither may carry on past a failed lookup: a short chain or a missing
// rate looks like a valid result and pays the wrong people.

import { createServiceClient } from '@/lib/supabase/server'
import { getUplineChain } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/org/downline'
import { computePlannedPayouts, computePool, isPayoutPlan, type CommissionRatesMap, type PayoutPlan } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/engines/payout/commission'
import type { RealEstateRole } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/access/permissions'

type ServiceClient = ReturnType<typeof createServiceClient>

const PAYOUT_DELAY_MS = 48 * 60 * 60 * 1000 // 48h, §3c step 10

/** Who would earn on a sale by `sellerId` right now, and at what rates.
 * A seller whose earnings are switched off (Payout Rules) earns nothing on
 * their own sale either. Throws if any lookup fails. */
export async function buildPayoutPlan(supabaseAdmin: ServiceClient, sellerId: string, sellerRole: RealEstateRole): Promise<PayoutPlan> {
  const [uplineChain, { data: seller, error: sellerError }, { data: ratesData, error: ratesError }, { data: splitRows, error: splitError }] = await Promise.all([
    getUplineChain(supabaseAdmin, sellerId, sellerRole),
    supabaseAdmin.from('s_realestate_users').select('earns_commission').eq('id', sellerId).single(),
    supabaseAdmin.from('s_commission_rates').select('role, percentage'),
    supabaseAdmin.from('s_payout_rules').select('role_code').eq('scope', 'company_wide_split'),
  ])
  if (sellerError) throw sellerError
  if (ratesError) throw ratesError
  if (splitError) throw splitError

  const rates: CommissionRatesMap = {}
  ;(ratesData || []).forEach((r: any) => {
    rates[r.role as RealEstateRole] = Number(r.percentage)
  })

  const sellerEarns = seller.earns_commission !== false
  return {
    version: 1,
    sellerEarns,
    people: sellerEarns ? [{ id: sellerId, role: sellerRole }, ...uplineChain] : uplineChain,
    rates,
    splitRoles: (splitRows || []).map((r: any) => r.role_code as string),
  }
}

/** Marks a paid sale done and records its payouts, both or neither.
 * `completed: false` means the sale was no longer paid and pending. */
export async function runCommissionPayout(
  supabaseAdmin: ServiceClient,
  registrationId: string,
  doneBy: string
): Promise<{ success: true; completed: boolean } | { success: false; error: string }> {
  try {
    const { data: registration, error: regError } = await supabaseAdmin
      .from('s_new_registrations')
      .select('plot_size_sqyd, base_price_at_submission, submitted_by, payout_plan, seller:s_realestate_users!submitted_by(role)')
      .eq('id', registrationId)
      .single()
    if (regError) throw regError

    const pool = computePool(Number(registration.plot_size_sqyd), Number(registration.base_price_at_submission))
    if (pool <= 0) {
      return { success: false, error: 'the plot size or Base Price on this sale is not valid. Contact IT.' }
    }

    let plan: unknown = registration.payout_plan
    if (plan == null) {
      // Submitted before migration 026, so nothing was saved with it.
      const sellerRole = (registration.seller as any)?.role as RealEstateRole | undefined
      if (!sellerRole) throw new Error('Could not resolve seller role for payout calculation.')
      plan = await buildPayoutPlan(supabaseAdmin, registration.submitted_by, sellerRole)
    }
    if (!isPayoutPlan(plan)) {
      return { success: false, error: 'the commission details saved with this sale are damaged. Contact IT.' }
    }

    const scheduledFor = new Date(Date.now() + PAYOUT_DELAY_MS).toISOString()
    const payouts = computePlannedPayouts(plan, pool).map((line) => ({
      payee_id: line.id,
      role: line.role,
      commission_percentage: line.percentage,
      tier_percentage: line.tierPercentage,
      previous_tier_percentage: line.previousTierPercentage,
      computed_amount: line.rawAmount,
      amount: line.amount,
      scheduled_for: scheduledFor,
    }))
    if (payouts.length === 0) {
      return { success: false, error: 'nobody on this sale can earn commission. Ask IT to check Roles & Commission and Payout Rules.' }
    }

    const { data: completed, error } = await supabaseAdmin.rpc('s_complete_registration', { registration: registrationId, done_by: doneBy, payouts })
    if (error) throw error
    return { success: true, completed: completed === true }
  } catch (error: any) {
    console.error('Error running commission payout:', error)
    return { success: false, error: 'the commission could not be worked out. Please try again, and contact IT if it keeps happening.' }
  }
}
