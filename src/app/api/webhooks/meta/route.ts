import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { fetchLeadData, fetchFormQuestions } from '@/lib/meta'
import { ingestMetaLead } from '@/lib/meta-ingest'
import { LOGIN_ENDED, reportLostLogin } from '@/lib/meta-login-alert'
import { isValidMetaSignature } from '@/lib/meta-signature'

export const dynamic = 'force-dynamic'

/**
 * Meta webhook receiver (real-time Facebook & Instagram Lead Ads), ported from the Mee Sampadha CRM.
 *
 * Pages connected on the CRM's Meta page use their own Page access token. A lead from a page that
 * is not connected there falls back to META_ACCESS_TOKEN, the token the older Meta setup used,
 * so forms that worked before keep working.
 */

export async function GET(request: Request) {
  const url = new URL(request.url)
  const mode = url.searchParams.get('hub.mode')
  const token = url.searchParams.get('hub.verify_token')
  const challenge = url.searchParams.get('hub.challenge')

  // No hardcoded fallback: an unset verify token must never be guessable
  const expectedToken = process.env.META_WEBHOOK_VERIFY_TOKEN
  if (!expectedToken) {
    console.error('[Meta Webhook] META_WEBHOOK_VERIFY_TOKEN is not configured. Rejecting handshake.')
    return new Response('Webhook not configured', { status: 503 })
  }
  if (mode === 'subscribe' && token === expectedToken) {
    return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } })
  }
  console.warn('[Meta Webhook] Verification handshake failed. Token mismatch.')
  return new Response('Forbidden', { status: 403 })
}

export async function POST(request: Request) {
  try {
    // 0. Authenticate the sender: only Meta knows META_APP_SECRET
    const appSecret = process.env.META_APP_SECRET
    if (!appSecret) {
      console.error('[Meta Webhook] META_APP_SECRET is not configured. Rejecting event.')
      return NextResponse.json({ error: 'Webhook not configured' }, { status: 503 })
    }
    const rawBody = await request.text()
    if (!isValidMetaSignature(rawBody, request.headers.get('x-hub-signature-256'), appSecret)) {
      console.warn('[Meta Webhook] Invalid or missing X-Hub-Signature-256. Rejecting event.')
      return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
    }

    const body = JSON.parse(rawBody)
    if (body.object !== 'page') {
      return NextResponse.json({ status: 'ignored', reason: 'Not a page event' }, { status: 200 })
    }

    const db = createServiceClient()
    for (const entry of body.entry || []) {
      const pageId = entry.id
      for (const change of entry.changes || []) {
        if (change.field !== 'leadgen') continue
        const leadgenId = change.value?.leadgen_id
        const formId = change.value?.form_id
        if (!leadgenId) continue

        // 1. The Meta client (connected page) this lead came through
        const { data: integration } = await db
          .from('project_integrations')
          .select('project_id, page_name, access_token, meta_clients(name)')
          .eq('page_id', pageId)
          .maybeSingle()

        const accessToken = integration?.access_token || process.env.META_ACCESS_TOKEN
        if (!accessToken) {
          console.warn(`[Meta Webhook] No token for Facebook Page ${pageId}: connect it on the CRM Meta page.`)
          continue
        }
        const projectName = (integration?.meta_clients as { name?: string } | null)?.name || integration?.page_name || 'Meta Leads'

        // 2. Real question labels for this form, then the lead's answers from Meta
        const questions = await fetchFormQuestions(formId, accessToken)
        const leadRes = await fetchLeadData(leadgenId, accessToken, questions)
        if (!leadRes.success || !leadRes.lead) {
          console.error(`[Meta Webhook] Failed to fetch lead ${leadgenId} from Meta: ${leadRes.error}`)
          // The soonest we can know that this page's login ended: a real lead just could not be read
          if (integration?.access_token && leadRes.errorCode === LOGIN_ENDED) await reportLostLogin(db, integration, leadRes.errorSubcode)
          continue
        }

        // 3. Save (dedupe by lead id; repeat customers get the submission added to their history)
        const result = await ingestMetaLead(db, {
          lead: leadRes.lead,
          formId: formId || leadRes.lead.formId,
          projectId: integration?.project_id || null,
          projectName,
          origin: 'lead',
          questions,
          note: 'real-time webhook',
        })
        if (result.outcome === 'failed') {
          console.error(`[Meta Webhook] Lead ${leadgenId}: database error: ${result.error}`)
          continue
        }
        console.log(`[Meta Webhook] Lead ${leadgenId}: ${result.outcome}`)
        if (formId && result.outcome !== 'skipped') {
          await db.from('meta_forms').update({ last_lead_at: new Date().toISOString() }).eq('form_id', formId)
        }
      }
    }
    return NextResponse.json({ status: 'success' }, { status: 200 })
  } catch (err) {
    console.error('[Meta Webhook] Error processing event:', err)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
