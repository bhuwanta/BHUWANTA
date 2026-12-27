import { NextResponse } from 'next/server'
import { finishRecording, noRecording, reportDriveProblem } from '@/lib/calls/server'
import { isUuid, phoneFromRequest, phoneRefused, readJson } from '@/lib/calls/phone'

export const dynamic = 'force-dynamic'

/** Upload done (checked against Drive), or there was no recording to send. 409 = not in Drive yet. */
export async function POST(request: Request) {
  const phone = await phoneFromRequest(request)
  if (!phone) return phoneRefused()
  const { callId, none } = await readJson(request)
  if (!isUuid(callId)) return NextResponse.json({ error: 'invalid' }, { status: 400 })
  if (none === 'missing' || none === 'needs_check') {
    await noRecording(phone.id, callId, none)
    return NextResponse.json({ ok: true })
  }
  try {
    return (await finishRecording(phone.id, callId)) ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'incomplete' }, { status: 409 })
  } catch (e) {
    await reportDriveProblem(e)
    return NextResponse.json({ error: 'try_later' }, { status: 503 })
  }
}
