'use server'

import { revalidatePath } from 'next/cache'
import { requireCrmAction } from '@/lib/auth/permissions'
import { AGENT_LEAD_LIMITS } from '@/lib/agent-lead'
import { createServiceClient } from '@/lib/supabase/server'

export interface LeadAgent { id: string; name: string }

export async function getLeadAgents(): Promise<{ success: boolean; data: LeadAgent[]; error?: string }> {
  try {
    await requireCrmAction()
    const { data, error } = await createServiceClient().from('lead_agents').select('id, name').is('removed_at', null).order('name')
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
    const db = createServiceClient()
    const { error } = await db.from('lead_agents').insert({ name: clean })
    if (error?.code === '23505') {
      // Removed earlier: bring them back, spelled as before so their old leads still match
      const { data: back, error: backError } = await db.from('lead_agents').update({ removed_at: null })
        .ilike('name', clean.replace(/[\\%_]/g, '\\$&')).not('removed_at', 'is', null).select('id')
      if (backError) throw backError
      if (!back?.length) return { success: false, error: 'That name is already in the list.' }
      revalidatePath('/crm/modules')
      return { success: true }
    }
    if (error) throw error
    revalidatePath('/crm/modules')
    return { success: true }
  } catch (e: any) {
    return { success: false, error: e?.message || 'Failed to add the name' }
  }
}

/** Takes the name off the list. Their leads keep it, and the Agent filter can still find them. */
export async function deleteLeadAgent(id: string): Promise<{ success: boolean; error?: string }> {
  try {
    await requireCrmAction('modules', 'edit')
    const { error } = await createServiceClient().from('lead_agents').update({ removed_at: new Date().toISOString() }).eq('id', id)
    if (error) throw error
    revalidatePath('/crm/modules')
    return { success: true }
  } catch (e: any) {
    return { success: false, error: e?.message || 'Failed to remove the name' }
  }
}
