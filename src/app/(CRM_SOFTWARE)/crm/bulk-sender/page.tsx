import { checkAccess, requireAccess, getCrmStaff } from '@/lib/auth/permissions'
import { getBulkLeads, getBulkSenderOptions } from './actions'
import BulkSenderClient from './BulkSenderClient'

export const dynamic = 'force-dynamic'
export const maxDuration = 60
export const metadata = { title: 'Bulk Sender | Bhuwanta CRM', robots: { index: false, follow: false } }

export default async function BulkSenderPage() {
  await requireAccess('bulk_sender')
  const [options, first, level, staff] = await Promise.all([getBulkSenderOptions(), getBulkLeads({}, 1, 10), checkAccess('bulk_sender'), getCrmStaff()])
  const canSend = level === 'edit'
  return <BulkSenderClient options={options} initialLeads={first.data} initialCount={first.count} canSend={canSend} canDelete={canSend && !!staff?.isSuperAdmin} />
}
