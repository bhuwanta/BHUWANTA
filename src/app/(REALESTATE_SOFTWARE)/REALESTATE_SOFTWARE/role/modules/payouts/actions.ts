'use server'
import { fetchAllRows } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/data/fetch-all'

import { createServiceClient } from '@/lib/supabase/server'
import { verifyCaller } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/auth'
import { isAdminPeer, isOperationManager } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/access/permissions'
import { lineAbove } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/modules/hierarchy/tree-rules'
import { computePool, customerTotal } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/engines/payout/commission'
import { requirePageModule } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/access/nav-modules'

/** IT/CEO/Governing Council keep read-only company-wide visibility into
 * the payout queue (oversight, same as Registrations §7), but ONLY
 * Operation Manager can act on it (§7d) — see requireOperationManager
 * below. This is the disbursement side of the pipeline: the payout
 * engine (payout-engine.ts) only ever writes rows as 'pending' —
 * nothing else moves them forward, since there's no real payment
 * gateway wired up (same reason customer payment is a manual "Mark as
 * Paid" stub, not real Razorpay). */
async function requireCanViewPayouts() {
  const caller = await verifyCaller()
  // Payouts is for the Operation Manager and Company (plus IT, who runs
  // the system). Governing Council never has it, whatever a toggle says.
  if (!caller || caller.role === 'governing_council' || !(isAdminPeer(caller.role) || isOperationManager(caller.role))) {
    return { ok: false as const, error: 'Only IT, Company or the Operation Manager can view payouts.' }
  }
  // On top of the role check: Company and the Operation Manager also need
  // the Payouts module switched on for them by IT. IT itself isn't
  // governed (requirePageModule waves it through), so IT can always
  // reach Payouts to fix things.
  const mod = await requirePageModule('payouts')
  if (!mod.ok) return { ok: false as const, error: mod.error }
  return { ok: true as const, role: caller.role, id: caller.id }
}

/** The sole authorized approver for actually marking a payout paid —
 * and only while IT has Payouts switched on for the Operation Manager. */
async function requireOperationManager() {
  const caller = await verifyCaller()
  if (!caller || !isOperationManager(caller.role)) {
    return { ok: false as const, error: 'Only the Operation Manager can approve payouts.' }
  }
  const mod = await requirePageModule('payouts')
  if (!mod.ok) return { ok: false as const, error: mod.error }
  return { ok: true as const, id: caller.id }
}

/** Per-sale totals the Payouts page needs (total distributed, how many
 * lines are still pending) — computed here, server-side, from the DB
 * rows. The page groups/displays these; it never sums or counts money
 * itself. Keyed by registration id. */
export interface SaleTotals {
  totalDistributed: number
  pendingCount: number
  lineCount: number
}

export async function getAllPayoutsAction() {
  try {
    const verified = await requireCanViewPayouts()
    if (!verified.ok) return { success: false, data: [] as any[], saleTotals: {} as Record<string, SaleTotals>, canApprove: false, error: verified.error }

    const supabaseAdmin = createServiceClient()
    const { data, error } = await fetchAllRows(() => supabaseAdmin
      .from('s_sales_payouts')
      .select(`
        id, payee_id, role, commission_percentage, tier_percentage, previous_tier_percentage, computed_amount, amount, payout_status, scheduled_for, processed_at, created_at,
        payee:s_realestate_users!payee_id ( full_name ),
        s_new_registrations (
          id, submitted_by, plot_size_sqyd, submitted_at, customer_name,
          s_projects ( name ),
          s_areas ( name ),
          seller:s_realestate_users!submitted_by ( full_name, role )
        )
      `)
      .order('created_at', { ascending: false }))

    if (error) throw error

    // Governing Council has no Payouts access (requireCanViewPayouts),
    // so every viewer here gets the full company-wide view.
    const rows: any[] = data || []
    const saleTotals: Record<string, SaleTotals> = {}
    for (const row of rows as any[]) {
      const regId = row.s_new_registrations?.id
      if (!regId) continue
      if (!saleTotals[regId]) saleTotals[regId] = { totalDistributed: 0, pendingCount: 0, lineCount: 0 }
      saleTotals[regId].totalDistributed += Number(row.amount)
      saleTotals[regId].lineCount += 1
      if (row.payout_status === 'pending' || row.payout_status === 'processing') saleTotals[regId].pendingCount += 1
    }

    return { success: true, data: rows, saleTotals, canApprove: isOperationManager(verified.role) }
  } catch (error: any) {
    console.error('Error fetching all payouts:', error)
    return { success: false, data: [] as any[], saleTotals: {} as Record<string, SaleTotals>, canApprove: false, error: error.message }
  }
}

