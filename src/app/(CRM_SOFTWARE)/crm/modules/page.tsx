import ModulesClient from './ModulesClient'
import { getOtpDownloadEnabled } from '@/lib/otp-config'
import { requireAccess, getCrmStaff } from '@/lib/auth/permissions'
import { getReportRecipients, getWaRecipients, getLeadStatuses, getAlertRecipients } from './actions'
import { getLeadSources } from './lead-sources-actions'
import { getLeadAgents } from './lead-agents-actions'
import { getMessageTemplates } from './templates-actions'
import { getGroqKeyInfo } from '@/lib/whatsapp/ai/key'
import { getSmartBotEnabled } from '@/lib/whatsapp/ai/switch'
import { getQuota } from '@/lib/whatsapp/ai/quota'
import { getRoles, listAdminUsers } from '../users/actions'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export const metadata = {
  title: 'Modules & Feature Controls | Bhuwanta CRM',
  description: 'Manage website modules, lead pipeline statuses, and OTP verification settings',
}

export default async function ModulesPage() {
  await requireAccess('modules')
  const initialOtpEnabled = await getOtpDownloadEnabled()
  const { data: initialRecipients } = await getReportRecipients()
  const { data: initialWaRecipients } = await getWaRecipients()
  const { data: initialLeadStatuses } = await getLeadStatuses()
  const { data: initialAlertRecipients } = await getAlertRecipients()
  const { data: initialLeadSources } = await getLeadSources()
  const { data: initialLeadAgents } = await getLeadAgents()
  const [smartBotEnabled, smartBotQuota, groqKey] = await Promise.all([getSmartBotEnabled(), getQuota(), getGroqKeyInfo()])
  const templates = await getMessageTemplates()
  const staff = await getCrmStaff()
  // Only the Super Admin sets permissions. These two need Users access and stop the page
  // for anyone without it, so they are read only for the person who can use them.
  const [roles, users] = staff?.isSuperAdmin
    ? await Promise.all([getRoles(), listAdminUsers()])
    : [{ data: [] }, { users: [] }]

  return (
    <ModulesClient 
      initialLeadSources={initialLeadSources}
      initialLeadAgents={initialLeadAgents}
      initialTemplates={templates.data}
      templatesConfigured={templates.configured}
      initialOtpEnabled={initialOtpEnabled} 
      smartBotEnabled={smartBotEnabled}
      groqKey={groqKey}
      smartBotQuota={smartBotQuota}
      initialRecipients={initialRecipients || []} 
      initialWaRecipients={initialWaRecipients || []}
      initialAlertRecipients={initialAlertRecipients || []}
      roles={roles.data || []}
      users={users.users || []}
      initialLeadStatuses={initialLeadStatuses || []}
      isSuperAdmin={!!staff?.isSuperAdmin}
      adminEmail={staff?.email || ''}
    />
  )
}
