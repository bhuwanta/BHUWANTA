'use server'

import { createClient, createServiceClient } from '@/lib/supabase/server'
import { canonicalPhoneNumber } from '@/lib/phone-input'
import { revalidatePath } from 'next/cache'
import { requireCrmAction, type CrmStaff } from '@/lib/auth/permissions'
import { assignLeads } from './assign-actions'
import { canSeeLead } from '@/lib/auth/lead-access'
import { leadOrigin, originFilter, originLabel } from '@/lib/lead-sources'

/** The reason this person may not do it, or null when they may. */
async function refused(module: string, level: 'view' | 'edit' = 'view'): Promise<string | null> {
  const no = 'You do not have permission to do this.'
  try {
    const staff = await requireCrmAction(module, level)
    // Meta here means the forms of every Page. Someone limited to their own leads works with their own, on the Meta page.
    return module === 'meta' && staff.ownLeadsOnly ? no : null
  } catch { return no }
}

/** Lead details belong to people who see every lead. Someone limited to their own leads calls and changes the status only. */
async function detailsEditor(): Promise<{ staff: CrmStaff; no?: undefined } | { staff?: undefined; no: string }> {
  try {
    const staff = await requireCrmAction('leads', 'edit')
    return staff.ownLeadsOnly ? { no: 'You can call and update the status of your leads, but not change their details.' } : { staff }
  } catch { return { no: 'You do not have permission to do this.' } }
}

/** Source keys → database "or" parts. The words come from the managed list (Modules → Lead Sources). leadMatchesSource in lib/lead-sources.ts follows the same rule. */
async function sourceParts(keys: string[]): Promise<string[]> {
  const { data: rows } = await createServiceClient().from('lead_sources').select('key, match_terms').in('key', keys)
  const terms: string[] = []
  const parts: string[] = []
  const known = new Set<string>()
  ;(rows || []).forEach((r: any) => { known.add(r.key); (r.match_terms || []).forEach((t: string) => terms.push(t)) })
  keys.forEach(k => { if (!known.has(k)) terms.push(k) })  // fallback: legacy keys
  terms.forEach(t => { const c = t.replace(/[,()*%]/g, ' ').trim(); if (c) parts.push(`source_page.ilike.%${c}%`) })
  // Unassigned = no source, 'contact' or 'Unassigned'
  if (keys.includes('unassigned')) parts.push('source_page.is.null', 'source_page.eq.', 'source_page.ilike.contact')
  // Someone who first came from the website and later wrote on WhatsApp belongs here too.
  if (keys.includes('whatsapp')) parts.push('whatsapp_at.not.is.null')
  return parts
}

/** The forms and pages the leads of one source came from, most leads first: the "Form" / "Came from" filter on a source's page. */
export async function getLeadOrigins(sourceKey: string, sourceName: string): Promise<{ value: string; label: string; count: number }[]> {
  if (await refused('leads')) return []
  const supabase = await createClient()
  const parts = await sourceParts([String(sourceKey)])
  const counts = new Map<string, number>()
  for (let after = ''; ;) {
    let query = supabase.from('leads').select('id, source_page, form_id').or(parts.join(',')).order('id').limit(1000)
    if (after) query = query.gt('id', after)
    const { data, error } = await query
    if (error) { console.error('Error fetching lead origins:', error); return [] }
    for (const lead of data || []) {
      const origin = leadOrigin(lead, String(sourceName))
      if (origin) counts.set(origin, (counts.get(origin) || 0) + 1)
    }
    if (!data || data.length < 1000) break
    after = data[data.length - 1].id
  }
  const formIds = [...counts.keys()].filter((o) => o.startsWith('form:')).map((o) => o.slice(5))
  const { data: forms } = formIds.length ? await createServiceClient().from('meta_forms').select('form_id, name').in('form_id', formIds) : { data: [] }
  const formNames = new Map<string, string>((forms || []).map((f: any): [string, string] => [`form:${f.form_id}`, String(f.name || '').trim()]))
  return [...counts].map(([value, count]) => ({ value, label: formNames.get(value) || (value.startsWith('form:') ? `Form ${value.slice(5)}` : originLabel(value)), count })).sort((a, b) => b.count - a.count)
}

