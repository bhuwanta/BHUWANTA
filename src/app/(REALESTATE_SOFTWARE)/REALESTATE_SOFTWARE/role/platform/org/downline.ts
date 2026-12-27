import { fetchAllRows, fetchByIds } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/data/fetch-all'
// Shared s_realestate_users.parent_id tree-walking helpers — used by
// user-management (downline scoping, §4), the commission payout engine
// (upline chain, §3b), and the registrations/dashboard scoping for
// sales-tier pages (§8). Single source so the walk logic isn't
// reimplemented per caller.

import { createServiceClient } from '@/lib/supabase/server'
import { isSalesRole, type RealEstateRole } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/access/permissions'

type ServiceClient = ReturnType<typeof createServiceClient>

/** Everyone below `rootId` by parent_id, as a query the caller can filter,
 * sort and page (migration 025). Never fetch a team's ids just to filter
 * by them: the list goes in the request URL and a team of several hundred
 * makes it too long. `assigned` adds the Directors linked to a Governing
 * Council member in s_director_gc and everyone under them; `self` adds
 * the person themselves. `columns` must include every column you sort by
 * (fetchAllRows sorts by id), or the database rejects the query. */
export function teamMembersQuery(
  supabaseAdmin: ServiceClient,
  rootId: string,
  columns: string,
  options: { self?: boolean; assigned?: boolean; count?: 'exact' } = {}
) {
  return supabaseAdmin
    .rpc(
      's_team_members',
      { root: rootId, include_self: options.self ?? false, include_assigned: options.assigned ?? false },
      options.count ? { count: options.count } : {}
    )
    .select(columns)
}

/** Registrations submitted by `rootId` or anyone below them. `columns`
 * must include every column you sort by, and `assigned` means the same,
 * as above. */
export function teamRegistrationsQuery(supabaseAdmin: ServiceClient, rootId: string, columns: string, options: { assigned?: boolean } = {}) {
  return supabaseAdmin.rpc('s_team_registrations', { root: rootId, include_assigned: options.assigned ?? false }).select(columns)
}

/** Every descendant id of `rootId` (the whole downline, not just direct
 * reports) — HIERARCHY.md §4's per-tier walling. Throws if the lookup
 * fails: a silently short list would hide people, or let a check that
 * depends on the full team pass when it shouldn't. */
export async function getDownlineIds(supabaseAdmin: ServiceClient, rootId: string): Promise<string[]> {
  const { data, error } = await fetchAllRows(() => teamMembersQuery(supabaseAdmin, rootId, 'id'))
  if (error) throw error
  return data.map((r: any) => r.id as string)
}

/** The staff who report straight to `personId`: everyone below Director by
 * parent_id, and for a Governing Council member the Directors linked to
 * them in s_director_gc (a Director's parent_id only says who created the
 * account). Customers are not staff and are never included. Includes people
 * who are switched off. Throws if a lookup fails. */
export async function getDirectReports(supabaseAdmin: ServiceClient, personId: string, personRole: string): Promise<any[]> {
  const columns = 'id, full_name, bhuwanta_id, role, is_active'
  const { data: staff, error } = await fetchAllRows(() =>
    supabaseAdmin.from('s_realestate_users').select(columns).eq('parent_id', personId).neq('role', 'customer').neq('role', 'director')
  )
  if (error) throw error
  if (personRole !== 'governing_council') return staff

  const { data: links, error: linksError } = await fetchAllRows(() => supabaseAdmin.from('s_director_gc').select('director_id').eq('gc_id', personId), 1000, 'director_id')
  if (linksError) throw linksError
  const { data: directors, error: directorsError } = await fetchByIds(links.map((l: any) => l.director_id as string), (ids) =>
    supabaseAdmin.from('s_realestate_users').select(columns).in('id', ids)
  )
  if (directorsError) throw directorsError
  return [...directors, ...staff]
}

/** Everyone a caller may see in User Management, below them in the tree
 * (never themselves, never anyone above or beside them).
 * - Sales tiers: their parent_id downline.
 * - Governing Council: their own parent_id downline (people they created)
 *   plus every Director assigned to them in s_director_gc and everyone
 *   under those Directors — the same tree the org chart shows them.
 * Company, IT and Operation Manager are unscoped and never call this. */
