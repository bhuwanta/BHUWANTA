import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Facebook accounts that a login limited to its own leads (an agent, a director) connected itself. That person sees only
 * those Pages on the Meta page, and new leads from them go to that person. Accounts connected by the Super Admin work as
 * before. The Meta tables are read with the service client, which skips the database's own rules, so code must ask here.
 * `db` is a Supabase service client. Server only.
 */

/** The agent (Modules → Agent Names) this login belongs to. Leads are given to agents, so without one a login never sees a lead. */
export async function agentOfLogin(db: SupabaseClient, loginId: string): Promise<string | null> {
  const { data } = await db.from('lead_agents').select('id').eq('user_id', loginId).is('removed_at', null).order('created_at').limit(1)
  return data?.[0]?.id ?? null
}

/** The Meta clients (connected Pages) that came with this login's Facebook accounts. */
export async function metaClientsOfLogin(db: SupabaseClient, loginId: string): Promise<Set<string>> {
  const { data: accounts } = await db.from('meta_accounts').select('id').eq('connected_by', loginId)
  if (!accounts?.length) return new Set()
  const { data: pages } = await db.from('project_integrations').select('project_id').eq('is_connected', true).in('meta_account_id', accounts.map((a: { id: string }) => a.id))
  return new Set((pages || []).map((p: { project_id: string }) => p.project_id))
}

/** A new lead that came through a Page connected by an agent's own login starts with that agent. Otherwise nothing happens. */
export async function giveLeadToPageOwner(db: SupabaseClient, leadId: string, clientId?: string | null): Promise<void> {
  if (!clientId) return
  const { data: page } = await db.from('project_integrations').select('meta_account_id').eq('project_id', clientId).maybeSingle()
  if (!page?.meta_account_id) return
  const { data: account } = await db.from('meta_accounts').select('connected_by').eq('id', page.meta_account_id).maybeSingle()
  const agentId = account?.connected_by ? await agentOfLogin(db, account.connected_by) : null
  if (!agentId) return
  const { error } = await db.rpc('crm_assign_leads', { p_leads: [leadId], p_agents: [agentId], p_split: false, p_move: false, p_by: null })
  // The lead itself is saved: the Super Admin sees it and can still give it to the agent
  if (error) console.error(`[Meta] Lead ${leadId} was not given to the agent who connected the page:`, error.message)
}
