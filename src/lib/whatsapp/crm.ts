import { createHash } from 'node:crypto'
import { whatsappSourceHint } from '@/lib/lead-attribution'
import { canonicalPhoneNumber } from '@/lib/phone-input'
import { COLLABORATE_COUNTY } from '@/data/collaborateCounty'
import { createClient } from '@supabase/supabase-js'

// We use the service role key to bypass RLS for webhook operations
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!

const supabase = createClient(supabaseUrl, supabaseServiceKey)
const botSource = 'WhatsApp Bot'
const botSourceWithHint = 'WhatsApp Bot | Google Ads (website message hint)'

async function findLatestLeadByPhone(canonicalPhone: string) {
  const candidateLimit = 500
  const candidatePattern = `%${canonicalPhone.replace(/\D/g, '').slice(-10).split('').join('%')}%`
  const { data: candidates, error } = await supabase
    .from('leads')
    .select('id, phone, name, bot_interactions_count')
    .ilike('phone', candidatePattern)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(candidateLimit + 1)

  if (error) throw error
  if ((candidates?.length || 0) > candidateLimit) {
    throw new Error('Too many phone matches to identify the WhatsApp lead safely')
  }

  // The search only finds candidates. Full country-aware equality selects a lead.
  return candidates?.find(lead => canonicalPhoneNumber(lead.phone || '') === canonicalPhone) || null
}

export async function upsertWhatsAppLead(phone: string, name: string, incomingMessage = '') {
  try {
    const canonicalPhone = canonicalPhoneNumber(phone)
    if (!canonicalPhone) return null

    // Reuse formatted historical enquiries and choose the latest exact identity.
    const existingLead = await findLatestLeadByPhone(canonicalPhone)

    if (existingLead) {
      // The WhatsApp dashboard sorts by updated_at. Sales reports use created_at
      // and the original message contains the enquiry and its ad attribution.
      // recordIncomingWhatsApp keeps each follow-up in the activity timeline.
      const updatePayload: Record<string, string | number> = {
        bot_interactions_count: (existingLead.bot_interactions_count || 1) + 1,
        updated_at: new Date().toISOString(),
      }

      const savedName = existingLead.name?.trim()
      const profileName = typeof name === 'string' ? name.trim() : ''
      if ((!savedName || savedName === 'WhatsApp User') && profileName && profileName !== 'WhatsApp User') {
        updatePayload.name = profileName
      }

      const { error } = await supabase
        .from('leads')
        .update(updatePayload)
        .eq('id', existingLead.id)
      if (error) {
        // A failed activity counter must not prevent a buyer's callback request.
        console.error('Could not refresh WhatsApp lead activity')
        return existingLead
      }

      // Lead already exists, return updated record
      return { ...existingLead, ...updatePayload }
    }

    // Create new lead — email and message are NOT NULL in the DB
    const { data: newLead, error } = await supabase
      .from('leads')
      .insert({
        name,
        phone: canonicalPhone,
        email: `${phone}@whatsapp.lead`,
        message: 'Unverified WhatsApp contact — buying interest has not been confirmed.',
        source_page: whatsappSourceHint(incomingMessage) ? botSourceWithHint : botSource,
        status: 'new'
      })
      .select()
      .single()

    if (error) throw error
    return newLead

  } catch (error) {
    console.error('Error in upsertWhatsAppLead:', error)
    return null
  }
}

// Only after a verified project prefill or callback. Keep the first project on
// the lead, preserve sales edits, and never turn interest into a conversion.
export async function recordShabadInterest(leadId: string, directEnquiry: boolean) {
  try {
    const project = COLLABORATE_COUNTY.sanityName
    const update = supabase.from('leads')
      .update({ project, location: COLLABORATE_COUNTY.locality })
      .eq('id', leadId)
      .in('source_page', [botSource, botSourceWithHint])
      .is('project', null)
      .is('location', null)
    const results = await Promise.all([
      update,
      ...(directEnquiry ? [supabase.from('lead_activities').insert({
        lead_id: leadId, activity_type: 'Project Enquiry', details: project,
      })] : []),
    ])
    if (results.some(result => result.error)) console.error('Could not save all Shabad enquiry context')
  } catch {
    // Reporting failures must not prevent the menu or an authorised callback.
    console.error('Could not save Shabad enquiry context')
  }
}