export async function getVisibleTreeIds(supabaseAdmin: ServiceClient, caller: { id: string; role: string }): Promise<string[]> {
  const { data, error } = await fetchAllRows(() => teamMembersQuery(supabaseAdmin, caller.id, 'id', { assigned: caller.role === 'governing_council' }))
  if (error) throw error
  return data.map((r: any) => r.id as string)
}

export interface PendingSaleInfo {
  registrationId: string
  projectName: string
  areaName: string
  customerName: string
  sellerName: string
  submittedAt: string
  plotSizeSqyd: number
}

/** Every 'pending_registration' sale submitted by `rootId` or anyone in
 * their downline. Used to BLOCK a "Reports To" / Director→GC
 * reassignment until those sales are finished — see
 * reassignReportsToAction and setDirectorGcAction. Since migration 026
 * each sale carries its own payout_plan from submission, so a move no
 * longer changes who is paid on it; only a sale submitted before that
 * (payout_plan is null) still depends on the live chain. */
export async function getSubtreePendingSales(supabaseAdmin: ServiceClient, rootId: string): Promise<PendingSaleInfo[]> {
  const { data, error } = await fetchAllRows(() => teamRegistrationsQuery(
      supabaseAdmin,
      rootId,
      `id, plot_size_sqyd, submitted_at, customer_name,
       s_projects ( name ),
       s_areas ( name ),
       seller:s_realestate_users!submitted_by ( full_name )`
    )
    .eq('status', 'pending_registration')
    .order('submitted_at', { ascending: true }))
  // Must not read as "no pending sales": this result blocks reassignments.
  if (error) throw error

  return (data || []).map((r: any) => ({
    registrationId: r.id as string,
    projectName: r.s_projects?.name || 'Unknown project',
    areaName: r.s_areas?.name || '',
    customerName: r.customer_name as string,
    sellerName: r.seller?.full_name || 'Unknown',
    submittedAt: r.submitted_at as string,
    plotSizeSqyd: Number(r.plot_size_sqyd),
  }))
}

/** Every role's payout scope, from S_payout_rules (migration 010/011). A
 * role with no row is treated as 'chain' — the restrictive default, so a
 * newly created role can never accidentally start being paid on every
 * sale company-wide before IT has said so. 'director_assigned'
 * (migration 011) is resolved through S_director_gc — only
 * governing_council uses it today; see the company-wide-append block in
 * getUplineChain below. */
export type PayoutScope = 'chain' | 'company_wide' | 'director_assigned' | 'company_wide_split'

async function getPayoutScopes(supabaseAdmin: ServiceClient): Promise<Map<string, PayoutScope>> {
  const { data, error } = await supabaseAdmin.from('s_payout_rules').select('role_code, scope')
  // Must not read as "no rules": that would drop Company and Governing Council.
  if (error) throw error
  return new Map((data || []).map((r: any) => [r.role_code as string, r.scope as PayoutScope]))
}

/** Builds the list of people (besides the seller) who earn on a sale.
 * WHO is paid is policy read from S_payout_rules; HOW MUCH each of them
 * gets is computeCommissionBreakdown's job, off S_commission_rates.
 *
 * Two independent controls, both set from the IT-only Payout Rules page:
 *
 *  - Per role, `scope`. 'chain' means the role only earns when it
 *    actually sits in this seller's own parent_id upline — the wing rule
 *    (a Director is paid on their own wing's sales, not another
 *    Director's). 'company_wide' means every active holder earns on
 *    every sale regardless of wing, which is how Governing Council and
 *    CEO are seeded, since HIERARCHY.md §3b is explicit that "CEO's cut
 *    is computed on every sale" and parent_id can't encode that (a
 *    Director may literally have been created by IT rather than by GC).
 *
 *  - Per person, `earns_commission`. Lets one holder stop earning while
 *    keeping their role and access. Worth knowing for a 'chain' role:
 *    excluding the only holder of a tier doesn't delete that tier's
 *    share — the gap flows up to the next tier above them. A
 *    switched-off account (is_active) is skipped the same way, though
 *    switching someone off moves their team first (switch-off-actions.ts),
 *    so normally nobody is left below one.
 *
 * Throws if any lookup fails or the chain loops: a chain cut short looks
 * like a valid one and would pay the wrong people.
 *
 * The seller is always excluded by id: buildPayoutPlan already puts
 * them at the head of the chain, and a second row for the same person
 * would violate migration 007's UNIQUE(registration_id, payee_id) and
 * abort the entire payout insert for that sale. */
