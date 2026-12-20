'use server'

import { revalidatePath } from 'next/cache'
import { requireCrmAction } from '@/lib/auth/permissions'
import { createServiceClient } from '@/lib/supabase/server'
import { SYSTEM_TEMPLATES, buildMetaComponents, slugifyTemplateName, validateTemplate, type TemplateButton, type TemplateSpec } from '@/lib/template-format'
import { createMetaTemplate, deleteMetaTemplate, editMetaTemplate, syncTemplatesFromMeta, templatesConfigured, uploadMetaSample } from '@/lib/whatsapp-templates'

export interface MessageTemplate {
  id: string
  name: string
  display_name: string | null
  category: 'MARKETING' | 'UTILITY'
  language: string
  body: string
  header_type: 'NONE' | 'TEXT' | 'IMAGE' | 'VIDEO' | 'DOCUMENT'
  header_text: string | null
  header_media_url: string | null
  footer: string | null
  buttons: TemplateButton[]
  channels: string[]
  email_subject: string | null
  meta_template_id: string | null
  status: string
  rejected_reason: string | null
  quality: string | null
  is_imported: boolean
  has_numbered_variables: boolean
  submitted_at: string | null
  reviewed_at: string | null
  last_error: string | null
  created_at: string
  updated_at: string
}

export interface TemplateInput {
  id?: string
  display_name: string
  category: 'MARKETING' | 'UTILITY'
  language: string
  body: string
  header_type: TemplateSpec['header_type']
  header_text?: string | null
  header_media_url?: string | null
  footer?: string | null
  buttons: TemplateButton[]
  channels: string[]
  email_subject?: string | null
}

const TABLE = 'message_templates'

export async function getMessageTemplates(): Promise<{ success: boolean; data: MessageTemplate[]; configured: boolean; error?: string }> {
  try {
    await requireCrmAction('modules', 'view')
    const { data, error } = await createServiceClient().from(TABLE).select('*').order('created_at', { ascending: false })
    if (error) throw error
    return { success: true, data: (data || []) as MessageTemplate[], configured: templatesConfigured() }
  } catch (e: any) {
    return { success: false, data: [], configured: templatesConfigured(), error: e?.message || 'Failed to load templates' }
  }
}

/** Asks Meta for the latest status of every template (also imports ones made outside the CRM). */
export async function refreshTemplateStatuses(): Promise<{ success: boolean; data: MessageTemplate[]; changed?: number; error?: string }> {
  try {
    await requireCrmAction('modules', 'view')
    const r = await syncTemplatesFromMeta()
    if (!r.ok) return { success: false, data: [], error: r.error }
    const all = await getMessageTemplates()
    revalidatePath('/crm/modules')
    return { success: true, data: all.data, changed: (r.data?.updated || 0) + (r.data?.imported || 0) }
  } catch (e: any) {
    return { success: false, data: [], error: e?.message || 'Could not refresh' }
  }
}

