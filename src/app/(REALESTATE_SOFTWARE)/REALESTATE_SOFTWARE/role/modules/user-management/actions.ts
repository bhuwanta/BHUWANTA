'use server'
import { fetchAllRows } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/data/fetch-all'
import { listAllAuthUsers } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/list-all-auth-users'

import { createServiceClient } from '@/lib/supabase/server'
import { verifyCaller } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/auth'
import { sendSetupPasswordEmail } from '@/lib/emails/resend'
import { canCreateRoleDynamic, canManageRoleDynamic, canViewRole, isAdminPeer, isOperationManager, isSalesRole, getSalesRoleOrder, type RealEstateRole, type SalesRoleOrderEntry } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/access/permissions'
import { normalizePhone, validatePhone } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/policies/phone-policy'
import { getDirectReports, getDownlineIds, getSubtreePendingSales, getVisibleTreeIds, teamMembersQuery } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/org/downline'
import { validatePassword } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/policies/password-policy'
import { requirePageModule } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/access/nav-modules'
import { getSetPasswordUrl } from '@/lib/site-url'

export async function checkUserManagementModuleStatusAction(role: RealEstateRole) {
  try {
    const _caller = await verifyCaller();
    if (!_caller) return { success: false, isEnabled: false };
    const supabaseAdmin = createServiceClient();

    const { data: moduleData } = await supabaseAdmin
      .from('s_modules')
      .select('enabled_roles')
      .eq('module_key', 'user_management')
      .maybeSingle();

    if (!moduleData) return { success: true, isEnabled: false };

    const isEnabled = (moduleData.enabled_roles || []).includes(role);
    return { success: true, isEnabled };
  } catch (error: any) {
    console.error('Error checking user management module status:', error);
    return { success: false, isEnabled: false };
  }
}

/** Live counts of active accounts for the two singleton-protected roles
 * (Operation Manager, Company/ceo — see the guards in
 * toggleExecutiveStatusAction/deleteExecutiveAction below). Drives the
 * UI so the toggle for the LAST active one of either is disabled
 * up front, the same way a user's own row already is, instead of
 * letting the click through and only then bouncing off the server-side
 * guard with an alert. */
export async function getSingletonRoleCountsAction(): Promise<{ operation_manager: number; ceo: number }> {
  const caller = await verifyCaller()
  if (!caller || caller.role === 'customer') return { operation_manager: 0, ceo: 0 }
  const supabaseAdmin = createServiceClient()
  const [om, ceo] = await Promise.all([
    supabaseAdmin.from('s_realestate_users').select('id', { count: 'exact', head: true }).eq('role', 'operation_manager').eq('is_active', true),
    supabaseAdmin.from('s_realestate_users').select('id', { count: 'exact', head: true }).eq('role', 'ceo').eq('is_active', true),
  ])
  return { operation_manager: om.count || 0, ceo: ceo.count || 0 }
}

/**
 * Every mutating action below takes `callerRole`/`callerId` params for
 * UI convenience, but those are client-supplied and NEVER trusted for
 * authorization — this re-derives the real caller from the session
 * before any permission check runs. A crafted direct call to a Server
 * Action (bypassing the page/button that normally invokes it) with a
 * forged `callerRole: 'it'` is rejected here rather than silently
 * trusted, since `createServiceClient()` bypasses RLS and would
 * otherwise have no other check standing in the way.
 */
async function verifyOrReject() {
  const caller = await verifyCaller();
  if (!caller) {
    return { ok: false as const, error: 'Not authenticated, or your account is inactive.' };
  }
  return { ok: true as const, id: caller.id, role: caller.role };
}

/** Same as verifyOrReject, for the actions that change accounts: a sales
 * tier also needs the User Management module switched on, so turning it off
 * stops the action itself and not just the page. */
async function verifyCanChangeUsers() {
  const gate = await requirePageModule('user_management');
  if (!gate.ok) return { ok: false as const, error: gate.error };
  return { ok: true as const, id: gate.caller.id, role: gate.caller.role };
}

/** Full names are capped at 15 characters (trimmed), on create and edit. */
const FULL_NAME_MAX = 15
function validateFullName(name: string): string | null {
  const n = (name || '').trim()
  if (!n) return 'Enter a full name.'
  if (n.length > FULL_NAME_MAX) return `Full name can be at most ${FULL_NAME_MAX} characters.`
  return null
}

