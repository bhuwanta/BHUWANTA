import { createClient } from '@supabase/supabase-js'

/**
 * Modules → Smart Bot. Off (or no row yet): the menu bot answers everyone. On: the AI answers typed messages and
 * the menu bot takes over whenever it cannot. Read from the database each time so that a change counts at once.
 */
const MODULE_KEY = 'whatsapp_smart_bot'

const db = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { autoRefreshToken: false, persistSession: false },
})

/** Any doubt means off, so customers always get the menu bot. */
export async function getSmartBotEnabled(): Promise<boolean> {
  try {
    const { data, error } = await db().from('crm_modules').select('enabled').eq('module_key', MODULE_KEY).maybeSingle()
    if (error) throw error
    return data?.enabled === true
  } catch {
    console.error('Could not read the Smart Bot switch; the menu bot is answering')
    return false
  }
}

export async function setSmartBotEnabled(enabled: boolean, updatedBy: string): Promise<void> {
  const { error } = await db().from('crm_modules').upsert({
    module_key: MODULE_KEY,
    module_name: 'WhatsApp Smart Bot',
    description: 'On: AI answers typed WhatsApp messages, with the menu bot as backup. Off: menu bot only.',
    enabled,
    updated_at: new Date().toISOString(),
    updated_by: updatedBy,
  }, { onConflict: 'module_key' })
  if (error) throw error
}
