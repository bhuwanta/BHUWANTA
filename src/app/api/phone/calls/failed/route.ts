import { NextResponse } from 'next/server'
import { failCall } from '@/lib/calls/server'
import { isUuid, phoneFromRequest, phoneRefused, phoneSeen, readJson } from '@/lib/calls/phone'

export const dynamic = 'force-dynamic'

const REASONS = ['busy', 'no_permission', 'could_not_dial'] as const

/** The phone could not make the call, so the laptop can say why. */
export async function POST(request: Request) {
  const phone = await phoneFromRequest(request)
  if (!phone) return phoneRefused()
  const { callId, reason } = await readJson(request)
  if (!isUuid(callId) || !REASONS.includes(reason)) return NextResponse.json({ error: 'invalid' }, { status: 400 })
  await Promise.all([failCall(phone.id, callId, reason), phoneSeen(phone.id)])
  return NextResponse.json({ ok: true })
}
