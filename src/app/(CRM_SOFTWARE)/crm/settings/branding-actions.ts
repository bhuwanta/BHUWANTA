'use server'

import { createServiceClient } from '@/lib/supabase/server'
import { requireCrmAction } from '@/lib/auth/permissions'
import { COMPANY_NAME_MAX } from '@/lib/company-name'
import {
  BRANDING_KEY_NAME,
  DEFAULT_LOGO_CROP,
  type AdminBranding,
  type BrandingAssets,
  type LogoCropSettings,
} from '@/lib/branding-types'
import { invalidateBrandingCache, readBrandingSettingsRaw } from '@/lib/branding-public'
import { deleteAllBrandingLogos } from '@/lib/branding-server'

export type Branding = AdminBranding & {
  /** Convenience alias matching existing callers expecting `logoUrl`. */
  logoUrl: string
  assets: BrandingAssets | null
  crop: LogoCropSettings
  sourceUrl: string
}

/** Company name + logo metadata for CRM Settings & Sidebar. Any signed-in staff may read it. */
export async function getBranding(): Promise<Branding> {
  try {
    await requireCrmAction()
    const raw = await readBrandingSettingsRaw()
    const logoUrl = raw.assets?.logoUrl || raw.legacyLogoUrl || ''
    return {
      name: raw.name,
      logoUrl,
      assets: raw.assets,
      crop: raw.assets?.crop || DEFAULT_LOGO_CROP,
      sourceUrl: raw.assets?.sourceUrl || '',
    }
  } catch {
    return { name: '', logoUrl: '', assets: null, crop: DEFAULT_LOGO_CROP, sourceUrl: '' }
  }
}

export async function saveCompanyName(name: string): Promise<{ success: boolean; name?: string; error?: string }> {
  try {
    await requireCrmAction('super_admin')
    const clean = String(name || '').replace(/\s+/g, ' ').trim()
    if (clean.length > COMPANY_NAME_MAX) {
      return { success: false, error: `Up to ${COMPANY_NAME_MAX} characters, including spaces.` }
    }
    const { error } = await createServiceClient()
      .from('crm_settings')
      .upsert({ key: BRANDING_KEY_NAME, value: clean, updated_at: new Date().toISOString() }, { onConflict: 'key' })
    if (error) return { success: false, error: error.message }
    await invalidateBrandingCache()
    return { success: true, name: clean }
  } catch {
    return { success: false, error: 'Only the Super Admin can change the company name.' }
  }
}

export async function removeCompanyLogo(): Promise<{ success: boolean; deletedCount?: number; error?: string }> {
  try {
    await requireCrmAction('super_admin')
    const { deletedCount } = await deleteAllBrandingLogos()
    return { success: true, deletedCount }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Only the Super Admin can remove the logo.',
    }
  }
}
