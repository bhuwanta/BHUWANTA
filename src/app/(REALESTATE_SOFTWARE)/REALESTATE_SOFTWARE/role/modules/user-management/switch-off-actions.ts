'use server'

// Switching off someone who has a team. Their people are moved to somebody
// else first, so nobody is ever left reporting to a switched-off account
// and commission always follows the real reporting line.

import { createServiceClient } from '@/lib/supabase/server'
import { verifyCaller } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/auth'
import { getSalesRoleOrder } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/access/permissions'
import { fetchAllRows } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/data/fetch-all'
import { getDirectReports, teamRegistrationsQuery } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/org/downline'
import { canTakeOver, type TeamPerson, type TeamToMove } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/modules/user-management/team-move'

type ServiceClient = ReturnType<typeof createServiceClient>

/** IT and Company only. Neither IT nor Company accounts have direct reports
 * of their own here, so Company can never use this to switch off IT. */
async function requireItOrCompany() {
  const caller = await verifyCaller()
  if (!caller || (caller.role !== 'it' && caller.role !== 'ceo')) return { ok: false as const, error: 'Only IT or Company can move a team to someone else.' }
  return { ok: true as const, id: caller.id }
}

async function loadTeam(supabaseAdmin: ServiceClient, id: string) {
  const { data: person, error: personError } = await supabaseAdmin.from('s_realestate_users').select('id, full_name, role, parent_id, is_active').eq('id', id).maybeSingle()
  if (personError) throw personError
  if (!person) return null

  const reports = await getDirectReports(supabaseAdmin, id, person.role as string)
  if (reports.length === 0) return { person, team: { members: [], candidates: [], managerId: null } as TeamToMove }

  const [rankOrder, { data: staff, error: staffError }] = await Promise.all([
    getSalesRoleOrder(supabaseAdmin),
    fetchAllRows(() => supabaseAdmin.from('s_realestate_users').select('id, full_name, bhuwanta_id, role, parent_id, is_active').neq('role', 'customer')),
  ])
  if (staffError) throw staffError

  const rankOf = new Map(rankOrder.map((r, i) => [r.role_code, i]))
  const childrenOf = new Map<string, string[]>()
  for (const s of staff as any[]) if (s.parent_id) childrenOf.set(s.parent_id, [...(childrenOf.get(s.parent_id) || []), s.id])
  const teamSize = (root: string) => {
    const seen = new Set([root])
    const queue = [root]
    while (queue.length > 0) for (const child of childrenOf.get(queue.pop()!) || []) if (!seen.has(child)) { seen.add(child); queue.push(child) }
    return seen.size - 1
  }

  const shape = (s: any): TeamPerson => ({ id: s.id, full_name: s.full_name || 'Unnamed', bhuwanta_id: s.bhuwanta_id || null, role: s.role, rank: rankOf.get(s.role) ?? null })
  const members = reports
    .map((r) => ({ ...shape(r), is_active: r.is_active !== false, teamSize: teamSize(r.id) }))
    .sort((a, b) => (a.rank ?? -1) - (b.rank ?? -1) || a.full_name.localeCompare(b.full_name))
  const candidates = (staff as any[])
    .filter((s) => s.is_active !== false && s.id !== id)
    .map(shape)
    .filter((c) => members.some((m) => canTakeOver(c, m)))
    .sort((a, b) => (a.rank ?? -1) - (b.rank ?? -1) || a.full_name.localeCompare(b.full_name))

  return { person, team: { members, candidates, managerId: person.parent_id as string | null } as TeamToMove }
}

/** Who has to be moved before this person can be switched off. */
export async function getTeamToMoveAction(id: string): Promise<{ success: true; data: TeamToMove } | { success: false; error: string }> {
  try {
    const verified = await requireItOrCompany()
    if (!verified.ok) return { success: false, error: verified.error }
    const loaded = await loadTeam(createServiceClient(), id)
    if (!loaded) return { success: false, error: 'User not found.' }
    return { success: true, data: loaded.team }
  } catch (error: any) {
    console.error('Error loading the team to move:', error)
    return { success: false, error: error.message || 'Failed to load their team.' }
  }
}

