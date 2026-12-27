'use server'
import { fetchAllRows } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/data/fetch-all'

import { createServiceClient } from '@/lib/supabase/server'
import { verifyCaller } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/auth'
import { ROLE_LABELS, getSalesRoleOrder, isAdminPeer } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/access/permissions'
import { requirePageModule } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/access/nav-modules'
import { teamMembersQuery, teamRegistrationsQuery } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/org/downline'

/** CEO/GC earn commission (§3a); IT doesn't, so IT's dashboard skips
 * this call entirely (see AdminDashboard.tsx). Deliberately takes no
 * userId parameter — earnings are always the verified caller's own, so
 * there's no client-suppliable id for one admin peer to pull another's
 * (e.g. IT reading CEO's commission) even via a direct Server Action
 * call bypassing the UI. */
export async function getMyEarningsAction() {
  try {
    const caller = await verifyCaller()
    if (!caller) return { success: false, totalEarned: 0, totalPaid: 0, totalPending: 0 }

    const supabaseAdmin = createServiceClient()
    const { data, error } = await fetchAllRows(() => supabaseAdmin
      .from('s_sales_payouts')
      .select('amount, payout_status')
      .eq('payee_id', caller.id))

    if (error) throw error

    const total = (data || []).reduce((sum: number, row: any) => sum + Number(row.amount), 0);
    const paid = (data || []).filter((r: any) => r.payout_status === 'completed').reduce((sum: number, row: any) => sum + Number(row.amount), 0);

    // Computed here so no client component ever subtracts these two
    // figures itself.
    return { success: true, totalEarned: total, totalPaid: paid, totalPending: total - paid };
  } catch (error: any) {
    console.error('Error fetching earnings:', error);
    return { success: false, totalEarned: 0, totalPaid: 0, totalPending: 0 };
  }
}

export async function getAdminDashboardStatsAction() {
  try {
    // Module gate: hiding the nav link isn't enough — a crafted
    // direct call to this action must fail the same way.
    const _mod = await requirePageModule('dashboard')
    // Company-wide counts: only the roles that have the admin dashboard.
    if (!_mod.ok || !isAdminPeer(_mod.caller.role)) return { totalUsers: 0, totalAreas: 0, totalProjects: 0, usersByRole: [], registrationCounts: { pending_registration: 0, registration_done: 0, cancelled: 0 }, commissionPercentage: null } as any
    const caller = await verifyCaller()
    const supabaseAdmin = createServiceClient()

    const [areasRes, projectsRes, doneRes, pendingRes, cancelledRes, rateRes] = await Promise.all([
      supabaseAdmin.from('s_areas').select('id', { count: 'exact', head: true }),
      supabaseAdmin.from('s_projects').select('id', { count: 'exact', head: true }),
      supabaseAdmin.from('s_new_registrations').select('id', { count: 'exact', head: true }).eq('status', 'registration_done'),
      supabaseAdmin.from('s_new_registrations').select('id', { count: 'exact', head: true }).eq('status', 'pending_registration'),
      supabaseAdmin.from('s_new_registrations').select('id', { count: 'exact', head: true }).eq('status', 'cancelled'),
      // CEO/Governing Council's own tier % (§3a) — IT has no row in
      // S_commission_rates at all (not commission-eligible), so this
      // naturally resolves to null for IT without any special-casing.
      caller ? supabaseAdmin.from('s_commission_rates').select('percentage').eq('role', caller.role).maybeSingle() : Promise.resolve({ data: null }),
    ])

    const commissionPercentage = rateRes.data ? Number((rateRes.data as any).percentage) : null

    const registrationCounts = {
      pending_registration: pendingRes.count || 0,
      registration_done: doneRes.count || 0,
      cancelled: cancelledRes.count || 0,
    };
    // Governing Council counts only sales made in their own line.
    if (caller?.role === 'governing_council') {
      const { data: teamSales, error } = await fetchAllRows(() => teamRegistrationsQuery(supabaseAdmin, caller.id, 'id, status', { assigned: true }))
      if (error) throw error
      const countOf = (status: string) => teamSales.filter((r: any) => r.status === status).length
      registrationCounts.pending_registration = countOf('pending_registration')
      registrationCounts.registration_done = countOf('registration_done')
      registrationCounts.cancelled = countOf('cancelled')
    }

    // Present in a stable, meaningful order (admin peers first, then the
    // real sales-tier cascade top-to-bottom — built-in + any
    // admin-created roles, from S_role_definitions) rather than
    // whatever order the DB returns.
    const salesRoleOrder = await getSalesRoleOrder(supabaseAdmin)
    // Company (role code `ceo`) sits above Governing Council: its head
    // count is shown only to the Company itself and to IT.
    const showCompany = caller?.role === 'ceo' || caller?.role === 'it'
    // IT is separate from the Company tree, so the Company's counts skip it.
    const roleOrder = [...(caller?.role === 'ceo' ? [] : ['it']), ...(showCompany ? ['ceo'] : []), 'governing_council', ...salesRoleOrder.map((r) => r.role_code), 'customer'];
    const dynamicLabels = new Map(salesRoleOrder.map((r) => [r.role_code, r.label]));
    // CEO/Governing Council's renamed labels (migration 011) — a direct
    // query rather than going through getFixedRoleLabelsAction, since
    // this is already server-side in the same request.
    const { data: fixedLabelRows } = await supabaseAdmin.from('s_role_labels').select('role_code, label')
    ;(fixedLabelRows || []).forEach((r: any) => dynamicLabels.set(r.role_code, r.label))

    // One exact-count query per role, head:true — NOT a bulk fetch of
    // every user's role column grouped client-side. Supabase's hosted
    // platform caps the ROWS a query body can return (1000 by default,
    // regardless of count:'exact' being requested), so past 1,000 total
    // users a bulk fetch silently truncates and undercounts whichever
    // roles' rows happen to sort past that cutoff — confirmed live: this
    // dashboard read "Total Users: 1000" against a real 1,093, and the
    // per-role breakdown was similarly short for the deepest sales
    // tiers. head:true requests return no body rows at all, so the cap
    // never applies; the count itself is still exact regardless of size.
    // Governing Council counts only its own tree (same scope as User
    // Management) — never the roles above or beside it.
    let roleCounts: { count: number | null }[]
    if (caller?.role === 'governing_council') {
      const { data, error } = await fetchAllRows(() => teamMembersQuery(supabaseAdmin, caller.id, 'id, role', { assigned: true }))
      if (error) throw error
      const byRole = new Map<string, number>()
      for (const r of data) {
        byRole.set((r as any).role, (byRole.get((r as any).role) || 0) + 1)
      }
      roleCounts = roleOrder.map((role) => ({ count: byRole.get(role) || 0 }))
    } else {
      roleCounts = await Promise.all(
        roleOrder.map((role) => supabaseAdmin.from('s_realestate_users').select('id', { count: 'exact', head: true }).eq('role', role))
      )
    }
    const usersByRoleOrdered = roleOrder
      .map((role, i) => ({
        role,
        // dynamicLabels checked first — see the identical comment in
        // CommissionRatesPage.tsx's roleLabel(): the 8 built-in sales-tier
        // roles already have a static ROLE_LABELS entry, which would
        // otherwise always shadow a rename.
        label: dynamicLabels.get(role) || ROLE_LABELS[role as keyof typeof ROLE_LABELS] || role,
        count: roleCounts[i].count || 0,
      }))
      .filter((r) => r.count > 0);

    const totalUsers = usersByRoleOrdered.reduce((sum, r) => sum + r.count, 0);

    return {
      success: true,
      totalUsers,
      usersByRole: usersByRoleOrdered,
      totalAreas: areasRes.count || 0,
      totalProjects: projectsRes.count || 0,
      registrationCounts,
      commissionPercentage,
    };
  } catch (error: any) {
    console.error('Error fetching dashboard stats:', error);
    return {
      success: false,
      totalUsers: 0,
      usersByRole: [],
      totalAreas: 0,
      totalProjects: 0,
      registrationCounts: { pending_registration: 0, registration_done: 0, cancelled: 0 },
      commissionPercentage: null as number | null,
    };
  }
}

