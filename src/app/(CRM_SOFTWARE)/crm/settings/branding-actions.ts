'use server'

import { revalidatePath } from 'next/cache'
import { createServiceClient } from '@/lib/supabase/server'
import { requireCrmAction } from '@/lib/auth/permissions'
import { COMPANY_NAME_MAX } from '@/lib/company-name'

const BUCKET = 'crm-branding'
const MAX_BYTES = 5 * 1024 * 1024
const ALLOWED = ['image/png', 'image/jpeg', 'image/jpg']

export interface Branding { name: string; logoUrl: string }

async function readSetting(key: string): Promise<string> {
  const { data } = await createServiceClient().from('crm_settings').select('value').eq('key', key).maybeSingle()
  return String(data?.value || '')
}
async function writeSetting(key: string, value: string) {
  return createServiceClient().from('crm_settings').upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' })
}

/** Company name + logo shown in the sidebar. Any signed-in staff may read it. */
export async function getBranding(): Promise<Branding> {
  try {
    await requireCrmAction()
    const [name, logoUrl] = await Promise.all([readSetting('company_name'), readSetting('company_logo_url')])
    return { name, logoUrl }
  } catch { return { name: '', logoUrl: '' } }
}

export async function saveCompanyName(name: string): Promise<{ success: boolean; name?: string; error?: string }> {
  try {
    await requireCrmAction('super_admin')
    const clean = String(name || '').replace(/\s+/g, ' ').trim()
    if (clean.length > COMPANY_NAME_MAX) return { success: false, error: `Up to ${COMPANY_NAME_MAX} characters, including spaces.` }
    const { error } = await writeSetting('company_name', clean)
    if (error) return { success: false, error: error.message }
    revalidatePath('/crm', 'layout')
    return { success: true, name: clean }
  } catch { return { success: false, error: 'Only the Super Admin can change the company name.' } }
}

async function ensureBucket(db: ReturnType<typeof createServiceClient>) {
  const { data: buckets } = await db.storage.listBuckets()
  if (!(buckets || []).some((b: any) => b.id === BUCKET)) {
    await db.storage.createBucket(BUCKET, { public: true, fileSizeLimit: MAX_BYTES, allowedMimeTypes: ['image/png', 'image/jpeg'] })
  }
}

/** PNG / JPEG up to 5 MB. Remove the current logo first to replace it. */
export async function uploadCompanyLogo(formData: FormData): Promise<{ success: boolean; url?: string; error?: string }> {
  try {
    await requireCrmAction('super_admin')
    const file = formData.get('file')
    if (!(file instanceof File) || file.size === 0) return { success: false, error: 'No image was selected.' }
    if (file.size > MAX_BYTES) return { success: false, error: 'The image is over 5 MB.' }
    if (!ALLOWED.includes(file.type.toLowerCase())) return { success: false, error: 'Only PNG and JPEG images are allowed.' }
    if (await readSetting('company_logo_url')) return { success: false, error: 'Remove the current logo before uploading a new one.' }

    const db = createServiceClient()
    await ensureBucket(db)
    const ext = file.type.toLowerCase().includes('png') ? 'png' : 'jpg'
    const path = `logo/company-logo.${ext}`
    const { error: upErr } = await db.storage.from(BUCKET).upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: true })
    if (upErr) return { success: false, error: `Upload failed: ${upErr.message}` }
    const url = `${db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl}?t=${Date.now()}`
    const { error } = await writeSetting('company_logo_url', url)
    if (error) return { success: false, error: error.message }
    revalidatePath('/crm', 'layout')
    return { success: true, url }
  } catch { return { success: false, error: 'Only the Super Admin can change the logo.' } }
}

export async function removeCompanyLogo(): Promise<{ success: boolean; error?: string }> {
  try {
    await requireCrmAction('super_admin')
    const db = createServiceClient()
    await db.storage.from(BUCKET).remove(['logo/company-logo.png', 'logo/company-logo.jpg'])
    const { error } = await writeSetting('company_logo_url', '')
    if (error) return { success: false, error: error.message }
    revalidatePath('/crm', 'layout')
    return { success: true }
  } catch { return { success: false, error: 'Only the Super Admin can remove the logo.' } }
}
