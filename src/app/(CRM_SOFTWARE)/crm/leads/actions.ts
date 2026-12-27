'use server'

import { createClient, createServiceClient } from '@/lib/supabase/server'
import { canonicalPhoneNumber } from '@/lib/phone-input'
import { revalidatePath } from 'next/cache'
import { requireCrmAction, type CrmStaff } from '@/lib/auth/permissions'
import { canSeeLead } from '@/lib/auth/lead-access'

/** The reason this person may not do it, or null when they may. */
async function refused(module: string, level: 'view' | 'edit' = 'view'): Promise<string | null> {
  try { await requireCrmAction(module, level); return null }
  catch { return 'You do not have permission to do this.' }
}

/** Lead details belong to people who see every lead. Someone limited to their own leads calls and changes the status only. */
async function detailsEditor(): Promise<{ staff: CrmStaff; no?: undefined } | { staff?: undefined; no: string }> {
  try {
    const staff = await requireCrmAction('leads', 'edit')
    return staff.ownLeadsOnly ? { no: 'You can call and update the status of your leads, but not change their details.' } : { staff }
  } catch { return { no: 'You do not have permission to do this.' } }
}

export async function getLeads(
  page: number = 1, 
  limit: number = 50,
  filters?: {
    searchQuery?: string,
    sources?: string[],
    agent?: string,
    /** A login's id, or 'none' for leads nobody has been given */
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
    .select(!filters?.assignee ? '*' : filters.assignee === 'none' ? '*, lead_assignments(user_id)' : '*, lead_assignments!inner(user_id)', { count: 'exact' })

  // Apply who the lead is assigned to
  if (filters?.assignee === 'none') query = query.is('lead_assignments', null)
  else if (filters?.assignee) query = query.eq('lead_assignments.user_id', filters.assignee)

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
    // Selected keys → match terms from the managed Lead Sources list (Modules → Lead Sources).
    // Meta also matches facebook/instagram; Unassigned = no source, 'contact' or 'Unassigned'.
    const { data: srcRows } = await createServiceClient().from('lead_sources').select('key, match_terms').in('key', filters.sources)
    const terms: string[] = []
    const orParts: string[] = []
    const known = new Set<string>()
    ;(srcRows || []).forEach((r: any) => { known.add(r.key); (r.match_terms || []).forEach((t: string) => terms.push(t)) })
    filters.sources.forEach(k => { if (!known.has(k)) terms.push(k) })  // fallback: legacy keys
    terms.forEach(t => { const c = t.replace(/[,()*%]/g, ' ').trim(); if (c) orParts.push(`source_page.ilike.%${c}%`) })
    if (filters.sources.includes('unassigned')) orParts.push('source_page.is.null', 'source_page.eq.', 'source_page.ilike.contact')
    // Someone who first came from the website and later wrote on WhatsApp belongs here too.
    if (filters.sources.includes('whatsapp')) orParts.push('whatsapp_at.not.is.null')
    if (orParts.length) query = query.or(orParts.join(','))
  }

  // Apply Agent (the name chosen on the lead form)
  if (filters?.agent) query = query.eq('referred_by', filters.agent)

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
  query = query.order(sortField, { ascending });

  // Apply Pagination
  query = query.range(from, to);

  const { data, error, count } = await query;

  if (error) {
    console.error('Error fetching leads:', error)
    return { data: [], count: 0 }
  }

  return { data, count: count || 0 }
}

/** An agent can be anyone on the list (Modules → Agent Names), or whoever the lead already has. */
async function agentAllowed(name: string, leadId?: string): Promise<boolean> {
  if (!name) return true
  const db = createServiceClient()
  const { data: listed } = await db.from('lead_agents').select('id').eq('name', name).is('removed_at', null).limit(1)
  if (listed?.length) return true
  if (!leadId) return false
  const { data: lead } = await db.from('leads').select('referred_by').eq('id', leadId).maybeSingle()
  return lead?.referred_by === name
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
  // Only the Super Admin gives leads to agents
  const agent = staff.isSuperAdmin ? String(formData.get('agent') || '') : ''
  if (!(await agentAllowed(agent))) return { error: 'That agent is not in the list any more. Refresh the page and choose again.' }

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
      downloaded_item: downloaded_item || null,
      referred_by: agent || null
    }])
    .select()

  if (error) {
    return { error: error.message }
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
  // Only the Super Admin gives leads to agents; for anyone else the lead keeps the agent it has
  const agent = staff.isSuperAdmin ? String(formData.get('agent') || '') : ''
  if (!(await agentAllowed(agent, id))) return { error: 'That agent is not in the list any more. Refresh the page and choose again.' }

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
      ...(staff.isSuperAdmin && formData.has('agent') ? { referred_by: agent || null } : {}),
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