export async function getUplineChain(
  supabaseAdmin: ServiceClient,
  sellerId: string,
  sellerRole: RealEstateRole
): Promise<{ id: string; role: RealEstateRole }[]> {
  const scopes = await getPayoutScopes(supabaseAdmin)
  const scopeOf = (role: string): PayoutScope => scopes.get(role) || 'chain'

  // The live sales-tier set, NOT the static SALES_RANK_ORDER array. That
  // array only knows the 8 built-in roles, so a role created via the
  // Roles/Commissions page (migration 008) failed isSalesRole(), broke
  // the walk at that ancestor, and silently truncated everyone above
  // them out of the payout. Also gives us each role's rank for ordering
  // the company-wide appends below. Read directly rather than through
  // getSalesRoleOrder, which falls back to the built-in roles on an error
  // and would drop a created role from the payout.
  const { data: roleOrder, error: roleOrderError } = await supabaseAdmin.from('s_role_definitions').select('role_code').order('rank', { ascending: true })
  if (roleOrderError) throw roleOrderError
  const salesRankOf = new Map<string, number>((roleOrder || []).map((r: any, i: number) => [r.role_code as string, i]))
  const salesTierCount = salesRankOf.size
  const isChainWalkable = (role: string) => salesRankOf.has(role)

  const chain: { id: string; role: RealEstateRole }[] = []
  const { data: seller, error: sellerError } = await supabaseAdmin.from('s_realestate_users').select('parent_id').eq('id', sellerId).single()
  if (sellerError) throw sellerError
  let nextId = seller.parent_id as string | null
  const walked = new Set<string>([sellerId])

  while (nextId) {
    if (walked.has(nextId)) throw new Error('The reporting line loops back on itself.')
    walked.add(nextId)

    const { data: parent, error: parentError } = await supabaseAdmin
      .from('s_realestate_users')
      .select('id, role, parent_id, is_active, earns_commission')
      .eq('id', nextId)
      .single()
    if (parentError) throw parentError
    if (!isChainWalkable(parent.role as string)) break

    // Keep walking past someone who is skipped, rather than stopping —
    // their own upline is still in this seller's wing and still earns.
    // A 'company_wide' role is skipped here and picked up by the append
    // step instead, so it can never land in the chain twice.
    const skip = parent.is_active === false || parent.earns_commission === false || scopeOf(parent.role as string) !== 'chain'
    if (!skip) {
      chain.push({ id: parent.id, role: parent.role as RealEstateRole })
    }
    nextId = parent.parent_id
  }

  const seen = new Set<string>([sellerId, ...chain.map((c) => c.id)])

  // 'company_wide_split' (migration 013, e.g. CEO) is appended exactly
  // like 'company_wide' — every active holder still earns on every
  // sale. Only WHO earns is decided here; HOW MUCH each of several
  // holders keeps (divided equally for a split role) is payout-engine.ts's
  // job, applied after this chain is built.
  const companyWideRoles = [...scopes.entries()].filter(([, scope]) => scope === 'company_wide' || scope === 'company_wide_split').map(([role]) => role)

  for (const role of companyWideRoles) {
    const { data: holders, error: holdersError } = await supabaseAdmin
      .from('s_realestate_users')
      .select('id')
      .eq('role', role)
      .eq('is_active', true)
      .eq('earns_commission', true)
      .order('created_at', { ascending: true })
    if (holdersError) throw holdersError

    for (const holder of holders || []) {
      if (seen.has(holder.id)) continue
      seen.add(holder.id)
      chain.push({ id: holder.id, role: role as RealEstateRole })
    }
  }

  // 'director_assigned' (migration 011) — only governing_council has an
  // assignment table (S_director_gc) to resolve through today, unlike
  // the blanket company-wide loop above: find the SELLER'S OWN upline
  // Director (their own id if the seller already is one), then that one
  // Director's one assigned GC. A GC or CEO seller has no parent_id
  // (admin peers aren't in the downline tree), so findUplineDirectorId
  // correctly returns null for them and GC is skipped on their own
  // sale — same as it was already excluded from the seen set if they
  // happened to hold this role themselves. A Director created before
  // being assigned yields no row here — skipped rather than guessed,
  // and visible as a gap on the hierarchy visualizer.
  if (scopeOf('governing_council') === 'director_assigned') {
    const directorId = await findUplineDirectorId(supabaseAdmin, sellerId, sellerRole)
    if (directorId) {
      const { data: assignment, error: assignmentError } = await supabaseAdmin.from('s_director_gc').select('gc_id').eq('director_id', directorId).maybeSingle()
      if (assignmentError) throw assignmentError
      if (assignment?.gc_id && !seen.has(assignment.gc_id)) {
        const { data: gcUser, error: gcError } = await supabaseAdmin
          .from('s_realestate_users')
          .select('id, is_active, earns_commission')
          .eq('id', assignment.gc_id)
          .maybeSingle()
        if (gcError) throw gcError
        if (gcUser?.is_active && gcUser.earns_commission) {
          seen.add(gcUser.id)
          chain.push({ id: gcUser.id, role: 'governing_council' })
        }
      }
    }
  }

  // Order the WHOLE chain lowest tier first — not just the appended
  // part. computeCommissionBreakdown walks it expecting each tier to sit
  // above the one before, taking the gap between them; a role landing
  // out of order both floors its own line to 0% via clampNonNegative and
  // hands the next tier up an inflated gap. That is not hypothetical:
  // appending a mid-table role (a company-wide GM) after Director paid
  // GM nothing and paid Governing Council 8% instead of 2%.
  //
  // S_role_definitions.rank counts DOWN the hierarchy (Director is index
  // 0, LIA last), while the chain has to run UP it, so the sales index is
  // inverted here. Governing Council and CEO aren't in that table and sit
  // above every sales tier, in that order.
  const chainPosition = (role: string): number => {
    if (salesRankOf.has(role)) return salesTierCount - salesRankOf.get(role)!
    if (role === 'governing_council') return salesTierCount + 1
    if (role === 'ceo') return salesTierCount + 2
    return salesTierCount + 3
  }
  chain.sort((a, b) => chainPosition(a.role) - chainPosition(b.role))

  return chain
}

