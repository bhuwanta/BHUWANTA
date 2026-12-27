import { NextResponse } from 'next/server'
import { claimCall } from '@/lib/calls/server'
import { isUuid, phoneFromRequest, phoneRefused, phoneSeen, readJson } from '@/lib/calls/phone'

export const dynamic = 'force-dynamic'

/**
 * The phone asks for the number to dial. 410 = too late or already taken: it must not dial.
 * "Check now" in the CRM uses this too: it signals an id that has no call, so the phone answers and dials nothing.
 */
export async function POST(request: Request) {
  const phone = await phoneFromRequest(request)
  if (!phone) return phoneRefused()
  const { callId } = await readJson(request)
  const [call] = await Promise.all([isUuid(callId) ? claimCall(phone.id, callId) : null, phoneSeen(phone.id)])
  return call ? NextResponse.json(call) : NextResponse.json({ error: 'gone' }, { status: 410 })
}
