'use server'

import { revalidatePath } from 'next/cache'
import { createServiceClient } from '@/lib/supabase/server'
import { requireCrmAction } from '@/lib/auth/permissions'
import { isUuid } from '@/lib/calls/phone'

// Giving leads to logins. Only the Super Admin does this. What a person then sees is decided by the
// database (supabase/migrations/20270109_assigned_leads.sql) and src/lib/auth/lead-access.ts.

const NO = 'Only the Super Admin can assign leads.'
const MAX_LEADS = 5000

export interface Assignee {
  id: string
  name: string
  role: string
  /** The role is not limited to its own leads, so this person sees every lead anyway */
  seesAll: boolean
  /** Why leads given to this person would not be worked on, or null */
  problem: string | null
}

/** Everyone leads can be given to: all CRM logins except Super Admins. */
export async function getAssignees(): Promise<Assignee[]> {
  try { await requireCrmAction('super_admin') } catch { return [] }
  const db = createServiceClient()
  const [{ data: people }, { data: roles }, { data: rolePerms }, { data: ownPerms }] = await Promise.all([
    db.from('profiles').select('id, name, email, role').neq('role', 'Super Admin'),
    db.from('roles').select('id, name, own_leads_only'),
    db.from('role_permissions').select('role_id, access_level').eq('module_name', 'leads'),
    db.from('user_permissions').select('user_id, access_level').eq('module_name', 'leads'),
  ])
  const list = await Promise.all((people || []).map(async (p: any): Promise<Assignee> => {
    const role = (roles || []).find((r: any) => r.name === p.role)
    const access = (ownPerms || []).find((x: any) => x.user_id === p.id)?.access_level
      ?? (rolePerms || []).find((x: any) => role && x.role_id === role.id)?.access_level ?? 'none'
    const { data } = await db.auth.admin.getUserById(p.id)
    return {
      id: p.id, name: String(p.name || '').trim() || p.email || 'Unknown user', role: p.role || '', seesAll: role?.own_leads_only === false,
      problem: data?.user?.app_metadata?.crm_disabled === true ? 'Login is disabled' : access === 'none' ? 'No access to Leads yet' : access === 'view' ? 'Can only view leads' : null,
    }
  }))
  return list.sort((a, b) => a.name.localeCompare(b.name))
}

/** Names of the people each lead is with, for the leads on screen. */
export async function getLeadAssignments(leadIds: string[]): Promise<Record<string, string[]>> {
  let staff
  try { staff = await requireCrmAction('leads', 'view') } catch { return {} }
  const ids = (Array.isArray(leadIds) ? leadIds : []).filter(isUuid).slice(0, 100)
  if (staff.ownLeadsOnly || !ids.length) return {}
  const db = createServiceClient()
  const { data } = await db.from('lead_assignments').select('lead_id, user_id').in('lead_id', ids)
  if (!data?.length) return {}
  const { data: people } = await db.from('profiles').select('id, name, email').in('id', [...new Set(data.map((a: any) => a.user_id))])
  const nameOf = new Map<string, string>((people || []).map((p: any) => [p.id, String(p.name || '').trim() || p.email || 'Unknown user']))
  const out: Record<string, string[]> = {}
  for (const a of data as any[]) (out[a.lead_id] ||= []).push(nameOf.get(a.user_id) || 'Unknown user')
  for (const names of Object.values(out)) names.sort((a, b) => a.localeCompare(b))
  return out
}

/**
 * Gives leads to people. `split` shares them out one by one, otherwise everyone gets all of them.
 * Leads move away from whoever had them unless `keep` is set. No people = take the leads back.
 */
export async function assignLeads(leadIds: string[], userIds: string[], options: { split: boolean; keep: boolean }): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  let staff
  try { staff = await requireCrmAction('super_admin') } catch { return { ok: false, error: NO } }
  if (!Array.isArray(leadIds) || !Array.isArray(userIds) || !leadIds.every(isUuid) || !userIds.every(isUuid)) return { ok: false, error: 'Something was not right with the selection. Refresh the page and try again.' }
  const leads = [...new Set(leadIds)]
  const people = [...new Set(userIds)]
  if (!leads.length) return { ok: false, error: 'Select at least one lead.' }
  if (leads.length > MAX_LEADS) return { ok: false, error: `Assign up to ${MAX_LEADS} leads at a time.` }
  const db = createServiceClient()
  if (people.length) {
    const { data } = await db.from('profiles').select('id').in('id', people)
    if (data?.length !== people.length) return { ok: false, error: 'One of these people no longer has a login. Refresh the page and choose again.' }
  }
  const { data: count, error } = await db.rpc('crm_assign_leads', {
    p_leads: leads, p_users: people, p_split: options?.split === true, p_move: options?.keep !== true, p_by: staff.id,
  })
  if (error) {
    console.error('Assigning leads failed:', error.message)
    return { ok: false, error: 'Could not assign the leads. Please try again.' }
  }
  revalidatePath('/crm/leads')
  return { ok: true, count: Number(count) || 0 }
}
