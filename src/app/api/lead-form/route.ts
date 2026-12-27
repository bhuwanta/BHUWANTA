import { NextRequest, NextResponse } from 'next/server'
import { AGENT_LEAD_SOURCE, checkAgentLead } from '@/lib/agent-lead'
import { getLeadProjects, type LeadProject } from '@/lib/lead-projects'
import { agentLeadRateLimiter } from '@/lib/redis'
import { createServiceClient } from '@/lib/supabase/server'

const TRY_AGAIN = 'The lead was not saved. Check your internet and try again.'

/** Saves a lead sent from leads.bhuwanta.com. No emails: the agent filled it in, not the customer. */
export async function POST(request: NextRequest) {
  try {
    if (agentLeadRateLimiter) {
      const ip = (request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'unknown').split(',')[0].trim()
      const { success } = await agentLeadRateLimiter.limit(ip)
      if (!success) return NextResponse.json({ error: 'Too many leads sent from this connection. Please try again in an hour.' }, { status: 429 })
    }

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') return NextResponse.json({ error: TRY_AGAIN }, { status: 400 })
    // Hidden field that people never see; only bots fill it.
    if (body.leaveEmpty) return NextResponse.json({ error: TRY_AGAIN }, { status: 400 })

    const { lead, errors } = checkAgentLead(body)
    if (!lead) return NextResponse.json({ error: 'Please check the marked fields.', errors }, { status: 400 })

    const db = createServiceClient()

    // Only names from Modules → Agent Names; one may have been removed while the form was open.
    const { data: agent, error: agentError } = await db.from('lead_agents').select('id').eq('name', lead.agent).is('removed_at', null).limit(1)
    if (agentError) throw agentError
    if (!agent?.length) {
      return NextResponse.json({ error: 'Please check the marked fields.', errors: { agent: 'This name is no longer in the list. Refresh the page and choose again.' } }, { status: 400 })
    }

    // The project is optional. If the list can't be read, the lead is still saved with the name as sent.
    let project: LeadProject | null = null
    if (lead.project) {
      const projects = await getLeadProjects().catch((e) => { console.error('Agent lead form: could not check the project', e); return null })
      project = projects ? projects.find((p) => p.name === lead.project) ?? null : { name: lead.project, location: '' }
      if (!project) {
        return NextResponse.json({ error: 'Please check the marked fields.', errors: { project: 'This project is no longer in the list. Refresh the page and choose again.' } }, { status: 400 })
      }
    }

    // On a weak signal the save can succeed while the reply is lost, and the agent presses Save again.
    // The very same details within 10 minutes are that retry, not a second lead.
    const sameDetails = db.from('leads').select('id')
      .eq('source_page', AGENT_LEAD_SOURCE).eq('phone', lead.phone).eq('name', lead.name)
      .eq('email', lead.email).eq('referred_by', lead.agent).eq('message', lead.notes)
      .gte('created_at', new Date(Date.now() - 10 * 60_000).toISOString())
    const { data: same } = await (project ? sameDetails.eq('project', project.name) : sameDetails.is('project', null)).limit(1)
    if (same?.length) return NextResponse.json({ success: true })

    const { error } = await db.from('leads').insert({
      name: lead.name,
      phone: lead.phone,
      email: lead.email,
      message: lead.notes,
      project: project?.name || null,
      location: project?.location || null,
      referred_by: lead.agent,
      source_page: AGENT_LEAD_SOURCE,
      enquiry_type: AGENT_LEAD_SOURCE,
      status: 'new',
    })
    if (error) throw error
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Agent lead form error:', error)
    return NextResponse.json({ error: TRY_AGAIN }, { status: 500 })
  }
}