/** The seller and everyone above them by parent_id, nearest first, plus the
 * Governing Council member assigned to their Director. What lineAbove needs
 * to place a sale on the chart. Structural on purpose: someone on the line
 * whose earnings are off isn't a payee but must still be drawn. */
async function getSellerLine(supabaseAdmin: ReturnType<typeof createServiceClient>, sellerId: string) {
  type Person = { id: string; role: string; parent_id: string | null }
  const load = async (id: string) => {
    const { data, error } = await supabaseAdmin.from('s_realestate_users').select('id, role, parent_id').eq('id', id).maybeSingle()
    if (error) throw error
    return data as Person | null
  }
  const seller = await load(sellerId)
  if (!seller) return null

  // Bounded: a looped parent_id must not hang the request. A Director's own
  // parent_id is only whoever created the account, so the walk ends there.
  const above: Person[] = []
  let last = seller
  for (let hops = 0; last.role !== 'director' && last.parent_id && hops < 25; hops++) {
    const parent = await load(last.parent_id)
    if (!parent) break
    above.push(parent)
    last = parent
  }

  let council: { id: string; role: string } | null = null
  if (last.role === 'director') {
    const { data, error } = await supabaseAdmin.from('s_director_gc').select('gc_id').eq('director_id', last.id).maybeSingle()
    if (error) throw error
    if (data?.gc_id) council = { id: data.gc_id as string, role: 'governing_council' }
  }
  return { seller: seller as { id: string; role: string }, above: above as { id: string; role: string }[], council }
}

/** Per-payee detail for the graph's own cards — their tier % and the
 * real amount they got on THIS sale, straight from S_sales_payouts, not
 * recomputed. */
export interface PayeeFinancial {
  role: string
  /** Whether this person made the sale. Not the same as having nobody
   * below them: a seller whose earnings are off has no payout row, and
   * the next person up then earns their full rate. */
  isSeller: boolean
  percentage: number
  amount: number
  /** This role's own full tier rate, and whichever rate sits directly
   * below them in this specific chain (0 for the lowest earner — nobody
   * below them earned into their share). percentage above is always
   * tierPercentage - previousTierPercentage, EXCEPT the seller, who
   * earns their full tierPercentage regardless of what's below them —
   * same distinction PayoutsPage.tsx's own breakdown already draws.
   * Carried so the card can show the actual subtraction, not just the
   * answer. */
  tierPercentage: number
  previousTierPercentage: number
  /** How many people are currently sharing this role's marginal cut on
   * THIS sale (migration 013 — a 'company_wide_split' role, e.g. CEO,
   * divides its cut equally among however many active holders were in
   * the chain when payout-engine.ts ran). 1 for every non-split role,
   * and for a split role with only one active holder. `percentage`/
   * `amount` above are already the real, divided-down per-person figures
   * straight from S_sales_payouts — this is only carried so the card can
   * add a "split N ways" note, not to redo any math. */
  splitCount: number
}