/** Moves every person reporting to `id` to whoever `moves` names for them
 * (person id -> new manager id), then switches `id` off. Each moved person
 * keeps their own team. The account is only switched off once nobody
 * reports to it, so if a step fails it simply stays on and this can be run
 * again for whoever is left. Sales already submitted keep the payouts saved
 * with them (payout_plan, migration 026). */
export async function moveTeamAndSwitchOffAction(id: string, moves: Record<string, string>): Promise<{ success: true; message: string } | { success: false; error: string }> {
  try {
    const verified = await requireItOrCompany()
    if (!verified.ok) return { success: false, error: verified.error }
    if (id === verified.id) return { success: false, error: 'You cannot deactivate your own account.' }

    const supabaseAdmin = createServiceClient()
    const loaded = await loadTeam(supabaseAdmin, id)
    if (!loaded) return { success: false, error: 'User not found.' }
    const { person, team } = loaded
    const name = person.full_name || 'This person'
    if (person.is_active === false) return { success: false, error: `${name} is already switched off.` }
    // An account with no team goes through the normal switch, which holds
    // the "last active" checks for Company and the Operation Manager.
    if (team.members.length === 0) return { success: false, error: `Nobody reports to ${name} any more. Close this and switch them off normally.` }

    const candidateById = new Map(team.candidates.map((c) => [c.id, c]))
    const groups = new Map<string, string[]>()
    for (const member of team.members) {
      const target = candidateById.get(moves?.[member.id])
      if (!moves?.[member.id]) return { success: false, error: `Choose who ${member.full_name} will report to.` }
      if (!target || !canTakeOver(target, member)) return { success: false, error: `The person chosen for ${member.full_name} is switched off or not above them. Choose someone else.` }
      groups.set(target.id, [...(groups.get(target.id) || []), member.id])
    }

    // A sale from before migration 026 has no saved payouts and is still
    // worked out from the live reporting line, so a move would change it.
    const { data: unsaved, error: unsavedError } = await teamRegistrationsQuery(supabaseAdmin, id, 'id', { assigned: person.role === 'governing_council' })
      .eq('status', 'pending_registration')
      .is('payout_plan', null)
    if (unsavedError) throw unsavedError
    if (unsaved && unsaved.length > 0) {
      return { success: false, error: `${unsaved.length} older pending sale(s) in this team would pay different people after the move. Finish or cancel those first.` }
    }

    for (const [managerId, ids] of groups) {
      // The ids travel in the request URL, so a big team goes in slices.
      for (let i = 0; i < ids.length; i += 100) {
        const slice = ids.slice(i, i + 100)
        const { error } = await supabaseAdmin.from('s_realestate_users').update({ parent_id: managerId }).in('id', slice).eq('parent_id', id)
        if (error) throw error
        if (person.role === 'governing_council') {
          const { error: linkError } = await supabaseAdmin
            .from('s_director_gc')
            .update({ gc_id: managerId, updated_by: verified.id, updated_at: new Date().toISOString() })
            .in('director_id', slice)
            .eq('gc_id', id)
          if (linkError) throw linkError
        }
      }
    }

    // Somebody may have been added to the team while this was open.
    const left = await getDirectReports(supabaseAdmin, id, person.role as string)
    if (left.length > 0) return { success: false, error: `${left.length} more ${left.length === 1 ? 'person now reports' : 'people now report'} to ${name}, so they are still on. Move ${left.length === 1 ? 'that person' : 'them'} too.` }

    const { error: offError } = await supabaseAdmin.from('s_realestate_users').update({ is_active: false }).eq('id', id)
    if (offError) throw offError

    return { success: true, message: `${team.members.length} ${team.members.length === 1 ? 'person' : 'people'} moved, and ${name} is switched off.` }
  } catch (error: any) {
    console.error('Error moving a team and switching off:', error)
    return { success: false, error: 'Something failed part way, so they are still switched on. Reopen this to see who is left, and try again.' }
  }
}
