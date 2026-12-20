import { NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { requireCrmAction } from '@/lib/auth/permissions'
import { createServiceClient } from '@/lib/supabase/server'
import { MEDIA_MAX_BYTES, MEDIA_RULES } from '@/lib/template-format'

export const runtime = 'nodejs'

/** Stores a template header sample (image / video / PDF) in a public bucket and returns its link. WhatsApp fetches this link when the template is sent. */
export async function POST(request: Request) {
  try { await requireCrmAction('modules', 'edit') } catch { return NextResponse.json({ error: 'Not authorized.' }, { status: 403 }) }
  const form = await request.formData().catch(() => null)
  const file = form?.get('file')
  const type = String(form?.get('type') || '') as keyof typeof MEDIA_RULES
  if (!(file instanceof File) || !MEDIA_RULES[type]) return NextResponse.json({ error: 'Choose a file.' }, { status: 400 })
  if (!MEDIA_RULES[type].mimes.includes(file.type)) return NextResponse.json({ error: `Use a ${MEDIA_RULES[type].label}.` }, { status: 400 })
  if (file.size > MEDIA_MAX_BYTES) return NextResponse.json({ error: `The file must be under ${MEDIA_MAX_BYTES / 1024 / 1024} MB.` }, { status: 400 })
  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/jpeg' ? 'jpg' : file.type === 'video/mp4' ? 'mp4' : 'pdf'
  const path = `${randomUUID()}.${ext}`
  const db = createServiceClient()
  const { error } = await db.storage.from('template-media').upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false })
  if (error) return NextResponse.json({ error: 'Could not store the file.' }, { status: 500 })
  return NextResponse.json({ url: db.storage.from('template-media').getPublicUrl(path).data.publicUrl })
}
