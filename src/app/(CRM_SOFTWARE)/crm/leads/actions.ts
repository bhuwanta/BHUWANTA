'use server'

import { createClient, createServiceClient } from '@/lib/supabase/server'
import { canonicalPhoneNumber } from '@/lib/phone-input'
import { revalidatePath } from 'next/cache'
import { requireCrmAction } from '@/lib/auth/permissions'
import { FOLLOW_UP_ACTIVITY, activityLabel, validateFollowUp, type FollowUpInput } from '@/lib/lead-follow-up'

export async function getLeads(
  page: number = 1, 
  limit: number = 50,
  filters?: {
    searchQuery?: string,
    sources?: string[],
    status?: string,
    statuses?: string[],
    startDate?: string,
    endDate?: string,
    sortField?: string,
    sortOrder?: 'asc' | 'desc'
  }
) {
  const supabase = await createClient()
  const from = (page - 1) * limit
  const to = from + limit - 1

  let query = supabase
    .from('leads')
    .select('*', { count: 'exact' })

  // Apply Search (Sanitized against PostgREST expression delimiters ,()" to prevent HTTP 400 crashes)
  if (filters?.searchQuery) {
    const cleanSearch = filters.searchQuery.replace(/[,()"]/g, ' ').replace(/\s+/g, ' ').trim();
    if (cleanSearch) {
      const q = `%${cleanSearch}%`;
      query = query.or(`name.ilike.${q},email.ilike.${q},phone.ilike.${q},project.ilike.${q}`);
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
    if (orParts.length) query = query.or(orParts.join(','))
  }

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
  const sortField = filters?.sortField || 'created_at';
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

export async function createLead(formData: FormData) {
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

  if (!name || !email) {
    return { error: 'Name and Email are required' }
  }

  const { data, error } = await supabase
    .from('leads')
    .insert([{
      name,
      email,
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

  revalidatePath('/crm/leads')
  return { success: true, data }
}

export async function updateLead(id: string, formData: FormData) {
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

  if (!name || !email) {
    return { error: 'Name and Email are required' }
  }

  const { data, error } = await supabase
    .from('leads')
    .update({
      name,
      email,
      phone: phone || null,
      message: message || '',
      property_interest: property_interest || null,
      source_page: source_page || 'contact',
      status: status || 'new',
      location: location || null,
      project: project || null,
      enquiry_type: enquiry_type || null,
      downloaded_item: downloaded_item || null,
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
  const supabase = await createClient()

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
        .filter(lead => canonicalPhoneNumber(lead.phone || '') === canonicalPhone)
        .map(lead => lead.id),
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

// ---------------------------------------------------------------------------
// Follow ups: separate from status. One pending follow up per lead
// (leads.follow_up_at + follow_up_note); every change is logged in lead_activities.
// ---------------------------------------------------------------------------

export type FollowUpState = { follow_up_at: string | null; follow_up_note: string | null }
type FollowUpActionResult = ({ success: true } & FollowUpState) | { success: false; error: string }

export interface FollowUpLogEntry {
  id: string
  type: string
  label: string
  /** When this entry was logged */
  at: string
  /** The follow-up time this entry is about */
  dueAt: string | null
  /** The earlier time, when a follow up was moved */
  previousDueAt: string | null
  note: string | null
  by: string | null
}

const FU_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const istLabel = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true }) : ''

async function fuActorName(db: ReturnType<typeof createServiceClient>, staff: { id: string; email: string }): Promise<string> {
  const { data } = await db.from('profiles').select('name, email').eq('id', staff.id).maybeSingle()
  return String(data?.name || '').trim() || data?.email || staff.email || 'Unknown user'
}

async function logFollowUp(db: ReturnType<typeof createServiceClient>, leadId: string, type: string, description: string, metadata: Record<string, unknown>) {
  const { error } = await db.from('lead_activities').insert({
    lead_id: leadId, activity_type: type, details: description, description, metadata, created_at: new Date().toISOString(),
  })
  if (error) console.error('Follow-up history log failed:', error.message)
}

function revalidateFollowUpViews() {
  revalidatePath('/crm/leads')
  revalidatePath('/crm')
}

/** Schedule a follow up, or change the pending one. Times in the past are rejected. */
export async function scheduleFollowUp(leadId: string, input: FollowUpInput): Promise<FollowUpActionResult> {
  let staff
  try { staff = await requireCrmAction('leads', 'edit') } catch { return { success: false, error: 'Not authorized.' } }
  if (!FU_UUID_RE.test(String(leadId || ''))) return { success: false, error: 'Invalid lead.' }
  const valid = validateFollowUp(input)
  if (!valid.ok) return { success: false, error: valid.error }

  const db = createServiceClient()
  const { data: lead, error: fetchErr } = await db.from('leads').select('id, follow_up_at, follow_up_note').eq('id', leadId).maybeSingle()
  if (fetchErr || !lead) return { success: false, error: fetchErr?.message || 'Lead not found.' }

  const { error: updErr } = await db.from('leads')
    .update({ follow_up_at: valid.iso, follow_up_note: valid.note, updated_at: new Date().toISOString() }).eq('id', leadId)
  if (updErr) return { success: false, error: updErr.message }

  const by = await fuActorName(db, staff)
  const changed = Boolean(lead.follow_up_at)
  await logFollowUp(db, leadId,
    changed ? FOLLOW_UP_ACTIVITY.changed : FOLLOW_UP_ACTIVITY.scheduled,
    changed
      ? `Follow up moved to ${istLabel(valid.iso)} (was ${istLabel(lead.follow_up_at)}): ${valid.note} · by ${by}`
      : `Follow up for ${istLabel(valid.iso)}: ${valid.note} · by ${by}`,
    { follow_up_at: valid.iso, note: valid.note, by_id: staff.id, by_name: by,
      ...(changed ? { previous_at: lead.follow_up_at, previous_note: lead.follow_up_note } : {}) })

  revalidateFollowUpViews()
  return { success: true, follow_up_at: valid.iso, follow_up_note: valid.note }
}

/** Close the pending follow up: 'done' (it happened) or 'removed' (cancelled). */
async function closeFollowUp(leadId: string, outcome: 'done' | 'removed'): Promise<FollowUpActionResult> {
  let staff
  try { staff = await requireCrmAction('leads', 'edit') } catch { return { success: false, error: 'Not authorized.' } }
  if (!FU_UUID_RE.test(String(leadId || ''))) return { success: false, error: 'Invalid lead.' }

  const db = createServiceClient()
  const { data: lead, error: fetchErr } = await db.from('leads').select('id, follow_up_at, follow_up_note').eq('id', leadId).maybeSingle()
  if (fetchErr || !lead) return { success: false, error: fetchErr?.message || 'Lead not found.' }
  if (!lead.follow_up_at) return { success: false, error: 'This lead has no pending follow up.' }

  const { error: updErr } = await db.from('leads')
    .update({ follow_up_at: null, follow_up_note: null, updated_at: new Date().toISOString() }).eq('id', leadId)
  if (updErr) return { success: false, error: updErr.message }

  const by = await fuActorName(db, staff)
  await logFollowUp(db, leadId,
    outcome === 'done' ? FOLLOW_UP_ACTIVITY.done : FOLLOW_UP_ACTIVITY.removed,
    `${outcome === 'done' ? 'Follow up done' : 'Follow up removed'} (was due ${istLabel(lead.follow_up_at)})${lead.follow_up_note ? `: ${lead.follow_up_note}` : ''} · by ${by}`,
    { follow_up_at: lead.follow_up_at, note: lead.follow_up_note, by_id: staff.id, by_name: by })

  revalidateFollowUpViews()
  return { success: true, follow_up_at: null, follow_up_note: null }
}

export async function completeFollowUp(leadId: string) { return closeFollowUp(leadId, 'done') }
export async function removeFollowUp(leadId: string) { return closeFollowUp(leadId, 'removed') }

/** Follow-up history for one lead, newest first. */
export async function getFollowUpHistory(leadId: string): Promise<{ data: FollowUpLogEntry[]; error?: string }> {
  try { await requireCrmAction('leads', 'view') } catch { return { data: [], error: 'Not authorized.' } }
  if (!FU_UUID_RE.test(String(leadId || ''))) return { data: [], error: 'Invalid lead.' }

  const { data, error } = await createServiceClient().from('lead_activities')
    .select('id, activity_type, metadata, created_at')
    .eq('lead_id', leadId)
    .in('activity_type', Object.values(FOLLOW_UP_ACTIVITY))
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) return { data: [], error: 'Could not load the follow-up history.' }

  return {
    data: (data || []).map((a: any) => {
      const m = a.metadata && typeof a.metadata === 'object' ? a.metadata : {}
      return {
        id: String(a.id), type: a.activity_type, label: activityLabel(a.activity_type), at: a.created_at,
        dueAt: m.follow_up_at || null, previousDueAt: m.previous_at || null, note: m.note || null, by: m.by_name || null,
      }
    }),
  }
}
