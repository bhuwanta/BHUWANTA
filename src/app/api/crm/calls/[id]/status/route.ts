import { NextResponse } from 'next/server'
import { requireCrmAction } from '@/lib/auth/permissions'
import { createServiceClient } from '@/lib/supabase/server'
import { CALL_VIEW_COLUMNS, toCallView } from '@/lib/calls/shared'
import { expireRequests } from '@/lib/calls/server'
import { isUuid } from '@/lib/calls/phone'

export const dynamic = 'force-dynamic'

/** Live state of one call, for the call popup. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  let staff
  try { staff = await requireCrmAction('leads', 'edit') } catch { return NextResponse.json({ error: 'Not authorized.' }, { status: 401 }) }
  const { id } = await context.params
  if (!isUuid(id)) return NextResponse.json({ error: 'Not found.' }, { status: 404 })
  const db = createServiceClient()
  await expireRequests(db, { callId: id })
  const { data } = await db.from('lead_calls').select(CALL_VIEW_COLUMNS).eq('id', id).maybeSingle()
  if (!data || (staff.ownLeadsOnly && data.user_id !== staff.id)) return NextResponse.json({ error: 'Not found.' }, { status: 404 })
  return NextResponse.json(toCallView(data), { headers: { 'Cache-Control': 'no-store' } })
}