export async function createExecutiveAction(
  _callerRole: RealEstateRole,
  _callerId: string,
  data: {
    fullName: string
    phone: string
    email: string
    role: RealEstateRole
  }
) {
  try {
    const verified = await verifyCanChangeUsers();
    if (!verified.ok) return { success: false, error: verified.error };
    const { id: callerId, role: callerRole } = verified;

    const supabaseAdmin = createServiceClient()

    // The top tier (ceo, labelled "Company" — migration 014) is a
    // singleton, IT-only creation — a bespoke branch rather than
    // canCreateRoleDynamic (which always denies 'ceo' as a target,
    // precisely so this can't be reached through the generic admin-peer
    // path by Governing Council too).
    if (data.role === 'ceo') {
      if (callerRole !== 'it') {
        return { success: false, error: 'Only IT can create the Company account.' }
      }
      const { count: companyCount } = await supabaseAdmin.from('s_realestate_users').select('id', { count: 'exact', head: true }).eq('role', 'ceo')
      if ((companyCount || 0) > 0) {
        return { success: false, error: 'A Company account already exists — only one is allowed.' }
      }
    } else {
      const rankOrder = await getSalesRoleOrder(supabaseAdmin)
      if (!canCreateRoleDynamic(callerRole, data.role, rankOrder)) {
        return { success: false, error: `A ${callerRole.replace('_', ' ')} cannot create a ${data.role.replace('_', ' ')} profile.` };
      }
    }

    // Normalize before validating AND before writing, so the stored
    // value is always bare digits — the phone is the login ID and the
    // key a returning customer is matched on, so "+91 98765 43210" and
    // "9876543210" must never end up as two different accounts.
    const nameError = validateFullName(data.fullName)
    if (nameError) return { success: false, error: nameError };
    data = { ...data, fullName: data.fullName.trim() }

    const phone = normalizePhone(data.phone)
    const phoneError = validatePhone(phone)
    if (phoneError) return { success: false, error: phoneError };

    // No admin-set password, ever — matches how a New Registration
    // auto-creates a Customer account (registrations/actions.ts): only
    // an email is provided here, Supabase creates the account with no
    // password at all, and the person sets their own via the emailed
    // setup link below. Nobody except the account holder ever knows
    // their password.
    const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email: data.email,
      email_confirm: true,
      user_metadata: {
        full_name: data.fullName,
        raw_phone: phone
      },
    })

    if (authError) {
      console.error('Error creating auth user:', authError);
      return { success: false, error: `Auth Error: ${authError.message}` }
    }

    const userId = authData.user.id

    // 2. Insert into public.S_realestate_users profile table.
    // parent_id: admin peers (it/ceo/governing_council) and Operation
    // Manager aren't part of the downline tree, so NULL. Every
    // sales-tier profile's parent_id is whoever created it (§6's
    // resolved upline-chain question).
    const parentId = (isAdminPeer(data.role) || isOperationManager(data.role)) ? null : callerId;

    const { data: insertedUser, error: profileError } = await supabaseAdmin
      .from('s_realestate_users')
      .insert({
        id: userId,
        phone,
        full_name: data.fullName,
        role: data.role,
        parent_id: parentId,
        // Migration 012: audit-only, records the real creator even for
        // admin peers (whose parent_id is always NULL above, since
        // they're deliberately outside the downline/org-chart tree —
        // e.g. a Governing Council member is a child of every active
        // CEO in the hierarchy graph, not just whoever created them).
        created_by: callerId,
        is_active: true,
      })
      .select('bhuwanta_id')
      .single()

    if (profileError) {
      console.error('Error creating user profile (trigger may have failed):', profileError);
      await supabaseAdmin.auth.admin.deleteUser(userId)
      return { success: false, error: `Profile Error: ${profileError.message}` }
    }

    // 2b. A brand-new Director starts assigned to every existing
    // Project — their whole downline (Sr.Core through LIA) inherits
    // these assignments (§5), so without this a fresh Director's team
    // couldn't submit a single New Registration until someone manually
    // ticked every checkbox in the Areas & Projects modal. Non-fatal:
    // this is a convenience default, not a requirement for the account
    // itself to exist, so a failure here is logged but doesn't roll
    // back the account that was already successfully created above.
    if (data.role === 'director') {
      const { data: allProjects, error: projectsError } = await supabaseAdmin.from('s_projects').select('id')
      if (projectsError) {
        console.error('Error fetching projects for default Director assignment:', projectsError)
      } else if (allProjects && allProjects.length > 0) {
        const { error: assignError } = await supabaseAdmin
          .from('s_director_projects')
          .insert(allProjects.map((p: { id: string }) => ({ project_id: p.id, director_id: userId })))
        if (assignError) {
          console.error('Error auto-assigning projects to new Director:', assignError)
        }
      }

      // 2c. Migration 012 / 011: a Director created directly BY a
      // Governing Council member starts already assigned to that GC's
      // wing — matches HIERARCHY.md's model (GC creates Directors under
      // them; that Director's whole downline belongs to that wing, not
      // any other GC's). Only fires when the caller IS a GC; a Director
      // created by IT/CEO directly still has no GC to infer, so still
      // starts in "Unassigned Directors" on the hierarchy graph, same
      // as before — that gap stays visible on purpose rather than
      // guessed at. Non-fatal, same as the project-assignment default
      // above: this is a convenience default, reassignable any time
      // afterward on the Payout Rules page, not a requirement for the
      // account to exist.
      if (callerRole === 'governing_council') {
        const { error: gcAssignError } = await supabaseAdmin
          .from('s_director_gc')
          .upsert({ director_id: userId, gc_id: callerId, updated_by: callerId, updated_at: new Date().toISOString() }, { onConflict: 'director_id' })
        if (gcAssignError) {
          console.error('Error auto-assigning new Director to creating Governing Council member:', gcAssignError)
        }
      }
    }

    // 3. Email them a secure link to set their own password.
    const { data: linkData, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
      type: 'recovery',
      email: data.email,
      options: {
        redirectTo: getSetPasswordUrl()
      }
    });

    if (linkError) {
      console.error('Error generating setup link:', linkError);
    } else if (linkData?.properties?.action_link) {
      await sendSetupPasswordEmail(data.email, data.fullName, linkData.properties.action_link);
    }

    return {
      success: true,
      message: `Successfully created ${data.role.replace('_', ' ')}. ID: ${insertedUser?.bhuwanta_id}`
    }
  } catch (error: any) {
    console.error('Server action error:', error)
    return { success: false, error: error.message || 'An unexpected error occurred' }
  }
}

/** Company (role code `ceo`) users are shown only to the Company role
 * and to IT, which creates and manages that account. Governing Council
 * and every other role never see them in lists or filter tabs. */
function canSeeCompanyUsers(role: RealEstateRole): boolean {
  return role === 'ceo' || role === 'it'
}

/** Company, IT and Operation Manager see and manage every user; every
 * other role (Governing Council and the sales tiers) only the people
 * below them in their own tree — never anyone above or beside them. */
function isTreeScoped(role: RealEstateRole): boolean {
  return role !== 'ceo' && role !== 'it' && role !== 'operation_manager'
}