/** Everything the graph needs to draw the actual math for one sale — a
 * customer card showing land value vs. what they paid, and per-payee
 * cards showing their own cut. computePool is the SAME function
 * payout-engine.ts uses to build the real commission pool
 * (plotSize × rate, paisa-precise), used here with
 * base_price_at_submission for the pool commissions are cut from. The
 * customer's total comes from customerTotal, the same as the customer
 * portal's own "Total Amount" figure. */
export interface SaleFinancials {
  customerId: string | null
  customerName: string
  plotSizeSqyd: number
  basePricePerSqyd: number
  mrpPerSqyd: number
  totalCustomerPaid: number
  commissionPool: number
  totalCommissionPaid: number
  payeeDetails: Record<string, PayeeFinancial>
}

/** Who actually got paid on one specific sale — the real S_sales_payouts
 * rows for `registrationId`, not a hypothetical preview against a
 * nominal pool. Drives the per-card "Visualize" button on the Payouts
 * page: each transaction highlights exactly its own seller + payee
 * chain on the hierarchy graph, not a role-wide guess. */
export async function getPayoutLineageForRegistrationAction(registrationId: string) {
  try {
    const verified = await requireCanViewPayouts()
    if (!verified.ok)
      return {
        success: false,
        error: verified.error,
        sellerId: null as string | null,
        payeeIds: [] as string[],
        sellerName: '',
        projectName: '',
        plotSize: null as number | null,
        expandPath: [] as string[],
        saleIds: [] as string[],
        financials: null as SaleFinancials | null,
      }

    const supabaseAdmin = createServiceClient()
    const [{ data: reg }, { data: allLines }] = await Promise.all([
      supabaseAdmin
        .from('s_new_registrations')
        .select(
          `id, submitted_by, plot_size_sqyd, base_price_at_submission, mrp_at_submission, final_total_amount, customer_name, customer_user_id,
           seller:s_realestate_users!submitted_by ( full_name ),
           s_projects ( name )`
        )
        .eq('id', registrationId)
        .maybeSingle(),
      supabaseAdmin.from('s_sales_payouts').select('payee_id, role, commission_percentage, tier_percentage, previous_tier_percentage, amount').eq('registration_id', registrationId),
    ])
    const lines: any[] = allLines || []
    if (!reg)
      return {
        success: false,
        error: 'Sale not found.',
        sellerId: null as string | null,
        payeeIds: [] as string[],
        sellerName: '',
        projectName: '',
        plotSize: null as number | null,
        expandPath: [] as string[],
        saleIds: [] as string[],
        financials: null as SaleFinancials | null,
      }

    // The line from the top down to the seller, by the chart's own rules.
    // Every Company account opens (they are the chart's roots), but only the
    // people on this sale are drawn: the seller, everyone paid, and whoever
    // stands between them, earning or not, so the line has no gaps.
    const [line, { data: topRows }] = await Promise.all([
      getSellerLine(supabaseAdmin, reg.submitted_by as string),
      supabaseAdmin.from('s_realestate_users').select('id, role').eq('role', 'ceo').eq('is_active', true).order('created_at', { ascending: true }),
    ])
    const companies = (topRows || []) as { id: string; role: string }[]
    const payeeIds = lines.map((l: any) => l.payee_id as string)
    const company = companies.find((c) => payeeIds.includes(c.id)) || companies[0] || null
    const linePath = (line && lineAbove(line.seller, line.above, line.council, company, null)?.expandPath) || []
    const expandPath = [...new Set([...companies.map((c) => c.id), ...linePath])]
    const saleIds = [...new Set([reg.submitted_by as string, ...payeeIds, ...linePath])]

    const plotSize = Number(reg.plot_size_sqyd)
    const payeeDetails: Record<string, PayeeFinancial> = {}
    let totalCommissionPaid = 0

    // How many payout rows on THIS sale share the same role — a
    // 'company_wide_split' role (e.g. 3 active CEOs) produces one row
    // per holder, each already carrying the divided-down percentage/
    // amount; counting them here is enough to know "split N ways"
    // without re-deriving the math from S_payout_rules.
    //
    // The seller's own row is excluded, exactly as payout-engine.ts
    // excludes it from the split itself — theirs is a personal
    // full-rate commission for closing the sale, not a share of the
    // role's band.
    const roleCounts = new Map<string, number>()
    ;(lines || []).forEach((l: any) => {
      if (l.payee_id === reg.submitted_by) return
      roleCounts.set(l.role as string, (roleCounts.get(l.role as string) || 0) + 1)
    })

    ;(lines || []).forEach((l: any) => {
      const amount = Number(l.amount)
      const isSeller = l.payee_id === reg.submitted_by
      payeeDetails[l.payee_id as string] = {
        role: l.role as string,
        isSeller,
        percentage: Number(l.commission_percentage),
        amount,
        tierPercentage: Number(l.tier_percentage),
        previousTierPercentage: Number(l.previous_tier_percentage),
        splitCount: isSeller ? 1 : roleCounts.get(l.role as string) || 1,
      }
      totalCommissionPaid += amount
    })

    const financials: SaleFinancials = {
      customerId: (reg.customer_user_id as string) || null,
      customerName: (reg.customer_name as string) || 'Unknown',
      plotSizeSqyd: plotSize,
      basePricePerSqyd: Number(reg.base_price_at_submission),
      mrpPerSqyd: Number(reg.mrp_at_submission),
      totalCustomerPaid: customerTotal(reg),
      commissionPool: computePool(plotSize, Number(reg.base_price_at_submission)),
      totalCommissionPaid,
      payeeDetails,
    }

    return {
      success: true,
      sellerId: reg.submitted_by as string,
      payeeIds,
      sellerName: (reg as any).seller?.full_name || '',
      projectName: (reg as any).s_projects?.name || '',
      plotSize: reg.plot_size_sqyd as number | null,
      expandPath,
      saleIds,
      financials,
    }
  } catch (error: any) {
    console.error('Error fetching payout lineage:', error)
    return {
      success: false,
      error: error.message || 'Failed to load who got paid.',
      sellerId: null as string | null,
      payeeIds: [] as string[],
      sellerName: '',
      projectName: '',
      plotSize: null as number | null,
      expandPath: [] as string[],
      saleIds: [] as string[],
      financials: null as SaleFinancials | null,
    }
  }
}

