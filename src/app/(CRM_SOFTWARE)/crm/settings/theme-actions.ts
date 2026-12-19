'use server'

import { createServiceClient } from '@/lib/supabase/server'
import { requireCrmAction } from '@/lib/auth/permissions'
import { DEFAULT_THEME, sanitizeTheme, type ThemeSettings } from '@/lib/crm-theme'

/** The signed-in person's own theme colours. Only ever reads/writes the caller's row. */
export async function getMyTheme(): Promise<ThemeSettings> {
  try {
    const staff = await requireCrmAction()
    const { data } = await createServiceClient().from('crm_user_preferences').select('brand_settings').eq('user_id', staff.id).maybeSingle()
    return data?.brand_settings ? sanitizeTheme(data.brand_settings) : DEFAULT_THEME
  } catch { return DEFAULT_THEME }
}

export async function saveMyTheme(input: ThemeSettings): Promise<{ success: boolean; theme?: ThemeSettings; error?: string }> {
  try {
    const staff = await requireCrmAction()
    const theme = sanitizeTheme(input)
    const { error } = await createServiceClient().from('crm_user_preferences').upsert(
      { user_id: staff.id, brand_settings: theme, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
    if (error) return { success: false, error: error.message }
    return { success: true, theme }
  } catch (e: any) { return { success: false, error: e?.message || 'Could not save the theme.' } }
}