/** IT-only: how many emails Resend can still send today. Resend's API
 * exposes no "remaining" figure on read endpoints, so this counts the
 * emails listed since 00:00 UTC (Resend's daily quota window) and
 * subtracts that from the plan's daily cap — RESEND_DAILY_LIMIT, default
 * 100 (the free plan). The list is newest-first, so paging stops at the
 * first page that reaches back past today. */
export async function getEmailQuotaAction(): Promise<
  { success: true; sentToday: number; dailyLimit: number; remaining: number } | { success: false; error: string }
> {
  try {
    const caller = await verifyCaller()
    if (!caller || caller.role !== 'it') return { success: false, error: 'Not authorized.' }

    const apiKey = process.env.RESEND_API_KEY
    if (!apiKey) return { success: false, error: 'RESEND_API_KEY is not set.' }

    const dailyLimit = Number(process.env.RESEND_DAILY_LIMIT) || 100
    const startOfDayUtc = new Date()
    startOfDayUtc.setUTCHours(0, 0, 0, 0)

    let sentToday = 0
    let after: string | undefined
    // Hard stop at 20 pages (2,000 emails) — well above any daily cap
    // this card is meant for, and keeps a runaway loop off the rate limit.
    for (let page = 0; page < 20; page++) {
      const url = `https://api.resend.com/emails?limit=100${after ? `&after=${after}` : ''}`
      const res = await fetch(url, { headers: { Authorization: `Bearer ${apiKey}` }, cache: 'no-store' })
      if (!res.ok) return { success: false, error: `Resend API error (${res.status}).` }
      const body = (await res.json()) as { has_more?: boolean; data?: { id: string; created_at: string }[] }
      const rows = body.data || []
      const todays = rows.filter((r) => new Date(r.created_at.replace(' ', 'T').replace(/\+00$/, 'Z')) >= startOfDayUtc)
      sentToday += todays.length
      if (!body.has_more || rows.length === 0 || todays.length < rows.length) break
      after = rows[rows.length - 1].id
    }

    return { success: true, sentToday, dailyLimit, remaining: Math.max(0, dailyLimit - sentToday) }
  } catch (error: any) {
    console.error('getEmailQuotaAction error:', error)
    return { success: false, error: error?.message || 'Failed to read email quota.' }
  }
}
