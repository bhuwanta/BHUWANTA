import { NextResponse } from 'next/server'
import { parseReport, reportCall } from '@/lib/calls/server'
import { isUuid, phoneFromRequest, phoneRefused, readJson } from '@/lib/calls/phone'

export const dynamic = 'force-dynamic'

/** Every finished call on a company phone, whoever it was with. Safe to send again. */
export async function POST(request: Request) {
  const phone = await phoneFromRequest(request)
  if (!phone) return phoneRefused()
  const report = parseReport(await readJson(request))
  if (!report || (report.callId && !isUuid(report.callId))) return NextResponse.json({ error: 'invalid' }, { status: 400 })
  const saved = await reportCall(phone, report)
  return saved ? NextResponse.json(saved) : NextResponse.json({ error: 'try_again' }, { status: 500 })
}
