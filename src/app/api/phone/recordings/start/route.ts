import { NextResponse } from 'next/server'
import { reportDriveProblem, startRecording } from '@/lib/calls/server'
import { isUuid, phoneFromRequest, phoneRefused, readJson } from '@/lib/calls/phone'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Hands the phone a one-time link to upload one recording straight to Google Drive. */
export async function POST(request: Request) {
  const phone = await phoneFromRequest(request)
  if (!phone) return phoneRefused()
  const { callId, size, mime } = await readJson(request)
  if (!isUuid(callId)) return NextResponse.json({ error: 'invalid' }, { status: 400 })
  try {
    const out = await startRecording(phone.id, callId, Number(size), String(mime || ''))
    return out ? NextResponse.json(out) : NextResponse.json({ error: 'invalid' }, { status: 400 })
  } catch (e) {
    await reportDriveProblem(e)
    return NextResponse.json({ error: 'try_later' }, { status: 503 })
  }
}
