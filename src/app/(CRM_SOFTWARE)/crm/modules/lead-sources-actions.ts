'use server'

import { revalidatePath } from 'next/cache'
import { requireCrmAction } from '@/lib/auth/permissions'
import { createServiceClient } from '@/lib/supabase/server'

export interface LeadSource {
  id: string
  name: string
  key: string
  match_terms: string[]
  is_system: boolean
  sort_order: number
}

export async function getLeadSources(): Promise<{ success: boolean; data: LeadSource[]; error?: string }> {
  try {
    await requireCrmAction()
    const { data, error } = await createServiceClient()
      .from('lead_sources').select('*').order('sort_order').order('name')
    if (error) throw error
    return { success: true, data: (data || []) as LeadSource[] }
  } catch (e: any) {
    return { success: false, data: [], error: e?.message || 'Failed to load sources' }
  }
}

export async function createLeadSource(name: string): Promise<{ success: boolean; error?: string }> {
  try {
    await requireCrmAction('modules', 'edit')
    const clean = (name || '').trim().replace(/\s+/g, ' ')
    if (!clean || clean.length > 60) return { success: false, error: 'Enter a source name (max 60 characters).' }
    if (clean.includes('|')) return { success: false, error: 'The name cannot contain "|".' }
    const key = clean.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
    if (!key) return { success: false, error: 'Enter a valid source name.' }
    const db = createServiceClient()
    const { data: existing } = await db.from('lead_sources').select('id').or(`key.eq.${key},name.ilike.${clean.replace(/[,()]/g, ' ')}`).limit(1)
    if (existing && existing.length) return { success: false, error: 'That source already exists.' }
    // "Google Ads" is already part of "Google Ads (Website form)": a second page would show the same leads
    const { data: covering } = await db.from('lead_sources').select('name').contains('match_terms', [clean.toLowerCase()]).limit(1)
    if (covering?.[0]) return { success: false, error: `"${clean}" is already part of "${covering[0].name}".` }
    const { error } = await db.from('lead_sources').insert({ name: clean, key, match_terms: [clean.toLowerCase()], is_system: false, sort_order: 100 })
    if (error) throw error
    revalidatePath('/crm/leads'); revalidatePath('/crm/modules')
    return { success: true }
  } catch (e: any) {
    return { success: false, error: e?.message || 'Failed to add source' }
  }
}

/** Deletes a custom source. Leads tagged with it move to "Unassigned". Built-in sources are refused. */
export async function deleteLeadSource(id: string): Promise<{ success: boolean; moved?: number; error?: string }> {
  try {
    await requireCrmAction('modules', 'edit')
    const db = createServiceClient()
    const { data: src } = await db.from('lead_sources').select('*').eq('id', id).maybeSingle()
    if (!src) return { success: false, error: 'Source not found.' }
    if (src.is_system) return { success: false, error: `"${src.name}" is built in and cannot be deleted.` }

    // Leads whose source IS this name → Unassigned. "Name | rest" (e.g. "Google Ads | Website - …")
    // keep their remaining detail: only the leading "Name | " tag is dropped.
    const safe = src.name.replace(/[%_]/g, (m: string) => '\\' + m)
    const { data: rows } = await db.from('leads').select('id, source_page').ilike('source_page', `%${safe}%`)
    const lower = src.name.toLowerCase()
    let moved = 0
    for (const r of rows || []) {
      const sp: string = r.source_page || ''
      let next: string | null = null
      if (sp.trim().toLowerCase() === lower) next = 'Unassigned'
      else if (sp.toLowerCase().startsWith(lower + ' | ')) next = sp.slice(src.name.length + 3)
      if (next !== null) {
        const { error } = await db.from('leads').update({ source_page: next }).eq('id', r.id)
        if (!error) moved++
      }
    }
    const { error: delErr } = await db.from('lead_sources').delete().eq('id', id)
    if (delErr) throw delErr
    revalidatePath('/crm/leads'); revalidatePath('/crm/modules')
    return { success: true, moved }
  } catch (e: any) {
    return { success: false, error: e?.message || 'Failed to delete source' }
  }
}
