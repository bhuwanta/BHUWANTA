import { NextResponse } from 'next/server'
import { startCall } from '@/app/(CRM_SOFTWARE)/crm/leads/call-actions'
import { readJson } from '@/lib/calls/phone'

export const dynamic = 'force-dynamic'

/**
 * The Call button. A route, not a Server Action: the browser runs actions one after another, so a
 * call would wait for whatever the page is still loading. startCall checks who is asking.
 */
export async function POST(request: Request) {
  const from = request.headers.get('sec-fetch-site')
  if (from && from !== 'same-origin') return NextResponse.json({ ok: false, error: 'Not allowed.' }, { status: 403 })
  const { leadId, callAnyway } = await readJson(request)
  return NextResponse.json(await startCall(String(leadId || ''), callAnyway === true))
}
