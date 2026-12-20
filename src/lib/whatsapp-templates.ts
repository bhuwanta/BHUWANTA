import { createServiceClient } from '@/lib/supabase/server'
import { buildSendComponents, parseMetaComponents, type TemplateSpec } from './template-format'

/** Server-only: talks to Meta's WhatsApp Business Management API for message templates. */

const GRAPH = 'https://graph.facebook.com/v21.0'

export function templatesConfigured(): boolean {
  return !!process.env.WHATSAPP_ACCESS_TOKEN && !!process.env.WHATSAPP_BUSINESS_ACCOUNT_ID
}

const token = () => process.env.WHATSAPP_ACCESS_TOKEN as string
const waba = () => encodeURIComponent(process.env.WHATSAPP_BUSINESS_ACCOUNT_ID as string)

export interface MetaResult<T = any> { ok: boolean; data?: T; error?: string }

async function meta<T = any>(path: string, init: RequestInit = {}): Promise<MetaResult<T>> {
  if (!templatesConfigured()) return { ok: false, error: 'WhatsApp is not set up (WHATSAPP_ACCESS_TOKEN / WHATSAPP_BUSINESS_ACCOUNT_ID).' }
  try {
    const res = await fetch(`${GRAPH}${path}`, { ...init, headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json', ...(init.headers || {}) } })
    const data: any = await res.json().catch(() => ({}))
    if (!res.ok || data?.error) {
      const e = data?.error || {}
      return { ok: false, error: String(e.error_user_msg || e.error_user_title || e.message || `WhatsApp error ${res.status}`) }
    }
    return { ok: true, data }
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Could not reach WhatsApp' }
  }
}

/** Submits a new template. Meta replies with its id and a starting status (usually PENDING). */
export async function createMetaTemplate(components: any[], spec: Pick<TemplateSpec, 'name' | 'language' | 'category'>) {
  return meta<{ id: string; status: string; category: string }>(`/${waba()}/message_templates`, {
    method: 'POST',
    body: JSON.stringify({ name: spec.name, language: spec.language, category: spec.category, components }),
  })
}

/** Edits content. Name, language and category cannot change. Meta limits edits (about 10 per 30 days, one per 24h for approved ones). */
export async function editMetaTemplate(metaId: string, components: any[]) {
  return meta<{ success: boolean }>(`/${encodeURIComponent(metaId)}`, { method: 'POST', body: JSON.stringify({ components }) })
}

export async function deleteMetaTemplate(metaId: string, name: string) {
  return meta(`/${waba()}/message_templates?hsm_id=${encodeURIComponent(metaId)}&name=${encodeURIComponent(name)}`, { method: 'DELETE' })
}

export interface MetaTemplateRow { id: string; name: string; language: string; status: string; category: string; rejected_reason?: string; quality_score?: { score?: string }; components?: any[] }

/** Every template on the WhatsApp Business Account (follows paging). */
export async function listMetaTemplates(): Promise<MetaResult<MetaTemplateRow[]>> {
  const fields = 'name,status,category,language,rejected_reason,quality_score,components'
  const out: MetaTemplateRow[] = []
  let path: string | null = `/${waba()}/message_templates?limit=100&fields=${fields}`
  for (let i = 0; i < 10 && path; i++) {
    const r: MetaResult<any> = await meta(path)
    if (!r.ok) return { ok: false, error: r.error }
    out.push(...((r.data?.data || []) as MetaTemplateRow[]))
    const next: string | undefined = r.data?.paging?.next
    path = next ? next.replace(GRAPH, '') : null
  }
  return { ok: true, data: out }
}

/**
 * Uploads a sample file to Meta (resumable upload) and returns the handle that template creation needs
 * for image / video / document headers.
 */
export async function uploadMetaSample(file: Uint8Array, mime: string, fileName: string): Promise<MetaResult<string>> {
  const appId = process.env.WHATSAPP_APP_ID || process.env.NEXT_PUBLIC_META_APP_ID
  if (!appId) return { ok: false, error: 'WHATSAPP_APP_ID is missing, so a sample file cannot be uploaded to WhatsApp.' }
  const session = await meta<{ id: string }>(`/${encodeURIComponent(appId)}/uploads?file_length=${file.byteLength}&file_type=${encodeURIComponent(mime)}&file_name=${encodeURIComponent(fileName)}`, { method: 'POST' })
  if (!session.ok || !session.data?.id) return { ok: false, error: session.error || 'Could not start the upload.' }
  try {
    const res = await fetch(`${GRAPH}/${session.data.id}`, {
      method: 'POST',
      headers: { Authorization: `OAuth ${token()}`, file_offset: '0', 'Content-Type': 'application/octet-stream' },
      body: file as unknown as BodyInit,
    })
    const data: any = await res.json().catch(() => ({}))
    if (!res.ok || !data?.h) return { ok: false, error: String(data?.error?.message || 'WhatsApp did not accept the sample file.') }
    return { ok: true, data: data.h as string }
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Could not upload the sample file.' }
  }
}

/** Sends one approved template. `to` = digits with country code. */
export async function sendTemplateMessage(to: string, template: Pick<TemplateSpec, 'name' | 'language' | 'body' | 'header_type' | 'header_media_url'>, lead: { name?: string | null; project?: string | null }): Promise<{ ok: boolean; error?: string }> {
  if (!process.env.WHATSAPP_ACCESS_TOKEN || !process.env.WHATSAPP_PHONE_NUMBER_ID) return { ok: false, error: 'The WhatsApp bot is not set up (WHATSAPP_ACCESS_TOKEN / WHATSAPP_PHONE_NUMBER_ID).' }
  const r = await meta(`/${encodeURIComponent(process.env.WHATSAPP_PHONE_NUMBER_ID)}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      messaging_product: 'whatsapp', to, type: 'template',
      template: { name: template.name, language: { code: template.language }, components: buildSendComponents(template, lead) },
    }),
  })
  return r.ok ? { ok: true } : { ok: false, error: r.error }
}

/** Writes Meta's view of templates into our table. Imports templates made outside the CRM (read-only). Returns how many changed. */
export async function syncTemplatesFromMeta(): Promise<MetaResult<{ updated: number; imported: number }>> {
  const list = await listMetaTemplates()
  if (!list.ok) return { ok: false, error: list.error }
  const db = createServiceClient()
  const { data: existing } = await db.from('message_templates').select('id, name, language, status, rejected_reason, meta_template_id, category, quality')
  const byKey = new Map(((existing || []) as any[]).map((r) => [`${r.name}|${r.language}`, r]))
  let updated = 0, imported = 0
  for (const t of list.data || []) {
    const row = byKey.get(`${t.name}|${t.language}`)
    const reason = t.rejected_reason && t.rejected_reason !== 'NONE' ? t.rejected_reason : null
    const quality = t.quality_score?.score && t.quality_score.score !== 'UNKNOWN' ? t.quality_score.score : null
    if (row) {
      if (row.status !== t.status || row.rejected_reason !== reason || row.meta_template_id !== t.id || row.category !== t.category || row.quality !== quality) {
        const patch: any = { status: t.status, rejected_reason: reason, meta_template_id: t.id, category: t.category, quality, updated_at: new Date().toISOString() }
        if (row.status === 'PENDING' && t.status !== 'PENDING') patch.reviewed_at = new Date().toISOString()
        await db.from('message_templates').update(patch).eq('id', row.id)
        updated++
      }
    } else {
      const p = parseMetaComponents(t.components || [])
      await db.from('message_templates').insert({
        name: t.name, display_name: t.name, category: t.category === 'UTILITY' ? 'UTILITY' : 'MARKETING', language: t.language,
        body: p.body || '(no body)', header_type: p.header_type, header_text: p.header_text, footer: p.footer, buttons: p.buttons,
        channels: ['whatsapp'], meta_template_id: t.id, status: t.status, rejected_reason: reason, quality,
        is_imported: true, has_numbered_variables: p.hasNumberedVariables,
        submitted_at: null, reviewed_at: null,
      })
      imported++
    }
  }
  return { ok: true, data: { updated, imported } }
}

/**
 * Applies a webhook change from Meta (field message_template_status_update / template_category_update /
 * message_template_quality_update) to our table. Returns true when the change was a template event.
 */
export async function applyTemplateWebhookChange(field: string, value: any): Promise<boolean> {
  if (!['message_template_status_update', 'template_category_update', 'message_template_quality_update'].includes(field)) return false
  const metaId = value?.message_template_id != null ? String(value.message_template_id) : ''
  const name = String(value?.message_template_name || '')
  const language = String(value?.message_template_language || '')
  const db = createServiceClient()
  let q = db.from('message_templates').select('id, status')
  q = metaId ? q.eq('meta_template_id', metaId) : q.eq('name', name).eq('language', language)
  const { data: row } = await q.maybeSingle()
  if (!row) { await syncTemplatesFromMeta().catch(() => {}); return true } // made outside the CRM: pull it in
  const patch: any = { updated_at: new Date().toISOString() }
  if (field === 'message_template_status_update' && value?.event) {
    const status = String(value.event).toUpperCase()
    patch.status = status
    patch.rejected_reason = status === 'REJECTED' ? String(value.reason && value.reason !== 'NONE' ? value.reason : 'Rejected by WhatsApp') : null
    if (status !== 'PENDING') patch.reviewed_at = new Date().toISOString()
  } else if (field === 'template_category_update' && value?.new_category) {
    patch.category = String(value.new_category).toUpperCase() === 'UTILITY' ? 'UTILITY' : 'MARKETING'
  } else if (field === 'message_template_quality_update' && value?.new_quality_score) {
    patch.quality = String(value.new_quality_score).toUpperCase()
  }
  await db.from('message_templates').update(patch).eq('id', (row as any).id)
  return true
}