/**
 * The first project someone picks in the bot, shown on the lead. Fills only what is empty, so
 * nothing the sales team typed is replaced. Names match the Add/Edit Lead dropdowns.
 */
export async function recordProjectChoice(leadId: string, project: string, area?: string | null) {
  try {
    const { data: lead, error } = await supabase.from('leads').select('project, location, source_page').eq('id', leadId).maybeSingle()
    if (error) throw error
    if (!lead || ![botSource, botSourceWithHint].includes(lead.source_page)) return
    const empty = {
      ...(lead.project?.trim() ? {} : { project }),
      ...(lead.location?.trim() || !area?.trim() ? {} : { location: area }),
    }
    if (!Object.keys(empty).length) return
    const { error: saveError } = await supabase.from('leads').update(empty).eq('id', leadId)
    if (saveError) throw saveError
  } catch {
    // The buyer must still get the project menu.
    console.error('Could not save the chosen project on the lead')
  }
}

/** Bulk messages greet people by name ("Hi Ramesh, ..."). The privacy policy says the AI services never get it. */
function withoutName(text: string, name?: string | null) {
  const words = (name ?? '').split(/[^\p{L}\p{M}]+/u).filter(word => word.length > 1)
  return words.reduce((result, word) => result.replace(new RegExp(`(?<![\\p{L}\\p{M}])${word}(?![\\p{L}\\p{M}])`, 'giu'), '[name]'), text)
}

/** What we know about a lead besides who they are. Missing details never stop a reply. */
export async function getLeadContext(leadId: string, withLastMessage = false): Promise<{ project?: string; referredBy?: string; lastMessageFromUs?: string }> {
  try {
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
    const [lead, last] = await Promise.all([
      supabase.from('leads').select('name, project, referred_by').eq('id', leadId).maybeSingle(),
      withLastMessage
        ? supabase.from('lead_activities').select('details').eq('lead_id', leadId).eq('activity_type', 'Outgoing WhatsApp Message')
          .gte('created_at', weekAgo).order('created_at', { ascending: false }).limit(1).maybeSingle()
        : null,
    ])
    return {
      project: lead.data?.project?.trim() || undefined,
      referredBy: lead.data?.referred_by?.trim() || undefined,
      lastMessageFromUs: withoutName(last?.data?.details ?? '', lead.data?.name) || undefined,
    }
  } catch {
    console.error('Could not read the lead for the WhatsApp bot')
    return {}
  }
}

export async function logLeadActivity(phone: string, action: string, details: string) {
  try {
    const canonicalPhone = canonicalPhoneNumber(phone)
    if (!canonicalPhone) return
    const lead = await findLatestLeadByPhone(canonicalPhone)

    if (lead) {
      await supabase
        .from('lead_activities')
        .insert({
          lead_id: lead.id,
          activity_type: action,
          details: details
        })
    }
  } catch (error) {
    console.error('Error in logLeadActivity:', error)
  }
}

/** Preserve evidence once per provider message; do not qualify the contact. */
export async function recordIncomingWhatsApp(leadId: string, messageId: string, details: string, activityType = 'Incoming WhatsApp message'): Promise<boolean> {
  const hash = createHash('sha256').update(`whatsapp:${messageId}`).digest('hex')
  const id = `${hash.slice(0,8)}-${hash.slice(8,12)}-5${hash.slice(13,16)}-a${hash.slice(17,20)}-${hash.slice(20,32)}`
  const { error } = await supabase.from('lead_activities').insert({
    id, lead_id: leadId, activity_type: activityType, details
  })
  // Provider retries must not create another copy of the evidence.
  if (error && error.code === '23505') return false
  if (error) throw new Error('Could not preserve incoming WhatsApp evidence')
  return true
}

/**
 * A notice from WhatsApp itself (the person changed number or account). Kept on a lead we already have;
 * it never creates a lead. Its own activity type keeps it from opening the free 24-hour reply window.
 */
export async function recordWhatsAppNotice(phone: string, messageId: string, details: string): Promise<void> {
  const canonicalPhone = canonicalPhoneNumber(phone)
  const lead = canonicalPhone ? await findLatestLeadByPhone(canonicalPhone) : null
  if (lead) await recordIncomingWhatsApp(lead.id, messageId, details, 'WhatsApp Notice')
}
