'use server'

import { revalidatePath } from 'next/cache'
import { createServiceClient } from '@/lib/supabase/server'
import { requireCrmAction } from '@/lib/auth/permissions'
import { isUuid } from '@/lib/calls/phone'

// Giving leads to agents (Modules → Agent Names). Only the Super Admin does this. An agent's login sees the agent's
// leads; that is decided by the database (supabase/migrations/20270111_assign_to_agents.sql) and src/lib/auth/lead-access.ts.

const NO = 'Only the Super Admin can assign leads.'
const MAX_LEADS = 5000

/** A CRM login an agent name can be connected to */
export interface CrmLogin {
  id: string
  name: string
  role: string
  /** The role is not limited to its own leads, so this person sees every lead anyway */
  seesAll: boolean
  /** Why leads given to this person would not be worked on, or null */
  problem: string | null
}

/** An agent leads can be given to */
export interface Assignee {
  id: string
  name: string
  /** The login connected in Modules, or null: then nobody sees these leads as their own yet */
  login: CrmLogin | null
  /** Taken off the list, but still has leads: only for the filter */
  removed: boolean
}

/** The agents in Modules → Agent Names, and removed ones who still have leads. */
export async function getAssignees(): Promise<Assignee[]> {
  try { await requireCrmAction('super_admin') } catch { return [] }
  const db = createServiceClient()
  const [{ data: agents }, logins] = await Promise.all([db.from('lead_agents').select('id, name, user_id, removed_at').order('name'), getCrmLogins()])
  const list = await Promise.all((agents || []).map(async (a: any): Promise<Assignee[]> => {
    if (a.removed_at) {
      const { data } = await db.from('lead_assignments').select('lead_id').eq('agent_id', a.id).limit(1)
      if (!data?.length) return []
    }
    return [{ id: a.id, name: a.name, login: logins.find((l) => l.id === a.user_id) ?? null, removed: !!a.removed_at }]
  }))
  return list.flat()
}

/** Every CRM login except Super Admins, who see all leads anyway. */
export async function getCrmLogins(): Promise<CrmLogin[]> {
  try { await requireCrmAction('super_admin') } catch { return [] }
  const db = createServiceClient()
  const [{ data: people }, { data: roles }, { data: rolePerms }, { data: ownPerms }] = await Promise.all([
    db.from('profiles').select('id, name, email, role').neq('role', 'Super Admin'),
    db.from('roles').select('id, name, own_leads_only'),
    db.from('role_permissions').select('role_id, access_level').eq('module_name', 'leads'),
    db.from('user_permissions').select('user_id, access_level').eq('module_name', 'leads'),
  ])
  const list = await Promise.all((people || []).map(async (p: any): Promise<CrmLogin> => {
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

/** The agents each lead is with, for the leads on screen. */
export async function getLeadAssignments(leadIds: string[]): Promise<Record<string, { id: string; name: string }[]>> {
  let staff
  try { staff = await requireCrmAction('leads', 'view') } catch { return {} }
  const ids = (Array.isArray(leadIds) ? leadIds : []).filter(isUuid).slice(0, 100)
  if (staff.ownLeadsOnly || !ids.length) return {}
  const db = createServiceClient()
  const { data } = await db.from('lead_assignments').select('lead_id, agent_id').in('lead_id', ids)
  if (!data?.length) return {}
  const { data: agents } = await db.from('lead_agents').select('id, name').in('id', [...new Set(data.map((a: any) => a.agent_id))])
  const out: Record<string, { id: string; name: string }[]> = {}
  for (const a of data as any[]) {
    const agent = (agents || []).find((x: any) => x.id === a.agent_id)
    if (agent) (out[a.lead_id] ||= []).push({ id: agent.id, name: agent.name })
  }
  for (const list of Object.values(out)) list.sort((a, b) => a.name.localeCompare(b.name))
  return out
}

/**
 * Gives leads to agents. `split` shares them out one by one, otherwise everyone gets all of them.
 * Leads move away from whoever had them unless `keep` is set. No agents = take the leads back.
 */
export async function assignLeads(leadIds: string[], agentIds: string[], options: { split: boolean; keep: boolean }): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  let staff
  try { staff = await requireCrmAction('super_admin') } catch { return { ok: false, error: NO } }
  if (!Array.isArray(leadIds) || !Array.isArray(agentIds) || !leadIds.every(isUuid) || !agentIds.every(isUuid)) return { ok: false, error: 'Something was not right with the selection. Refresh the page and try again.' }
  const leads = [...new Set(leadIds)]
  const agents = [...new Set(agentIds)]
  if (!leads.length) return { ok: false, error: 'Select at least one lead.' }
  if (leads.length > MAX_LEADS) return { ok: false, error: `Assign up to ${MAX_LEADS} leads at a time.` }
  const db = createServiceClient()
  if (agents.length) {
    const { data } = await db.from('lead_agents').select('id').in('id', agents).is('removed_at', null)
    if (data?.length !== agents.length) return { ok: false, error: 'That agent is not in the list any more. Refresh the page and choose again.' }
  }
  const { data: count, error } = await db.rpc('crm_assign_leads', {
    p_leads: leads, p_agents: agents, p_split: options?.split === true, p_move: options?.keep !== true, p_by: staff.id,
  })
  if (error) {
    console.error('Assigning leads failed:', error.message)
    return { ok: false, error: 'Could not assign the leads. Please try again.' }
  }
  revalidatePath('/crm/leads')
  return { ok: true, count: Number(count) || 0 }
}
