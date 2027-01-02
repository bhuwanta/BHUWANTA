'use server'

import { revalidatePath } from 'next/cache'
import { getCrmStaff, requireCrmAction } from '@/lib/auth/permissions'
import { getGroqKeyInfo, saveGroqKey, type GroqKeyInfo } from '@/lib/whatsapp/ai/key'
import { checkQuota, forgetQuota, getQuota, type ModelQuota } from '@/lib/whatsapp/ai/quota'
import { setSmartBotEnabled } from '@/lib/whatsapp/ai/switch'

/** Modules → Smart Bot. Only staff who can edit Modules. */
export async function toggleSmartBot(enabled: boolean): Promise<{ success: boolean; error?: string }> {
  const staff = await requireCrmAction('modules', 'edit')
  if (typeof enabled !== 'boolean') return { success: false, error: 'Please try again.' }
  try {
    await setSmartBotEnabled(enabled, staff.email || 'CRM Admin')
    revalidatePath('/crm/modules')
    return { success: true }
  } catch (error) {
    console.error('Error updating the Smart Bot switch:', error)
    return { success: false, error: 'The change was not saved. Please try again.' }
  }
}

/** "Check now": fresh numbers from Groq. Uses one request per AI model. */
export async function refreshSmartBotQuota(): Promise<{ success: boolean; quota: ModelQuota[]; error?: string }> {
  await requireCrmAction('modules', 'edit')
  const result = await checkQuota()
  const errors = { wait: 'Just checked. Please try again in a minute.', failed: 'Groq did not answer. Please try again later.' }
  return { success: result === 'ok', quota: await getQuota(), error: result === 'ok' ? undefined : errors[result] }
}

/** Saves the Groq key after Groq accepts it, then reads that account's numbers. Super Admin only. */
export async function changeGroqKey(key: string): Promise<{ info: GroqKeyInfo; quota: ModelQuota[] } | { error: string }> {
  const staff = await getCrmStaff()
  if (!staff?.isSuperAdmin) return { error: 'Only the Super Admin can change the Groq key.' }
  try {
    const problem = await saveGroqKey(String(key ?? ''))
    if (problem) return { error: problem }
    await forgetQuota()
    await checkQuota()
    revalidatePath('/crm/modules')
    return { info: await getGroqKeyInfo(), quota: await getQuota() }
  } catch {
    console.error('Could not save the Groq key')
    return { error: 'The key was not saved. Please try again.' }
  }
}