/** The wallet-scoped version of the visualizer: what ONE payee is
 * allowed to see about a sale they personally earned on. Rooted at the
 * caller's own node rather than the Company, so the tree only ever runs
 * DOWNWARD from them — an LA who sold sees themselves and the customer,
 * a Director sees the branch of their own team that led to the sale.
 *
 * Entitlement is "you have a payout row on this sale", not a role check:
 * this is reached from their own Wallet, where every row is by
 * definition a line they were paid. Deliberately narrower than
 * getPayoutLineageForRegistrationAction above — only the caller's OWN
 * commission is returned, never anyone else's, so nobody learns what
 * their upline or downline earned from a page about their own wallet. */
export async function getMySaleLineageAction(registrationId: string) {
  const empty = {
    success: false,
    error: '',
    rootId: null as string | null,
    sellerId: null as string | null,
    expandPath: [] as string[],
    sellerName: '',
    projectName: '',
    plotSize: null as number | null,
    financials: null as SaleFinancials | null,
  }

  try {
    const caller = await verifyCaller()
    if (!caller) return { ...empty, error: 'Not authenticated.' }

    const supabaseAdmin = createServiceClient()

    const { data: myLine } = await supabaseAdmin
      .from('s_sales_payouts')
      .select('payee_id, role, commission_percentage, tier_percentage, previous_tier_percentage, amount')
      .eq('registration_id', registrationId)
      .eq('payee_id', caller.id)
      .maybeSingle()

    if (!myLine) return { ...empty, error: 'You were not paid on this sale.' }

    const { data: reg } = await supabaseAdmin
      .from('s_new_registrations')
      .select(
        `id, submitted_by, plot_size_sqyd, base_price_at_submission, mrp_at_submission, final_total_amount, customer_name, customer_user_id,
         seller:s_realestate_users!submitted_by ( full_name ),
         s_projects ( name )`
      )
      .eq('id', registrationId)
      .maybeSingle()
    if (!reg) return { ...empty, error: 'Sale not found.' }

    // The ids between the caller and the seller, top-down: exactly what the
    // graph has to open to bring the seller (and the customer hanging off
    // them) on screen. Empty when the caller made the sale: their own node
    // is the whole tree.
    const line = await getSellerLine(supabaseAdmin, reg.submitted_by as string)
    const self = { id: caller.id, role: caller.role as string }
    const expandPath = (line && lineAbove(line.seller, line.above, line.council, self.role === 'ceo' ? self : null, caller.id)?.expandPath) || []

    const plotSize = Number(reg.plot_size_sqyd)
    const financials: SaleFinancials = {
      customerId: (reg.customer_user_id as string) || null,
      customerName: (reg.customer_name as string) || 'Unknown',
      plotSizeSqyd: plotSize,
      basePricePerSqyd: Number(reg.base_price_at_submission),
      mrpPerSqyd: Number(reg.mrp_at_submission),
      totalCustomerPaid: customerTotal(reg),
      commissionPool: computePool(plotSize, Number(reg.base_price_at_submission)),
      // Their own line only — not the sale's full payout total, which
      // would leak the rest of the chain's earnings by subtraction.
      totalCommissionPaid: Number(myLine.amount),
      payeeDetails: {
        [caller.id]: {
          role: myLine.role as string,
          isSeller: reg.submitted_by === caller.id,
          percentage: Number(myLine.commission_percentage),
          amount: Number(myLine.amount),
          tierPercentage: Number(myLine.tier_percentage),
          previousTierPercentage: Number(myLine.previous_tier_percentage),
          splitCount: 1,
        },
      },
    }

    return {
      success: true,
      error: '',
      rootId: caller.id,
      sellerId: reg.submitted_by as string,
      expandPath,
      sellerName: (reg as any).seller?.full_name || '',
      projectName: (reg as any).s_projects?.name || '',
      plotSize: reg.plot_size_sqyd as number | null,
      financials,
    }
  } catch (error: any) {
    console.error('Error fetching own sale lineage:', error)
    return { ...empty, error: error.message || 'Failed to load this sale.' }
  }
}

