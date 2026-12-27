'use server'

import { revalidatePath } from 'next/cache'
import { requireCrmAction } from '@/lib/auth/permissions'
import { AGENT_LEAD_LIMITS } from '@/lib/agent-lead'
import { createServiceClient } from '@/lib/supabase/server'

export interface LeadAgent { id: string; name: string }

export async function getLeadAgents(): Promise<{ success: boolean; data: LeadAgent[]; error?: string }> {
  try {
    await requireCrmAction()
    const { data, error } = await createServiceClient().from('lead_agents').select('id, name').order('name')
    if (error) throw error
    return { success: true, data: (data || []) as LeadAgent[] }
  } catch (e: any) {
    return { success: false, data: [], error: e?.message || 'Failed to load agent names' }
  }
}

export async function createLeadAgent(name: string): Promise<{ success: boolean; error?: string }> {
  try {
    await requireCrmAction('modules', 'edit')
    const clean = String(name || '').trim().replace(/\s+/g, ' ')
    if (!clean || clean.length > AGENT_LEAD_LIMITS.agent) return { success: false, error: `Enter the agent's name (max ${AGENT_LEAD_LIMITS.agent} characters).` }
    const { error } = await createServiceClient().from('lead_agents').insert({ name: clean })
    if (error?.code === '23505') return { success: false, error: 'That name is already in the list.' }
    if (error) throw error
    revalidatePath('/crm/modules')
    return { success: true }
  } catch (e: any) {
    return { success: false, error: e?.message || 'Failed to add the name' }
  }
}

/** Takes the name out of the dropdown. Leads already sent keep it. */
export async function deleteLeadAgent(id: string): Promise<{ success: boolean; error?: string }> {
  try {
    await requireCrmAction('modules', 'edit')
    const { error } = await createServiceClient().from('lead_agents').delete().eq('id', id)
    if (error) throw error
    revalidatePath('/crm/modules')
    return { success: true }
  } catch (e: any) {
    return { success: false, error: e?.message || 'Failed to remove the name' }
  }
}