/** Downloads our stored sample file and gives it to Meta, returning the handle template creation needs. */
async function headerHandle(url: string, type: string): Promise<{ handle?: string; error?: string }> {
  try {
    const res = await fetch(url)
    if (!res.ok) return { error: 'Could not read the uploaded header file. Upload it again.' }
    const bytes = new Uint8Array(await res.arrayBuffer())
    const mime = type === 'IMAGE' ? (url.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg') : type === 'VIDEO' ? 'video/mp4' : 'application/pdf'
    const up = await uploadMetaSample(bytes, mime, url.split('/').pop() || 'sample')
    return up.ok ? { handle: up.data } : { error: up.error }
  } catch (e: any) {
    return { error: e?.message || 'Could not prepare the header file.' }
  }
}

const sameContent = (a: any, b: any) =>
  a.body === b.body && a.header_type === b.header_type && (a.header_text || '') === (b.header_text || '') &&
  (a.header_media_url || '') === (b.header_media_url || '') && (a.footer || '') === (b.footer || '') &&
  JSON.stringify(a.buttons || []) === JSON.stringify(b.buttons || [])

/**
 * Creates a template, or edits one. With the WhatsApp channel on, the content is sent to Meta
 * and the status starts as PENDING. Nothing is saved if Meta refuses it, so the form can be fixed and retried.
 */
export async function saveMessageTemplate(input: TemplateInput): Promise<{ success: boolean; template?: MessageTemplate; error?: string }> {
  try {
    const staff = await requireCrmAction('modules', 'edit')
    const db = createServiceClient()
    const channels = Array.from(new Set((input.channels || []).filter((c) => ['whatsapp', 'email'].includes(c))))
    if (!channels.length) return { success: false, error: 'Choose at least one channel (WhatsApp or Email).' }
    const display = String(input.display_name || '').trim().replace(/\s+/g, ' ')
    if (!display || display.length > 80) return { success: false, error: 'Enter a template name (max 80 characters).' }
    const useWhatsApp = channels.includes('whatsapp')

    let existing: MessageTemplate | null = null
    if (input.id) {
      const { data } = await db.from(TABLE).select('*').eq('id', input.id).maybeSingle()
      existing = (data as MessageTemplate) || null
      if (!existing) return { success: false, error: 'Template not found.' }
      const systemNames = new Set([...Object.keys(SYSTEM_TEMPLATES), process.env.WHATSAPP_BULK_TEMPLATE, process.env.WHATSAPP_RECEIPT_TEMPLATE].filter(Boolean))
      if (systemNames.has(existing.name)) return { success: false, error: `"${existing.name}" is used by the CRM itself and cannot be edited here.` }
    }

    const name = existing ? existing.name : slugifyTemplateName(display)
    const spec: TemplateSpec = {
      name, category: existing ? existing.category : input.category, language: existing ? existing.language : input.language || 'en',
      body: String(input.body || '').trim(), header_type: input.header_type || 'NONE',
      header_text: input.header_type === 'TEXT' ? String(input.header_text || '').trim() : null,
      header_media_url: ['IMAGE', 'VIDEO', 'DOCUMENT'].includes(input.header_type) ? input.header_media_url || null : null,
      footer: String(input.footer || '').trim() || null,
      buttons: (input.buttons || []).map((b) => ({ type: b.type, text: String(b.text || '').trim(), url: b.url, phone_number: b.phone_number })),
    }
    const invalid = validateTemplate(spec)
    if (invalid) return { success: false, error: invalid }
    const emailSubject = String(input.email_subject || '').trim().slice(0, 200) || null
    if (channels.includes('email') && !emailSubject) return { success: false, error: 'Enter an email subject, or turn the Email channel off.' }

    if (!existing) {
      const { data: dup } = await db.from(TABLE).select('id').eq('name', name).eq('language', spec.language).limit(1)
      if (dup && dup.length) return { success: false, error: `A template named "${name}" already exists in this language. Names can never be changed, so pick a different name.` }
    }

    const row: any = {
      display_name: display, category: spec.category, language: spec.language, body: spec.body,
      header_type: spec.header_type, header_text: spec.header_text, header_media_url: spec.header_media_url,
      footer: spec.footer, buttons: spec.buttons, channels, email_subject: emailSubject,
      has_numbered_variables: false, is_imported: false, updated_at: new Date().toISOString(),
    }

    if (useWhatsApp) {
      const contentChanged = !existing || !existing.meta_template_id || !sameContent(existing, row)
      if (contentChanged) {
        if (!templatesConfigured()) return { success: false, error: 'WhatsApp is not set up (WHATSAPP_ACCESS_TOKEN / WHATSAPP_BUSINESS_ACCOUNT_ID).' }
        if (spec.header_media_url) {
          const h = await headerHandle(spec.header_media_url, spec.header_type)
          if (!h.handle) return { success: false, error: h.error || 'Could not upload the header file to WhatsApp.' }
          spec.header_media_handle = h.handle
        }
        const components = buildMetaComponents(spec)
        if (existing?.meta_template_id) {
          const r = await editMetaTemplate(existing.meta_template_id, components)
          if (!r.ok) return { success: false, error: r.error }
          row.status = 'PENDING'; row.rejected_reason = null; row.submitted_at = new Date().toISOString(); row.reviewed_at = null
        } else {
          const r = await createMetaTemplate(components, spec)
          if (!r.ok) return { success: false, error: r.error }
          row.meta_template_id = r.data?.id || null
          row.status = r.data?.status || 'PENDING'
          if (r.data?.category === 'UTILITY' || r.data?.category === 'MARKETING') row.category = r.data.category
          row.submitted_at = new Date().toISOString()
        }
      }
    } else if (!existing) {
      row.status = 'DRAFT'
    }

    let saved: any
    if (existing) {
      const { data, error } = await db.from(TABLE).update(row).eq('id', existing.id).select('*').single()
      if (error) throw error
      saved = data
    } else {
      const { data, error } = await db.from(TABLE).insert({ ...row, name, created_by: staff.id }).select('*').single()
      if (error) throw error
      saved = data
    }
    revalidatePath('/crm/modules')
    return { success: true, template: saved as MessageTemplate }
  } catch (e: any) {
    return { success: false, error: e?.message || 'Could not save the template.' }
  }
}

export async function deleteMessageTemplate(id: string): Promise<{ success: boolean; error?: string }> {
  try {
    await requireCrmAction('modules', 'edit')
    const db = createServiceClient()
    const { data } = await db.from(TABLE).select('*').eq('id', id).maybeSingle()
    const t = data as MessageTemplate | null
    if (!t) return { success: false, error: 'Template not found.' }
    if (t.meta_template_id) {
      const r = await deleteMetaTemplate(t.meta_template_id, t.name)
      // A template already gone on Meta's side should not block removing it here.
      if (!r.ok && !/does not exist|not found|invalid parameter/i.test(r.error || '')) return { success: false, error: r.error }
    }
    const { error } = await db.from(TABLE).delete().eq('id', id)
    if (error) throw error
    revalidatePath('/crm/modules')
    return { success: true }
  } catch (e: any) {
    return { success: false, error: e?.message || 'Could not delete the template.' }
  }
}
