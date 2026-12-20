import { getLeads } from './actions'
import { getLeadStatuses } from '../modules/actions'
import { getLeadSources } from '../modules/lead-sources-actions'
import LeadsClient from './LeadsClient'
import { requireAccess, getCrmStaff, checkAccess } from '@/lib/auth/permissions'

export default async function LeadsPage() {
  await requireAccess('leads')
  const { data: initialLeads, count: totalCount } = await getLeads(1, 50)
  const { data: leadStatuses } = await getLeadStatuses()
  const { data: leadSources } = await getLeadSources()
  
  // Role from `profiles`, not user_metadata — users can edit their own
  // user_metadata, so it must never decide what the page lets them do.
  const staff = await getCrmStaff()
  const userRole = staff?.role || 'Admin'

  return (
    <div className="w-full">
      <LeadsClient 
        initialLeads={initialLeads} 
        totalCount={totalCount} 
        userRole={userRole} 
        initialStatuses={leadStatuses || []}
        initialSources={leadSources || []}
        canEditFollowUps={(await checkAccess('leads')) === 'edit'}
      />
    </div>
  )
}