/** Marks one payout row as actually paid — the manual stub for real
 * disbursement. Sets processed_at to now; doesn't touch anyone else's
 * rows for the same registration (each payee's line is disbursed
 * independently, not all-or-nothing per sale). */
export async function markPayoutCompletedAction(payoutId: string) {
  try {
    const verified = await requireOperationManager()
    if (!verified.ok) return { success: false, error: verified.error }

    const supabaseAdmin = createServiceClient()
    const { data: payout } = await supabaseAdmin.from('s_sales_payouts').select('payout_status').eq('id', payoutId).single()
    if (!payout) return { success: false, error: 'Payout not found.' }
    if (payout.payout_status === 'completed') return { success: false, error: 'Already marked completed.' }

    // Pinned to "not completed yet" so two clicks can't both succeed.
    const { data: updated, error } = await supabaseAdmin
      .from('s_sales_payouts')
      .update({ payout_status: 'completed', processed_at: new Date().toISOString() })
      .eq('id', payoutId)
      .neq('payout_status', 'completed')
      .select('id')

    if (error) throw error
    if (!updated || updated.length === 0) {
      return { success: false, error: 'This payout changed while you were marking it: it was already paid, or the sale was undone. Reload the page before paying anyone.' }
    }
    return { success: true, message: 'Payout marked as paid.' }
  } catch (error: any) {
    console.error('Error marking payout completed:', error)
    return { success: false, error: error.message || 'Failed to update payout.' }
  }
}