export async function getExecutivesAction(
  _callerRole: RealEstateRole,
  _callerId: string,
  page: number = 1,
  limit: number = 50,
  searchQuery: string = '',
  roleFilter: RealEstateRole | 'all' = 'all',
  sortCol: string = 'created_at',
  sortDir: 'asc' | 'desc' = 'desc'
) {
  try {
    const verified = await verifyOrReject();
    if (!verified.ok) return { success: false, data: [], count: 0, error: verified.error };
    const { id: callerId, role: callerRole } = verified;

    // sortCol arrives from the browser — only allow the columns the table
    // actually sorts by, so a crafted value can't reach .order().
    const SORTABLE = ['created_at', 'bhuwanta_id', 'full_name', 'is_active', 'phone', 'role']
    if (!SORTABLE.includes(sortCol)) sortCol = 'created_at'
    if (sortDir !== 'asc' && sortDir !== 'desc') sortDir = 'desc'

    const supabaseAdmin = createServiceClient()

    if (isTreeScoped(callerRole)) {
      // Exactly the tabs this caller is offered.
      if (roleFilter !== 'all') {
        const allowed = await getFilterableRolesAction(callerRole)
        if (!allowed.includes(roleFilter as RealEstateRole)) {
          return { success: false, data: [], count: 0, error: 'Unauthorized role filter' };
        }
      }
    }

    // Rebuildable per page — a supabase-js query builder mutates itself
    // on each chained call, so a loop that pages through it (the role
    // sort below needs every matching row, not just one page) needs a
    // fresh builder per iteration rather than one shared, already-spent
    // instance.
    const buildQuery = () => {
      const columns = 'id, bhuwanta_id, full_name, role, phone, parent_id, is_active, created_at'
      // Governing Council and sales tiers: only their own tree (§4
      // walling), never a peer's team, never anyone above them. A
      // Governing Council member also sees their own row at the top of
      // their tree (the "Governing Council" tab), never another member's.
      const isGc = callerRole === 'governing_council'
      let q = isTreeScoped(callerRole)
        ? teamMembersQuery(supabaseAdmin, callerId, columns, { self: isGc, assigned: isGc, count: 'exact' })
        : supabaseAdmin.from('s_realestate_users').select(columns, { count: 'exact' })
      if (!isTreeScoped(callerRole)) {
        // Company/IT/Operation Manager: no tree scoping.
        if (roleFilter !== 'all') q = q.eq('role', roleFilter)
        // IT and Operation Manager are separate from the Company tree:
        // the Company sees its whole tree but never those accounts.
        if (callerRole === 'ceo') q = q.not('role', 'in', '(it,operation_manager)')
        // IT sits above Operation Manager, so Operation Manager never sees IT.
        if (callerRole === 'operation_manager') q = q.neq('role', 'it')
        // The Company (role code `ceo`) account is visible only to the
        // Company itself and to IT, which manages it.
        if (!canSeeCompanyUsers(callerRole)) q = q.neq('role', 'ceo')
      } else if (roleFilter !== 'all') {
        q = q.eq('role', roleFilter)
      }
      if (searchQuery) {
        // Strip PostgREST filter syntax so the text can't add conditions.
        const safe = searchQuery.replace(/[,()*%\\:"]/g, ' ').trim()
        if (safe) q = q.or(`full_name.ilike.%${safe}%,phone.ilike.%${safe}%,bhuwanta_id.ilike.%${safe}%`)
      }
      return q
    }

    let query = buildQuery()

    const from = (page - 1) * limit
    const to = from + limit - 1

    // "role" isn't a plain alphabetical sort — role_code strings ('ceo',
    // 'lia', 'operation_manager'...) don't sort into the real org
    // hierarchy, and the sales tiers' rank is dynamic (S_role_definitions)
    // rather than fixed. So a role-column sort can't be pushed down to
    // Postgres .order()/.range() — instead fetch every matching row
    // (filters still applied above, just no DB order/range, and paged in
    // chunks of 1000 — PostgREST caps a single response at 1000 rows
    // regardless of .limit(), which silently dropped rows past that on
    // a 1095-user table the first time this was written unpaginated),
    // rank each one against the same fixed structure as the filter tabs
    // (getFilterableRolesAction: IT, Operation Manager, Company,
    // Governing Council, sales cascade, Customer last), sort in JS, then
    // slice the requested page out of that.
    let data: any[] | null, error: any, count: number | null;
    if (sortCol === 'role') {
      const rankOrder = await getSalesRoleOrder(supabaseAdmin)
      const displayOrder = ['it', 'operation_manager', 'ceo', 'governing_council', ...rankOrder.map((r) => r.role_code), 'customer']
      const rankOf = (role: string) => {
        const idx = displayOrder.indexOf(role)
        return idx === -1 ? displayOrder.length : idx
      }

      const PAGE = 1000
      const all: any[] = []
      let totalCount = 0
      error = null
      for (let p = 0; ; p++) {
        const { data: batch, error: batchError, count: batchCount } = await buildQuery().order('id', { ascending: true }).range(p * PAGE, p * PAGE + PAGE - 1)
        if (batchError) { error = batchError; break }
        all.push(...(batch || []))
        totalCount = batchCount || 0
        if (!batch || batch.length < PAGE) break
      }
      data = all
      count = totalCount

      if (!error && data) {
        data = [...data].sort((a, b) => {
          const cmp = rankOf(a.role) - rankOf(b.role)
          return sortDir === 'asc' ? cmp : -cmp
        }).slice(from, to + 1)
      }
    } else {
      const paged = await query
        .order(sortCol, { ascending: sortDir === 'asc' })
        .order('id', { ascending: true })
        .range(from, to)
      data = paged.data
      error = paged.error
      count = paged.count
    }

    if (error) {
      console.error('Error fetching users:', error)
      return { success: false, data: [], count: 0, error: 'Could not load users. Please try again.' }
    }

    let finalData: any[] = (data || []).filter((u: any) => canViewRole(callerRole, u.role));

    // Fetch emails from auth.users (up to 1000 for mapping) — email lives
    // only in Supabase Auth, s_realestate_users has no email column.
    const { data: authUsersData } = await listAllAuthUsers(supabaseAdmin);
    const emailMap = new Map();
    if (authUsersData?.users) {
      authUsersData.users.forEach((u: any) => emailMap.set(u.id, u.email));
    }

    finalData = finalData.map((u: any) => ({
      ...u,
      email: emailMap.get(u.id) || 'No Email'
    }));

    return { success: true, data: finalData, count: count || 0 }
  } catch (error) {
    console.error('Server action error:', error)
    return { success: false, data: [], count: 0, error: 'Could not load users. Please try again.' }
  }
}

/** Why `id` cannot be moved from `current` to `newRole`, or null if they
 * can. Changing a role must leave the reporting line valid: everyone
 * below a higher role, and no sale left half-way through. */
async function roleChangeError(
  supabaseAdmin: ReturnType<typeof createServiceClient>,
  id: string,
  current: { role: RealEstateRole; parent_id: string | null },
  newRole: RealEstateRole,
  rankOrder: SalesRoleOrderEntry[]
): Promise<string | null> {
  // A Director carries project and Governing Council links, and the other
  // roles sit outside the sales line, so none of them convert by editing.
  const convertible = (role: RealEstateRole) => role !== 'director' && isSalesRole(role)
  if (!convertible(current.role) || !convertible(newRole)) {
    return 'Only sales roles below Director can be switched by editing. Create a new account with the right role instead.'
  }

  const rankOf = new Map(rankOrder.map((r, i) => [r.role_code, i]))
  const newRank = rankOf.get(newRole)
  if (newRank === undefined) return 'That role no longer exists.'

  if (current.parent_id) {
    const { data: boss, error } = await supabaseAdmin.from('s_realestate_users').select('full_name, role').eq('id', current.parent_id).maybeSingle()
    if (error) throw error
    const bossRank = boss ? rankOf.get(boss.role as string) : undefined
    if (boss && bossRank !== undefined && bossRank >= newRank) {
      return `Their manager, ${boss.full_name || 'the person they report to'}, would not be above them in that role. Change "Reports To" first.`
    }
  }

  // Anyone reporting to them who would no longer be below them.
  const lowerRoles = rankOrder.slice(newRank + 1).map((r) => r.role_code)
  let team = supabaseAdmin.from('s_realestate_users').select('id', { count: 'exact', head: true }).eq('parent_id', id).neq('role', 'customer')
  if (lowerRoles.length > 0) team = team.not('role', 'in', `(${lowerRoles.join(',')})`)
  const { count, error: teamError } = await team
  if (teamError) throw teamError
  if ((count || 0) > 0) {
    return `${count} ${count === 1 ? 'person' : 'people'} reporting to them would not be below them in that role. Move ${count === 1 ? 'that person' : 'those people'} first.`
  }

  const pending = await getSubtreePendingSales(supabaseAdmin, id)
  if (pending.length > 0) {
    return `${pending.length} sale${pending.length === 1 ? ' is' : 's are'} still pending in their team. Finish or cancel ${pending.length === 1 ? 'it' : 'them'} before changing the role.`
  }
  return null
}

export async function updateExecutiveAction(
  _callerRole: RealEstateRole,
  _callerId: string,
  id: string,
  data: {
    fullName: string
    phone: string
    email: string
    role: RealEstateRole
    password?: string
  }
) {
  try {
    const verified = await verifyCanChangeUsers();
    if (!verified.ok) return { success: false, error: verified.error };
    const { id: callerId, role: callerRole } = verified;
    // Only IT and Company may edit users; the Edit button is hidden for
    // every other role, and a direct call must be refused too.
    if (callerRole !== 'it' && callerRole !== 'ceo') {
      return { success: false, error: 'Only IT Admin and Company can edit users.' };
    }

    const supabaseAdmin = createServiceClient()

    const nameError = validateFullName(data.fullName)
    if (nameError) return { success: false, error: nameError };
    data = { ...data, fullName: data.fullName.trim() }

    const rankOrder = await getSalesRoleOrder(supabaseAdmin)
    if (!canManageRoleDynamic(callerRole, data.role, rankOrder)) {
      return { success: false, error: `A ${callerRole.replace('_', ' ')} cannot manage a ${data.role.replace('_', ' ')} profile.` };
    }

    // canManageRoleDynamic lets IT edit an existing Company (ceo) profile,
    // but an edit must not turn someone else INTO Company — that would
    // bypass the singleton check in createExecutiveAction — nor turn the
    // Company account into another role and leave none behind.
    {
      const { data: existing } = await supabaseAdmin.from('s_realestate_users').select('role, parent_id').eq('id', id).maybeSingle();
      // Auth logins are shared with the CRM. An id without a profile here is
      // not this software's user, and its login must not be editable.
      if (!existing) return { success: false, error: 'User not found.' };
      // The person's CURRENT role must be manageable too, not just the
      // role they're being changed to (e.g. the Company can't edit IT).
      if (!canManageRoleDynamic(callerRole, existing.role as RealEstateRole, rankOrder)) {
        return { success: false, error: 'You cannot manage this profile.' };
      }
      if ((existing.role === 'ceo') !== (data.role === 'ceo')) {
        return { success: false, error: 'The Company role cannot be changed by editing. Create a Company account from Add User instead.' };
      }
      if (existing.role !== data.role) {
        const roleError = await roleChangeError(supabaseAdmin, id, existing as { role: RealEstateRole; parent_id: string | null }, data.role, rankOrder)
        if (roleError) return { success: false, error: roleError };
      }
    }

    if (isTreeScoped(callerRole)) {
      const downlineIds = await getVisibleTreeIds(supabaseAdmin, { id: callerId, role: callerRole });
      if (!downlineIds.includes(id)) {
        return { success: false, error: 'You can only manage people in your own downline.' };
      }
    }

    // Same normalize-then-validate as createExecutiveAction — an edit
    // must not be able to reintroduce a malformed login ID that create
    // would have rejected.
    const phone = normalizePhone(data.phone)
    const phoneError = validatePhone(phone)
    if (phoneError) return { success: false, error: phoneError };

    const updateData: any = {}
    if (data.password) {
      const passwordError = validatePassword(data.password);
      if (passwordError) return { success: false, error: passwordError };
      updateData.password = data.password
    }
    if (data.email) {
      updateData.email = data.email
      // Without this, an admin-initiated email change can leave the
      // account in an unconfirmed state, unable to log in with the new
      // address until they click a confirmation link that was never
      // sent through this flow.
      updateData.email_confirm = true
    }
    updateData.user_metadata = { full_name: data.fullName, raw_phone: phone }

    const { error: authError } = await supabaseAdmin.auth.admin.updateUserById(id, updateData)
    if (authError) {
      console.error('Error updating auth user:', authError)
      // Supabase Auth reports a duplicate email (users_email_partial_key,
      // 23505) only as a generic 500 "Error updating user". Auth is shared
      // with the website/CRM, so the clash is often an account that isn't
      // even visible on this page — say so instead of the opaque message.
      if (data.email && (authError.status === 500 || authError.status === 422 || /already|exists|registered/i.test(authError.message))) {
        return {
          success: false,
          error: `The email "${data.email}" is already used by another login (this software, the CRM, or the website). Use a different email address.`,
        }
      }
      return { success: false, error: `Auth Update Error: ${authError.message}` }
    }

    const { error: profileError } = await supabaseAdmin
      .from('s_realestate_users')
      .update({
        full_name: data.fullName,
        phone,
        role: data.role,
      })
      .eq('id', id)

    if (profileError) {
      console.error('Error updating profile:', profileError)
      return { success: false, error: `Profile Update Error: ${profileError.message}` }
    }

    // A new password also ends the sessions opened with the old one.
    if (data.password && id !== callerId) {
      const { error: revokeError } = await supabaseAdmin.rpc('s_revoke_user_sessions', { target: id })
      if (revokeError) console.error('Error revoking sessions after password change:', revokeError)
    }

    return { success: true, message: `Successfully updated ${data.role.replace('_', ' ')}` }
  } catch (error: any) {
    console.error('Server action error:', error)
    return { success: false, error: error.message || 'An unexpected error occurred' }
  }
}

export async function toggleExecutiveStatusAction(
  _callerRole: RealEstateRole,
  _callerId: string,
  id: string,
  _clientStatus: boolean
) {
  try {
    const verified = await verifyCanChangeUsers();
    if (!verified.ok) return { success: false, error: verified.error };
    const { id: callerId, role: callerRole } = verified;

    const supabaseAdmin = createServiceClient()

    // Toggle from the REAL current status, not what the caller's
    // (possibly stale) screen showed — a second tab or another admin may
    // have changed it since. The guards below all key off this value.
    const { data: statusRow } = await supabaseAdmin.from('s_realestate_users').select('is_active, role').eq('id', id).maybeSingle()
    if (!statusRow) return { success: false, error: 'User not found.' }
    // Protected roles (Company, IT, Operation Manager, Governing Council)
    // can only be switched on/off by the roles allowed to manage them.
    if (['ceo', 'it', 'operation_manager', 'governing_council'].includes(statusRow.role as string) &&
        !canManageRoleDynamic(callerRole, statusRow.role as RealEstateRole, await getSalesRoleOrder(supabaseAdmin))) {
      return { success: false, error: 'You cannot manage this profile.' };
    }
    // Customers are active from the start and only IT can change that.
    if (statusRow.role === 'customer' && callerRole !== 'it') {
      return { success: false, error: 'Only IT Admin can activate or deactivate a customer.' };
    }
    const currentStatus = statusRow.is_active !== false

    if (isTreeScoped(callerRole)) {
      const downlineIds = await getVisibleTreeIds(supabaseAdmin, { id: callerId, role: callerRole });
      if (!downlineIds.includes(id)) {
        return { success: false, error: 'You can only manage people in your own downline.' };
      }
    }

    if (callerId === id && currentStatus) {
      return { success: false, error: "You cannot deactivate your own account." }
    }

    const { data: targetUser } = await supabaseAdmin.from('s_realestate_users').select('role').eq('id', id).single();

    // IT is the platform's root admin — CEO/Governing Council are peers
    // for creation purposes but must not be able to lock IT out.
    if (callerRole !== 'it' && targetUser?.role === 'it') {
      return { success: false, error: 'Only IT can deactivate an IT Admin account.' };
    }

    // Operation Manager is the sole company-wide approver for
    // Registration Done / Mark Paid (§7d) — no hierarchy fallback picks
    // up the slack the way a sales tier's upline would. Deactivating the
    // LAST active one would leave nothing able to run those actions
    // company-wide until IT creates or reactivates another, so — same
    // "can't lock the company out" reasoning as IT's own protection
    // above — it's blocked outright. A live count, not a one-time flag:
    // the moment a second Operation Manager is active, either one can be
    // freely deactivated again.
    if (targetUser?.role === 'operation_manager' && currentStatus) {
      const { count } = await supabaseAdmin.from('s_realestate_users').select('id', { count: 'exact', head: true }).eq('role', 'operation_manager').eq('is_active', true)
      if ((count || 0) <= 1) {
        return { success: false, error: 'Cannot deactivate the last active Operation Manager — create or activate another one first.' };
      }
    }

    // Same reasoning for the Company (ceo role) account — it's the
    // singleton top-tier payee (§ commission engine has nowhere else to
    // route the top-tier cut). A second one can never be created while
    // one exists (canCreateRoleDynamic), so this guard only ever fires
    // against the sole account — by design it stays permanently
    // protected unless it's first deleted (freeing the singleton slot)
    // and a fresh one created.
    if (targetUser?.role === 'ceo' && currentStatus) {
      const { count } = await supabaseAdmin.from('s_realestate_users').select('id', { count: 'exact', head: true }).eq('role', 'ceo').eq('is_active', true)
      if ((count || 0) <= 1) {
        return { success: false, error: 'Cannot deactivate the last active Company account — create or activate another one first.' };
      }
    }

    // Nobody may be left reporting to a switched-off account: their team is
    // moved first, in one go with the switch (moveTeamAndSwitchOffAction).
    if (currentStatus) {
      const reports = await getDirectReports(supabaseAdmin, id, statusRow.role as string)
      if (reports.length > 0) {
        const people = `${reports.length} ${reports.length === 1 ? 'person reports' : 'people report'}`
        return {
          success: false,
          error: callerRole === 'it' || callerRole === 'ceo'
            ? `${people} to them. Choose who the team moves to first.`
            : `${people} to them. Ask IT or Company to move the team to someone else and switch them off.`,
        };
      }
    }

    const { error } = await supabaseAdmin
      .from('s_realestate_users')
      .update({ is_active: !currentStatus })
      .eq('id', id)

    if (error) {
      console.error('Error toggling status:', error)
      return { success: false, error: error.message }
    }

    return { success: true, message: `Successfully ${!currentStatus ? 'activated' : 'deactivated'} user` }
  } catch (error: any) {
    console.error('Server action error:', error)
    return { success: false, error: error.message || 'An unexpected error occurred' }
  }
}

export async function deleteExecutiveAction(
  _callerRole: RealEstateRole,
  _callerId: string,
  id: string
) {
  try {
    const verified = await verifyCanChangeUsers();
    if (!verified.ok) return { success: false, error: verified.error };
    const { id: callerId, role: callerRole } = verified;

    const supabaseAdmin = createServiceClient()

    // The page shows Delete to these two only; a direct call must be
    // refused the same way.
    if (callerRole !== 'it' && callerRole !== 'ceo') {
      return { success: false, error: 'Only IT Admin and Company can delete users.' };
    }

    const { data: targetUser } = await supabaseAdmin.from('s_realestate_users').select('role, is_active').eq('id', id).single();
    const rankOrder = await getSalesRoleOrder(supabaseAdmin)
    if (!targetUser || !canManageRoleDynamic(callerRole, targetUser.role as RealEstateRole, rankOrder)) {
      return { success: false, error: 'You are not authorized to delete this profile.' };
    }

    // IT is the platform's root admin — CEO/Governing Council are peers
    // for creation purposes but must not be able to delete IT.
    if (targetUser.role === 'it' && callerRole !== 'it') {
      return { success: false, error: 'Only IT can delete an IT Admin account.' };
    }

    // Off first, then deleted, one at a time or in bulk. This also keeps
    // the last active Operation Manager and Company account safe: neither
    // can be switched off (toggleExecutiveStatusAction).
    if (targetUser.is_active !== false) {
      return { success: false, error: 'This person is still active. Switch them off first, then delete.' };
    }

    if (callerId === id) {
      return { success: false, error: "You cannot delete your own account." }
    }

    // Work out what (if anything) actually blocks the delete BEFORE
    // trying it, so the message can name the real reason.
    //
    // Roughly thirty tables point a foreign key at s_realestate_users —
    // parent_id, submitted_by, payee_id, created_by, cancelled_by,
    // actor_id and so on. Only parent_id is a downline. This used to
    // attempt the delete and report *any* 23503 as "this person still
    // has people in their downline", which is wrong for every other FK:
    // a bottom-tier LIA who can't have a downline at all still got told
    // they had one, when what really blocked them was a completed sale
    // and a payout row.
    const [{ count: downlineCount }, { count: registrationCount }, { count: payoutCount }] = await Promise.all([
      supabaseAdmin.from('s_realestate_users').select('id', { count: 'exact', head: true }).eq('parent_id', id),
      supabaseAdmin.from('s_new_registrations').select('id', { count: 'exact', head: true }).eq('submitted_by', id),
      supabaseAdmin.from('s_sales_payouts').select('id', { count: 'exact', head: true }).eq('payee_id', id),
    ]);

    // A pending sale already names who it will pay (payout_plan, migration
    // 026). Deleting one of them would stop it from ever being completed.
    const { count: plannedCount, error: plannedError } = await supabaseAdmin
      .from('s_new_registrations')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending_registration')
      .contains('payout_plan', { people: [{ id }] })
    if (plannedError) throw plannedError
    if ((plannedCount || 0) > 0) {
      return {
        success: false,
        error: `This person is due commission on ${plannedCount} pending sale(s). Finish or cancel those first, or deactivate them instead.`,
      };
    }

    if ((downlineCount || 0) > 0) {
      return {
        success: false,
        error: `This person still has ${downlineCount} person(s) reporting to them. Reassign those first (Edit User → Reports To), then delete.`,
      };
    }

    // A sale or a payout is financial history, not a tree link. Deleting
    // the person would orphan a real registration or a real commission
    // row, so refuse and point at deactivation, which is what that
    // situation actually wants.
    if ((registrationCount || 0) > 0 || (payoutCount || 0) > 0) {
      const parts = [];
      if (registrationCount) parts.push(`${registrationCount} registration(s) they submitted`);
      if (payoutCount) parts.push(`${payoutCount} commission payout(s) paid to them`);
      return {
        success: false,
        error: `This person has financial history — ${parts.join(' and ')} — so their account cannot be deleted without destroying those records. Deactivate them instead: they keep their history, lose all access, and stop appearing as an assignable person.`,
      };
    }

    const { error: profileError } = await supabaseAdmin
      .from('s_realestate_users')
      .delete()
      .eq('id', id);

    if (profileError) {
      console.error('Error deleting profile:', profileError);
      if (profileError.code === '23503') {
        // Some other FK we didn't pre-check (e.g. they approved or
        // cancelled someone else's registration). Say so honestly rather
        // than guessing at a cause.
        return {
          success: false,
          error: 'This account is still referenced by other records (an approval, a cancellation, or a profile they created), so it cannot be deleted. Deactivate them instead.',
        };
      }
      return { success: false, error: profileError.message };
    }

    const { error: authError } = await supabaseAdmin.auth.admin.deleteUser(id);
    if (authError) {
      console.error('Error deleting auth user:', authError);
      return { success: false, error: authError.message };
    }

    return { success: true, message: 'User permanently deleted' }
  } catch (error: any) {
    console.error('Server action error:', error)
    return { success: false, error: error.message || 'An unexpected error occurred' }
  }
}

/** Roles this caller is allowed to pick when creating/editing a profile
 * — drives the role picker in the UI so it never shows an option the
 * server would reject anyway. Reads the real, current sales-tier order
 * (built-in + any admin-created roles) via getSalesRoleOrder, not the
 * static SALES_RANK_ORDER — a newly created role shows up here the
 * moment it exists, no code change needed. */
export async function getCreatableRolesAction(callerRole: RealEstateRole): Promise<RealEstateRole[]> {
  const _caller = await verifyCaller();
  if (!_caller) return [];
  const supabaseAdmin = createServiceClient()
  const rankOrder = await getSalesRoleOrder(supabaseAdmin)
  const salesRoleCodes = rankOrder.map((r) => r.role_code) as RealEstateRole[]

  if (isAdminPeer(callerRole)) {
    // IT and Operation Manager sit outside the commission chain, so
    // they're kept together at the front rather than interrupting the
    // CEO→LIA run — everyone from CEO down to LIA reads as one
    // unbroken, strictly descending-by-percentage ladder (salesRoleCodes
    // is already highest-rank-first from getSalesRoleOrder).
    const creatable = (['it', 'operation_manager', 'governing_council', ...salesRoleCodes] as RealEstateRole[]).filter((r) => canCreateRoleDynamic(callerRole, r, rankOrder));

    // The top tier (ceo, labelled "Company") is a singleton, IT-only
    // creation (createExecutiveAction enforces this server-side
    // regardless of what this list shows) — so it's only ever offered to
    // IT, and only while none exists yet. Governing Council never sees
    // it as an option.
    if (callerRole === 'it') {
      const { count: companyCount } = await supabaseAdmin.from('s_realestate_users').select('id', { count: 'exact', head: true }).eq('role', 'ceo')
      if (!companyCount) creatable.unshift('ceo')
    }

    return creatable;
  }
  return salesRoleCodes.filter((r) => canCreateRoleDynamic(callerRole, r, rankOrder));
}

/** Roles the caller can FILTER the list by — deliberately not the same
 * set as getCreatableRolesAction, which also drives the "Add User" role
 * dropdown.
 *
 * Everyone gets a Customer tab on top of the creatable roles: customer
 * rows already come back under "All" (the query applies no role
 * exclusion for peers, and canViewRole only ever hides CEO), so this
 * just makes them reachable directly instead of buried among staff.
 * Customer stays out of the creatable list on purpose — a customer
 * account is only ever created by createRegistrationAction alongside a
 * real registration, phone and Auth login, so offering it in the Add
 * User modal would produce an orphaned account with no sale attached. */
export async function getFilterableRolesAction(callerRole: RealEstateRole): Promise<RealEstateRole[]> {
  // callerRole is client-supplied: use the real session role instead.
  const caller = await verifyCaller()
  if (!caller) return []
  callerRole = caller.role
  const creatable = await getCreatableRolesAction(callerRole)
  if (isAdminPeer(callerRole)) {
    // Fixed display order for the filter tabs (independent of
    // getCreatableRolesAction's own order, which exists for the Add
    // User picker): IT, Operation Manager, Company (ceo — always
    // filterable once it exists, even after it drops out of the
    // creatable list as a singleton), Governing Council, then the sales
    // cascade, Customer last.
    const salesRoles = creatable.filter((r) => r !== 'it' && r !== 'operation_manager' && r !== 'governing_council' && r !== 'ceo')
    // Governing Council never sees the roles above or beside it.
    // The Company sees its own tree, which excludes IT/Operation Manager.
    if (callerRole === 'ceo') return ['ceo', 'governing_council', ...salesRoles, 'customer'] as RealEstateRole[]
    if (callerRole === 'governing_council') return ['governing_council', ...salesRoles, 'customer'] as RealEstateRole[]
    return ['it', 'operation_manager', ...(canSeeCompanyUsers(callerRole) ? ['ceo'] : []), 'governing_council', ...salesRoles, 'customer'] as RealEstateRole[]
  }
  // Sales tiers: the staff roles below them, then their team's customers,
  // who are counted under "All" and so need a tab of their own.
  return isSalesRole(callerRole) || creatable.length > 0 ? [...creatable, 'customer'] : creatable
}

/** IT-only. A Director's real "reports to" is resolved through
 * S_director_gc (migration 011), never parent_id — their parent_id is
 * creation lineage (whichever admin peer's account created them), not a
 * payout relationship. Every other sales tier's parent_id IS the real
 * upline, so this function is only ever called for non-Director roles;
 * the Edit User modal routes a Director to the GC-picker instead. */
async function requireIt() {
  const caller = await verifyCaller()
  if (!caller || caller.role !== 'it') {
    return { ok: false as const, error: 'Only IT can change who someone reports to.' }
  }
  return { ok: true as const, id: caller.id }
}

/** Every active, non-Director sales-tier person who could validly
 * become `userId`'s new upline: outranks them (by the LIVE rank order,
 * S_role_definitions — never a hardcoded tier list, so a custom
 * admin-created role in an unusual rank position is still handled
 * correctly), isn't `userId` themselves, and isn't already inside
 * `userId`'s own downline (which would create a cycle — reassigning
 * someone to report to their own descendant). */
export async function getReportsToCandidatesAction(userId: string) {
  try {
    const verified = await requireIt()
    if (!verified.ok) return { success: false, error: verified.error, data: [] as { id: string; full_name: string; role: string }[] }

    const supabaseAdmin = createServiceClient()

    const { data: target } = await supabaseAdmin.from('s_realestate_users').select('id, role').eq('id', userId).maybeSingle()
    if (!target || target.role === 'director' || !isSalesRole(target.role as RealEstateRole)) {
      return { success: false, error: 'Not a reassignable sales-tier role.', data: [] as { id: string; full_name: string; role: string }[] }
    }

    const rankOrder = await getSalesRoleOrder(supabaseAdmin)
    const rankIndex = new Map(rankOrder.map((r, i) => [r.role_code, i]))
    const targetRank = rankIndex.get(target.role)
    if (targetRank === undefined) return { success: false, error: 'Unknown role rank.', data: [] as { id: string; full_name: string; role: string }[] }

    const ownDownline = new Set(await getDownlineIds(supabaseAdmin, userId))

    const { data: candidates } = await fetchAllRows(() => supabaseAdmin
      .from('s_realestate_users')
      .select('id, full_name, role')
      .eq('is_active', true)
      .order('full_name', { ascending: true }))

    const data = (candidates || [])
      .filter((c: any) => {
        if (c.id === userId || ownDownline.has(c.id)) return false
        const cRank = rankIndex.get(c.role)
        return cRank !== undefined && cRank < targetRank
      })
      .map((c: any) => ({ id: c.id as string, full_name: c.full_name as string, role: c.role as string }))

    return { success: true, data }
  } catch (error: any) {
    console.error('Error loading reports-to candidates:', error)
    return { success: false, error: error.message || 'Failed to load candidates.', data: [] as { id: string; full_name: string; role: string }[] }
  }
}

/** IT-only. Reassigns a non-Director sales-tier person's parent_id —
 * their whole existing downline comes with them automatically, since
 * those descendants' own parent_id values are untouched and still point
 * at this person. Blocked outright (not just warned) if this person or
 * anyone in their downline has a sale sitting in pending_registration
 * right now — see getSubtreePendingSales. Never retroactive: only sales
 * submitted after this change use the new chain. */
export async function reassignReportsToAction(userId: string, newParentId: string) {
  try {
    const verified = await requireIt()
    if (!verified.ok) return { success: false, error: verified.error }

    const supabaseAdmin = createServiceClient()

    const [{ data: target }, { data: newParent }] = await Promise.all([
      supabaseAdmin.from('s_realestate_users').select('id, full_name, role').eq('id', userId).maybeSingle(),
      supabaseAdmin.from('s_realestate_users').select('id, full_name, role, is_active').eq('id', newParentId).maybeSingle(),
    ])

    if (!target) return { success: false, error: 'User not found.' }
    if (target.role === 'director' || !isSalesRole(target.role as RealEstateRole)) {
      return { success: false, error: 'This role’s "Reports To" is not reassignable here.' }
    }
    if (!newParent || !newParent.is_active) return { success: false, error: 'The selected upline was not found or is inactive.' }
    if (newParentId === userId) return { success: false, error: 'A person cannot report to themselves.' }

    const rankOrder = await getSalesRoleOrder(supabaseAdmin)
    const rankIndex = new Map(rankOrder.map((r, i) => [r.role_code, i]))
    const targetRank = rankIndex.get(target.role)
    const parentRank = rankIndex.get(newParent.role)
    if (targetRank === undefined || parentRank === undefined || parentRank >= targetRank) {
      return { success: false, error: `${newParent.full_name || 'That person'} does not outrank ${target.full_name || 'this person'} — pick someone higher in the sales cascade.` }
    }

    const ownDownline = new Set(await getDownlineIds(supabaseAdmin, userId))
    if (ownDownline.has(newParentId)) {
      return { success: false, error: `${newParent.full_name || 'That person'} is currently inside ${target.full_name || 'this person'}'s own team — reassigning to them would create a loop.` }
    }

    // Blocked, not just warned — see getSubtreePendingSales.
    const pendingSales = await getSubtreePendingSales(supabaseAdmin, userId)
    if (pendingSales.length > 0) {
      return {
        success: false,
        error: `Cannot reassign ${target.full_name || 'this person'} right now — ${pendingSales.length} sale${pendingSales.length === 1 ? ' is' : 's are'} still pending in their team. Resolve them first (customer payment + Registration Done), then reassign.`,
        pendingSales,
      }
    }

    const { error } = await supabaseAdmin.from('s_realestate_users').update({ parent_id: newParentId }).eq('id', userId)
    if (error) throw error

    return { success: true, message: `${target.full_name || 'This person'} now reports to ${newParent.full_name || 'the selected person'}.` }
  } catch (error: any) {
    console.error('Error reassigning reports-to:', error)
    return { success: false, error: error.message || 'Failed to reassign.' }
  }
}
