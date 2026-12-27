import { NextResponse } from 'next/server'
import { claimCall } from '@/lib/calls/server'
import { isUuid, phoneFromRequest, phoneRefused, readJson } from '@/lib/calls/phone'

export const dynamic = 'force-dynamic'

/** The phone asks for the number to dial. 410 = too late or already taken: it must not dial. */
export async function POST(request: Request) {
  const phone = await phoneFromRequest(request)
  if (!phone) return phoneRefused()
  const { callId } = await readJson(request)
  const call = isUuid(callId) ? await claimCall(phone.id, callId) : null
  return call ? NextResponse.json(call) : NextResponse.json({ error: 'gone' }, { status: 410 })
}