/** Finds the nearest Director in `personId`'s own chain — themselves if
 * they already are one, otherwise the first sales-tier ancestor with
 * role='director' walking up via parent_id. Used to gate "Registration
 * Done" (§3c/§8a — only the seller's own upline Director, not any
 * Director company-wide) and to resolve which Project(s) a non-Director
 * seller may pick from on the New Registration form (§5's "whole
 * downline inherits the Director's Project assignments"). Returns null
 * if no Director is found in the chain (shouldn't happen for a real
 * sales-tier account, but a caller should treat null as "no projects
 * available" rather than throwing). Throws if a lookup fails or the chain
 * loops — that is not the same as having no Director. */
export async function findUplineDirectorId(supabaseAdmin: ServiceClient, personId: string, personRole: RealEstateRole): Promise<string | null> {
  if (personRole === 'director') return personId

  const { data: person, error: personError } = await supabaseAdmin.from('s_realestate_users').select('parent_id').eq('id', personId).single()
  if (personError) throw personError
  let nextId = person.parent_id as string | null
  const walked = new Set<string>([personId])

  while (nextId) {
    if (walked.has(nextId)) throw new Error('The reporting line loops back on itself.')
    walked.add(nextId)

    const { data: parent, error: parentError } = await supabaseAdmin.from('s_realestate_users').select('id, role, parent_id').eq('id', nextId).single()
    if (parentError) throw parentError
    if (parent.role === 'director') return parent.id
    if (!isSalesRole(parent.role as RealEstateRole)) return null

    nextId = parent.parent_id
  }
  return null
}
