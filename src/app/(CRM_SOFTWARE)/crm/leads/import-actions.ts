'use server'

import { createClient, createServiceClient } from '@/lib/supabase/server'
import { requireCrmAction, type CrmStaff } from '@/lib/auth/permissions'
import { checkImportRow, leadIdentity, IMPORT_BATCH_ROWS, IMPORT_MAX_ROWS, type ImportLead, type ImportRow } from '@/lib/leads-import'

// Importing leads from a file. Same people as Add Lead: Leads → Edit Access, and not limited to their own leads.

const NO = 'You do not have permission to import leads.'

async function importer(): Promise<CrmStaff | null> {
  try {
    const staff = await requireCrmAction('leads', 'edit')
    return staff.ownLeadsOnly ? null : staff
  } catch { return null }
}

/** Which of these people are already in the CRM. Numbers were saved in many formats over time, so they are compared whole, not as text. */
async function inCrm(wanted: Set<string>): Promise<Set<string>> {
  const db = createServiceClient()
  const found = new Set<string>()
  let after = ''
  for (;;) {
    let query = db.from('leads').select('id, phone, email').order('id').limit(1000)
    if (after) query = query.gt('id', after)
    const { data, error } = await query
    if (error) throw new Error(error.message)
    for (const lead of data || []) {
      for (const who of [leadIdentity({ phone: lead.phone }), leadIdentity({ email: lead.email })]) if (who && wanted.has(who)) found.add(who)
    }
    if (!data || data.length < 1000) return found
    after = data[data.length - 1].id
  }
}

/** For the check before importing: the phone numbers or emails that already have a lead. */
export async function findExistingLeads(identities: string[]): Promise<{ ok: true; existing: string[] } | { ok: false; error: string }> {
  if (!(await importer())) return { ok: false, error: NO }
  if (!Array.isArray(identities) || identities.length > IMPORT_MAX_ROWS || !identities.every((i) => typeof i === 'string')) return { ok: false, error: 'Something was not right with the file. Please try again.' }
  try { return { ok: true, existing: [...await inCrm(new Set(identities))] } }
  catch (e) {
    console.error('Checking leads before import failed:', e)
    return { ok: false, error: 'Could not check which leads are already in the CRM. Please try again.' }
  }
}

/** Saves one group of leads. People already in the CRM are skipped, so importing the same file again is safe. */
export async function importLeads(rows: ImportLead[], defaultSource: string): Promise<{ ok: true; added: number; skipped: number } | { ok: false; error: string }> {
  const staff = await importer()
  if (!staff) return { ok: false, error: NO }
  if (!Array.isArray(rows) || !rows.length || rows.length > IMPORT_BATCH_ROWS) return { ok: false, error: 'Something was not right with the file. Please try again.' }
  try {
    const db = createServiceClient()
    const [{ data: statuses, error: statusError }, { data: source }] = await Promise.all([
      db.from('lead_statuses').select('key, name'),
      db.from('lead_sources').select('name').eq('name', String(defaultSource)).maybeSingle(),
    ])
    if (statusError) throw new Error(statusError.message)

    const leads = new Map<string, ImportLead>()
    for (const row of rows) {
      const { lead } = checkImportRow((row && typeof row === 'object' ? row : {}) as ImportRow, statuses || [])
      const who = lead && leadIdentity(lead)
      if (lead && who && !leads.has(who)) leads.set(who, lead)
    }
    for (const who of await inCrm(new Set(leads.keys()))) leads.delete(who)

    const now = new Date().toISOString()
    const insert = [...leads.values()].map((l) => ({
      name: l.name, email: l.email, phone: l.phone || null, message: l.notes,
      source_page: l.source || source?.name || 'Unassigned',
      status: l.status, location: l.location || null, project: l.project || null,
      enquiry_type: l.enquiry_type || null, property_interest: l.property_interest || null, downloaded_item: l.downloaded_item || null,
      // The database gives a lead to the agent named here, and only the Super Admin gives leads to agents
      referred_by: (staff.isSuperAdmin && l.referred_by) || null,
      created_at: l.date || now,
    }))
    if (insert.length) {
      const { error } = await (await createClient()).from('leads').insert(insert)
      if (error) throw new Error(error.message)
    }
    return { ok: true, added: insert.length, skipped: rows.length - insert.length }
  } catch (e) {
    console.error('Importing leads failed:', e)
    return { ok: false, error: 'Could not save the leads.' }
  }
}
