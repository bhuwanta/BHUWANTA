import { createServiceClient } from '@/lib/supabase/server'
import { agentOfLogin } from '@/lib/meta-owner'
import { checkAccess, type CrmStaff } from './permissions'

/**
 * Why this person may not connect a Facebook account to the CRM, or null when they may: the Super Admin, or someone
 * limited to their own leads whose role has Edit on Meta. Asked before the Facebook login and again after it.
 */
export async function whyNotConnectMeta(staff: CrmStaff): Promise<string | null> {
  if (!(staff.isSuperAdmin || staff.ownLeadsOnly) || (await checkAccess('meta')) !== 'edit') return 'Only the Super Admin can connect Meta accounts.'
  if (staff.ownLeadsOnly && !(await agentOfLogin(createServiceClient(), staff.id))) {
    return 'Your login has no agent name yet, so you would not see the leads. Ask the Super Admin to connect it in Modules → Agent Names.'
  }
  return null
}
