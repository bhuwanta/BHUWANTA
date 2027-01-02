import { getLeads } from './actions'
import { getLeadStatuses } from '../modules/actions'
import { getLeadSources } from '../modules/lead-sources-actions'
import { getAssignees } from './assign-actions'
import LeadsClient from './LeadsClient'
import { redirect } from 'next/navigation'
import { requireAccess, getCrmStaff, getEffectivePermissions } from '@/lib/auth/permissions'

/** All leads, or only the leads of one source (a key from Modules → Lead Sources). */
export default async function LeadsView({ sourceKey }: { sourceKey?: string }) {
  await requireAccess('leads')
  const { data: leadStatuses } = await getLeadStatuses()
  const { data: leadSources } = await getLeadSources()
  const source = sourceKey ? leadSources.find((s) => s.key === sourceKey) : undefined
  // A source that was deleted, or an old link
  if (sourceKey && !source) redirect('/crm/leads')
  const { data: initialLeads, count: totalCount } = await getLeads(1, 50, source ? { sources: [source.key] } : undefined)

  // Role from `profiles`, not user_metadata — users can edit their own
  // user_metadata, so it must never decide what the page lets them do.
  const staff = await getCrmStaff()
  const userRole = staff?.role || 'Admin'
  const access = await getEffectivePermissions()
  const ownLeadsOnly = staff?.ownLeadsOnly ?? true
  // Agents from Modules → Agent Names: the "Assigned to" filter and the Assign button
  const assignees = staff?.isSuperAdmin ? await getAssignees() : []

  return (
    <div className="w-full">
      <LeadsClient 
        key={source?.key || 'all'}
        source={source}
        initialLeads={initialLeads} 
        totalCount={totalCount} 
        userRole={userRole} 
        initialStatuses={leadStatuses || []}
        initialSources={leadSources || []}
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
