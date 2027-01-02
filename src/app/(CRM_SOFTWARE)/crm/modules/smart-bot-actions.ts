'use server'

import { revalidatePath } from 'next/cache'
import { getCrmStaff, requireCrmAction } from '@/lib/auth/permissions'
import { getBotKeyInfo, removeBotKey, saveBotKey, type KeyInfos } from '@/lib/whatsapp/ai/key'
import { PROVIDERS, type Provider } from '@/lib/whatsapp/ai/providers'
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

/** "Check now": fresh numbers. Uses one request per Groq model; Gemini is counted by the bot itself. */
export async function refreshSmartBotQuota(): Promise<{ success: boolean; quota: ModelQuota[]; error?: string }> {
  await requireCrmAction('modules', 'edit')
  const result = await checkQuota()
  const errors = { wait: 'Just checked. Please try again in a minute.', failed: 'Groq did not answer. Please try again later.' }
  return { success: result === 'ok', quota: await getQuota(), error: result === 'ok' ? undefined : errors[result] }
}

type KeyResult = { keys: KeyInfos; quota: ModelQuota[] } | { error: string }

/** Saves a key after its service accepts it, or removes the saved one when no key is given. Super Admin only. */
async function changeKey(provider: Provider, key: string | null): Promise<KeyResult> {
  const staff = await getCrmStaff()
  if (!staff?.isSuperAdmin) return { error: 'Only the Super Admin can change the AI keys.' }
  if (!Object.hasOwn(PROVIDERS, provider)) return { error: 'Please try again.' }
  try {
    if (key === null) await removeBotKey(provider)
    else {
      const problem = await saveBotKey(provider, key)
      if (problem) return { error: problem }
    }
    if (provider === 'groq') {
      await forgetQuota()
      if (key !== null) await checkQuota()
    }
    revalidatePath('/crm/modules')
    return { keys: await getBotKeyInfo(), quota: await getQuota() }
  } catch {
    console.error(`Could not change the ${PROVIDERS[provider].name} key`)
    return { error: 'The key was not changed. Please try again.' }
  }
}

export async function saveSmartBotKey(provider: Provider, key: string): Promise<KeyResult> {
  return changeKey(provider, String(key ?? ''))
}

export async function removeSmartBotKey(provider: Provider): Promise<KeyResult> {
  return changeKey(provider, null)
}
