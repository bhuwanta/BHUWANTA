import { getLeads } from './actions'
import { getLeadStatuses } from '../modules/actions'
import { getLeadSources } from '../modules/lead-sources-actions'
import { getLeadAgents } from '../modules/lead-agents-actions'
import { getAssignees } from './assign-actions'
import { createServiceClient } from '@/lib/supabase/server'
import LeadsClient from './LeadsClient'
import { requireAccess, getCrmStaff, getEffectivePermissions } from '@/lib/auth/permissions'

export default async function LeadsPage() {
  await requireAccess('leads')
  const { data: initialLeads, count: totalCount } = await getLeads(1, 50)
  const { data: leadStatuses } = await getLeadStatuses()
  const { data: leadSources } = await getLeadSources()
  // Agents to give leads to: the current list. The Agent filter also offers removed agents who still have leads.
  const db = createServiceClient()
  const [{ data: leadAgents }, { data: removedAgents }] = await Promise.all([
    getLeadAgents(),
    db.from('lead_agents').select('name').not('removed_at', 'is', null),
  ])
  const agents = leadAgents.map((a) => a.name)
  const removedWithLeads = (await Promise.all((removedAgents || []).map(async ({ name }: { name: string }) => {
    const { data } = await db.from('leads').select('id').eq('referred_by', name).limit(1)
    return data?.length ? [name] : []
  }))).flat()
  const agentNames = [...agents, ...removedWithLeads].sort((a, b) => a.localeCompare(b))

  // Role from `profiles`, not user_metadata — users can edit their own
  // user_metadata, so it must never decide what the page lets them do.
  const staff = await getCrmStaff()
  const userRole = staff?.role || 'Admin'
  const access = await getEffectivePermissions()
  // Someone limited to their own leads does not choose agents or people
  const ownLeadsOnly = staff?.ownLeadsOnly ?? true
  const assignees = staff?.isSuperAdmin ? await getAssignees() : []

  return (
    <div className="w-full">
      <LeadsClient 
        initialLeads={initialLeads} 
        totalCount={totalCount} 
        userRole={userRole} 
        initialStatuses={leadStatuses || []}
        initialSources={leadSources || []}
        agents={ownLeadsOnly ? [] : agents}
        agentNames={ownLeadsOnly ? [] : agentNames}
        canEdit={access.leads === 'edit'}
        canViewWhatsapp={access.whatsapp === 'view' || access.whatsapp === 'edit'}
        canListen={access.recordings === 'view' || access.recordings === 'edit'}
        canManageRecordings={access.recordings === 'edit'}
        userId={staff?.id || ''}
        ownLeadsOnly={ownLeadsOnly}
        assignees={assignees}
      />
    </div>
  )
}