export async function getLeads(
  page: number = 1, 
  limit: number = 50,
  filters?: {
    searchQuery?: string,
    sources?: string[],
    /** A form or page inside the source, as given by getLeadOrigins */
    origin?: string,
    /** An agent's id (Modules → Agent Names), or 'none' for leads nobody has been given */
    assignee?: string,
    status?: string,
    statuses?: string[],
    startDate?: string,
    endDate?: string,
    sortField?: string,
    sortOrder?: 'asc' | 'desc'
  }
) {
  if (await refused('leads')) return { data: [], count: 0 }
  const supabase = await createClient()
  const from = (page - 1) * limit
  const to = from + limit - 1

  let query = supabase
    .from('leads')
    .select(!filters?.assignee ? '*' : filters.assignee === 'none' ? '*, lead_assignments(agent_id)' : '*, lead_assignments!inner(agent_id)', { count: 'exact' })

  // Apply who the lead is assigned to
  if (filters?.assignee === 'none') query = query.is('lead_assignments', null)
  else if (filters?.assignee) query = query.eq('lead_assignments.agent_id', filters.assignee)

  // Apply Search (Sanitized against PostgREST expression delimiters ,()" to prevent HTTP 400 crashes)
  if (filters?.searchQuery) {
    const cleanSearch = filters.searchQuery.replace(/[,()"]/g, ' ').replace(/\s+/g, ' ').trim();
    if (cleanSearch) {
      const q = `%${cleanSearch}%`;
      query = query.or(`name.ilike.${q},email.ilike.${q},phone.ilike.${q},project.ilike.${q},referred_by.ilike.${q}`);
    }
  }

  // Apply Status
  if (filters?.status && filters.status !== 'all') {
    query = query.eq('status', filters.status.toLowerCase());
  } else if (filters?.statuses && filters.statuses.length > 0) {
    query = query.in('status', filters.statuses);
  }

  // Apply Sources
  if (filters?.sources && filters.sources.length > 0) {
    const orParts = await sourceParts(filters.sources)
    if (orParts.length) query = query.or(orParts.join(','))
  }
  // Apply the form or page inside a source
  const origin = filters?.origin && originFilter(filters.origin)
  if (origin) query = query.or(origin)

  // Apply Dates (Anchored explicitly to Indian Standard Time Asia/Kolkata +05:30)
  // Prevents UTC day-shift bugs on production Vercel servers where selecting e.g. 24th pulled in 25th early morning leads
  if (filters?.startDate) {
    const dateOnly = filters.startDate.split('T')[0].trim();
    if (dateOnly) {
      const startIst = new Date(`${dateOnly}T00:00:00+05:30`);
      query = query.gte('created_at', startIst.toISOString());
    }
  }
  if (filters?.endDate) {
    const dateOnly = filters.endDate.split('T')[0].trim();
    if (dateOnly) {
      const endIst = new Date(`${dateOnly}T23:59:59.999+05:30`);
      query = query.lte('created_at', endIst.toISOString());
    }
  }

  // Apply Sorting
  // Latest activity first, so a returning customer is not buried under the day their lead was created
  const sortField = filters?.sortField || 'last_active_at';
  const ascending = filters?.sortOrder === 'asc';
  // Imported leads share the same time, so the id decides: otherwise a lead can show on two pages and another on none
  query = query.order(sortField, { ascending }).order('id');

  // Apply Pagination
  query = query.range(from, to);

  const { data, error, count } = await query;

  if (error) {
    console.error('Error fetching leads:', error)
    return { data: [], count: 0 }
  }

  return { data, count: count || 0 }
}

export async function createLead(formData: FormData) {
  const { staff, no } = await detailsEditor()
  if (!staff) return { error: no }
  const supabase = await createClient()
  
  const name = formData.get('name') as string
  const email = formData.get('email') as string
  const phone = formData.get('phone') as string
  const message = formData.get('message') as string
  const property_interest = formData.get('property_interest') as string
  const source_page = formData.get('source_page') as string
  const status = formData.get('status') as string
  const location = formData.get('location') as string
  const project = formData.get('project') as string
  const enquiry_type = formData.get('enquiry_type') as string
  const downloaded_item = formData.get('downloaded_item') as string

  // Leads from the agent form, WhatsApp and the website often have no email
  if (!name || (!email && !phone)) {
    return { error: 'Enter a name, and a phone number or an email.' }
  }
  const { data, error } = await supabase
    .from('leads')
    .insert([{
      name,
      email: email || '',
      phone: phone || null,
      message: message || '',
      property_interest: property_interest || null,
      source_page: source_page || 'contact',
      status: status || 'new',
      location: location || null,
      project: project || null,
      enquiry_type: enquiry_type || null,
      downloaded_item: downloaded_item || null
    }])
    .select()

  if (error) {
    return { error: error.message }
  }

  // Only the Super Admin gives leads to agents
  const agent = staff.isSuperAdmin ? String(formData.get('agent') || '') : ''
  if (agent && data?.[0]) {
    const given = await assignLeads([data[0].id], [agent], { split: false, keep: false })
    if (!given.ok) return { success: true, data, warning: `The lead is saved, but not assigned. ${given.error}` }
  }

  revalidatePath('/crm/leads')
  return { success: true, data }
}

export async function updateLead(id: string, formData: FormData) {
  const { staff, no } = await detailsEditor()
  if (!staff) return { error: no }
  const supabase = await createClient()
  
  const name = formData.get('name') as string
  const email = formData.get('email') as string
  const phone = formData.get('phone') as string
  const message = formData.get('message') as string
  const property_interest = formData.get('property_interest') as string
  const source_page = formData.get('source_page') as string
  const status = formData.get('status') as string
  const location = formData.get('location') as string
  const project = formData.get('project') as string
  const enquiry_type = formData.get('enquiry_type') as string
  const downloaded_item = formData.get('downloaded_item') as string

  // Leads from the agent form, WhatsApp and the website often have no email
  if (!name || (!email && !phone)) {
    return { error: 'Enter a name, and a phone number or an email.' }
  }
  // Only the Super Admin gives leads to agents; for anyone else the lead keeps the agents it has.
  // The form sends `agent` only when it was changed.
  if (staff.isSuperAdmin && formData.has('agent')) {
    const agent = String(formData.get('agent') || '')
    const given = await assignLeads([id], agent ? [agent] : [], { split: false, keep: false })
    if (!given.ok) return { error: given.error }
  }

  const { data, error } = await supabase
    .from('leads')
    .update({
      name,
      email: email || '',
      phone: phone || null,
      message: message || '',
      ...(formData.has('property_interest') ? { property_interest: property_interest || null } : {}),
      source_page: source_page || 'contact',
      status: status || 'new',
      location: location || null,
      project: project || null,
      ...(formData.has('enquiry_type') ? { enquiry_type: enquiry_type || null } : {}),
      ...(formData.has('downloaded_item') ? { downloaded_item: downloaded_item || null } : {}),
      updated_at: new Date().toISOString()
    })
    .eq('id', id)
    .select()

  if (error) {
    return { error: error.message }
  }

  revalidatePath('/crm/leads')
  return { success: true, data }
}

export async function deleteLead(id: string) {
  // Only the Super Admin sees the delete buttons, so only the Super Admin may call this.
  if (await refused('super_admin')) return { error: 'Only the Super Admin can delete leads.' }
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  if (!isUuid) {
    return { error: 'Invalid lead ID format.' }
  }

  const supabase = await createClient()

  const { error } = await supabase
    .from('leads')
    .delete()
    .eq('id', id)

  if (error) {
    return { error: error.message }
  }

  revalidatePath('/crm/leads')
  return { success: true }
}

export async function deleteMultipleLeads(ids: string[]) {
  // Only the Super Admin sees the delete buttons, so only the Super Admin may call this.
  if (await refused('super_admin')) return { error: 'Only the Super Admin can delete leads.' }
  if (!ids || ids.length === 0) return { success: true }

  const validIds = ids.filter(id => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
  if (validIds.length === 0) return { success: true }

  const supabase = await createClient()

  const { error } = await supabase
    .from('leads')
    .delete()
    .in('id', validIds)

  if (error) {
    return { error: error.message }
  }

  revalidatePath('/crm/leads')
  return { success: true }
}

export async function updateLeadStatus(id: string, status: string): Promise<{
  success: boolean
  error?: string
  syncedCount?: number
  phone?: string | null
  name?: string | null
}> {
  let staff: CrmStaff
  try { staff = await requireCrmAction('leads', 'edit') } catch { return { success: false, error: 'You do not have permission to do this.' } }
  // Someone limited to their own leads cannot write to the table directly, so their own lead is checked here
  // and saved by the server. The same person's other enquiries follow along, as they do for everyone.
  if (staff.ownLeadsOnly && !(await canSeeLead(staff, id))) return { success: false, error: 'This lead is not assigned to you.' }
  const supabase = staff.ownLeadsOnly ? createServiceClient() : await createClient()

  // 1. Fetch lead details to check phone number
  const { data: currentLead, error: fetchErr } = await supabase
    .from('leads')
    .select('id, name, phone, status')
    .eq('id', id)
    .single()

  if (fetchErr || !currentLead) {
    return { success: false, error: fetchErr?.message || 'Lead not found.' }
  }

  const canonicalPhone = canonicalPhoneNumber(currentLead.phone || '')
  let syncedCount = 1

  // 2. Read a bounded candidate set, allowing historical spaces and punctuation.
  // Only full canonical equality authorizes writes; a suffix is never an identity.
  if (canonicalPhone) {
    const candidateLimit = 500
    const candidatePattern = `%${canonicalPhone.replace(/\D/g, '').slice(-10).split('').join('%')}%`
    const { data: candidates, error: candidateError } = await supabase
      .from('leads')
      .select('id, phone')
      .ilike('phone', candidatePattern)
      .limit(candidateLimit + 1)

    if (candidateError) return { success: false, error: candidateError.message }
    if ((candidates?.length || 0) > candidateLimit) {
      return { success: false, error: 'Too many phone matches to synchronize safely. Please contact an administrator.' }
    }

    const matchingIds = [...new Set([
      id,
      ...(candidates || [])
        .filter((lead: { id: string; phone: string | null }) => canonicalPhoneNumber(lead.phone || '') === canonicalPhone)
        .map((lead: { id: string }) => lead.id),
    ])]
    const { data: updatedRows, error: batchError } = await supabase
      .from('leads')
      .update({ status, updated_at: new Date().toISOString() })
      .in('id', matchingIds)
      .select('id')

    if (!batchError && updatedRows && updatedRows.length > 0) {
      syncedCount = updatedRows.length
    } else {
      // Fallback single update
      const { error: singleErr } = await supabase
        .from('leads')
        .update({ status, updated_at: new Date().toISOString() })
        .eq('id', id)
      if (singleErr) return { success: false, error: singleErr.message }
    }
  } else {
    // Keep unrecognized or absent phone numbers scoped to the selected lead.
    const { error: singleErr } = await supabase
      .from('leads')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', id)

    if (singleErr) {
      return { success: false, error: singleErr.message }
    }
  }

  revalidatePath('/crm/leads')
  return {
    success: true,
    syncedCount,
    phone: currentLead.phone,
    name: currentLead.name
  }
}

export async function getLeadActivities(leadId: string) {
  const no = await refused('leads', 'view')
  if (no) return { data: [], error: no }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('lead_activities')
    .select('*')
    .eq('lead_id', leadId)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })

  if (error) {
    console.error('Error fetching lead activities:', error)
    return { data: [], error: 'Failed to fetch activities' }
  }

  return { data, error: null }
}

// Meta Forms Server Actions
export async function getMetaForms() {
  const no = await refused('meta', 'view')
  if (no) return { data: [], error: no }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('meta_forms')
    .select('*')
    .order('created_at', { ascending: false })

  if (error) {
    console.error('Error fetching meta forms:', error)
    return { data: [], error: error.message }
  }

  return { data, error: null }
}

export async function addMetaForm(form_id: string, name: string = '') {
  const no = await refused('meta', 'edit')
  if (no) return { error: no }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('meta_forms')
    .insert([{ form_id, name }])
    .select()

  if (error) {
    return { error: error.message }
  }
  return { success: true, data }
}

export async function deleteMetaForm(id: string) {
  const no = await refused('meta', 'edit')
  if (no) return { error: no }
  const supabase = await createClient()
  const { error } = await supabase
    .from('meta_forms')
    .delete()
    .eq('id', id)

  if (error) {
    return { error: error.message }
  }
  return { success: true }
}

export async function updateMetaFormName(id: string, name: string) {
  const no = await refused('meta', 'edit')
  if (no) return { error: no }
  const supabase = await createClient()
  const { error } = await supabase
    .from('meta_forms')
    .update({ name })
    .eq('id', id)

  if (error) {
    return { error: error.message }
  }
  return { success: true }
}
