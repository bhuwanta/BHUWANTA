import { getLeads } from './actions'
import { getLeadStatuses } from '../modules/actions'
import { getLeadSources } from '../modules/lead-sources-actions'
import { getLeadAgents } from '../modules/lead-agents-actions'
import { AGENT_LEAD_SOURCE } from '@/lib/agent-lead'
import { createServiceClient } from '@/lib/supabase/server'
import LeadsClient from './LeadsClient'
import { requireAccess, getCrmStaff, getEffectivePermissions } from '@/lib/auth/permissions'

export default async function LeadsPage() {
  await requireAccess('leads')
  const { data: initialLeads, count: totalCount } = await getLeads(1, 50)
  const { data: leadStatuses } = await getLeadStatuses()
  const { data: leadSources } = await getLeadSources()
  // Names for the Agent filter: the current list, plus agents removed from it who still have leads
  const [{ data: leadAgents }, { data: agentLeads }] = await Promise.all([
    getLeadAgents(),
    createServiceClient().from('leads').select('referred_by').eq('source_page', AGENT_LEAD_SOURCE)
      .not('referred_by', 'is', null).order('created_at', { ascending: false }).limit(1000),
  ])
  const agentNames = [...new Set([...leadAgents.map((a) => a.name), ...(agentLeads || []).map((l: { referred_by: string }) => l.referred_by)])]
    .sort((a, b) => a.localeCompare(b))
  
  // Role from `profiles`, not user_metadata — users can edit their own
  // user_metadata, so it must never decide what the page lets them do.
  const staff = await getCrmStaff()
  const userRole = staff?.role || 'Admin'
  const access = await getEffectivePermissions()

  return (
    <div className="w-full">
      <LeadsClient 
        initialLeads={initialLeads} 
        totalCount={totalCount} 
        userRole={userRole} 
        initialStatuses={leadStatuses || []}
        initialSources={leadSources || []}
        agentNames={agentNames}
        canEdit={access.leads === 'edit'}
        canViewWhatsapp={access.whatsapp === 'view' || access.whatsapp === 'edit'}
        canListen={access.recordings === 'view' || access.recordings === 'edit'}
        canManageRecordings={access.recordings === 'edit'}
        userId={staff?.id || ''}
      />
    </div>
  )
}
