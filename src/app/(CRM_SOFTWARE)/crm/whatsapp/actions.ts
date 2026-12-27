'use server'

import { createClient } from '@/lib/supabase/server'
import { requireCrmAction } from '@/lib/auth/permissions'

const FROM_WHATSAPP = 'source_page.ilike.%whatsapp%,whatsapp_at.not.is.null'

export async function getWhatsappLeadsWithActivity(page: number = 1, limit: number = 50) {
  try { await requireCrmAction('whatsapp') } catch { return { data: [], count: 0, error: 'You do not have permission to view this.' } }
  const supabase = await createClient()
  const from = (page - 1) * limit
  const to = from + limit - 1
  
  // Everyone from WhatsApp, and everyone else who has written to us there, with their activities
  const { data, error, count } = await supabase
    .from('leads')
    .select(`
      *,
      lead_activities (*)
    `, { count: 'exact' })
    .or(FROM_WHATSAPP)
    .order('updated_at', { ascending: false })
    .range(from, to)

  if (error) {
    console.error('Error fetching whatsapp leads:', error)
    return { data: [], count: 0, error: 'Failed to fetch WhatsApp leads' }
  }

  // Ensure activities are ordered by created_at ascending (chronological) for each lead
  const formattedData = data.map((lead: any) => {
    if (lead.lead_activities) {
      lead.lead_activities.sort((a: any, b: any) => 
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      )
    }
    return lead
  })

  return { data: formattedData, count: count || 0, error: null }
}

export async function getWhatsappAnalytics() {
  try { await requireCrmAction('whatsapp') } catch { return { totalLeads: 0, totalInteractions: 0, totalCallbacks: 0 } }
  const supabase = await createClient()
  
  // Get all whatsapp leads to compute accurate analytics without pagination limits
  const { data, count } = await supabase
    .from('leads')
    .select(`
      id,
      lead_activities ( activity_type )
    `, { count: 'exact' })
    .or(FROM_WHATSAPP)

  if (!data) return { totalLeads: 0, totalInteractions: 0, totalCallbacks: 0 }

  const totalInteractions = data.reduce((sum, lead) => sum + (lead.lead_activities?.length || 0), 0)
  const totalCallbacks = data.filter(lead => lead.lead_activities?.some((a: any) => a.activity_type === 'Requested Callback')).length

  return { totalLeads: count || 0, totalInteractions, totalCallbacks }
}
