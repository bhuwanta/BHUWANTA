import { requireAccess } from '@/lib/auth/permissions'
import { getLeadStatuses } from '../modules/actions'
import { getCallers, listCallGroups } from './actions'
import RecordingsClient from './RecordingsClient'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Recordings | Bhuwanta CRM', robots: { index: false, follow: false } }

export default async function RecordingsPage() {
  await requireAccess('recordings', 'edit')
  const [first, callers, statuses] = await Promise.all([listCallGroups({ tab: 'leads' }), getCallers(), getLeadStatuses()])
  return <RecordingsClient first={first} callers={callers} statuses={statuses.data || []} />
}
