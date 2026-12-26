import { NextRequest, NextResponse } from 'next/server'
import { requireCrmAction } from '@/lib/auth/permissions'
import { BRANDING_MAX_BYTES, BRANDING_MAX_REQUEST_BYTES } from '@/lib/branding-types'
import { deleteAllBrandingLogos, saveBrandingLogoBundle } from '@/lib/branding-server'

export const dynamic = 'force-dynamic'

/** Super Admin only: validates, crops/generates full icon bundle, purges ALL old logos in Supabase Storage. */
export async function POST(request: NextRequest) {
  try {
    await requireCrmAction('super_admin')
  } catch {
    return NextResponse.json({ success: false, error: 'Only the Super Admin can change the company logo.' }, { status: 403 })
  }

  try {
    const contentLength = Number(request.headers.get('content-length') || 0)
    if (contentLength > BRANDING_MAX_REQUEST_BYTES) {
      return NextResponse.json(
        { success: false, error: 'Upload payload is too large. Please choose an image under 5 MB.' },
        { status: 413 }
      )
    }

    const formData = await request.formData()
    const file = formData.get('file')
    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json({ success: false, error: 'No image was selected.' }, { status: 400 })
    }
    if (file.size > BRANDING_MAX_BYTES) {
      return NextResponse.json({ success: false, error: 'The image is over 5 MB.' }, { status: 400 })
    }

    const sourceField = formData.get('source')
    let sourceImage: Buffer | null = null
    if (sourceField instanceof File && sourceField.size > 0) {
      if (sourceField.size > BRANDING_MAX_BYTES) {
        return NextResponse.json({ success: false, error: 'The source image is over 5 MB.' }, { status: 400 })
      }
      sourceImage = Buffer.from(await sourceField.arrayBuffer())
    }

    const cropRaw = formData.get('crop')
    let cropInput: unknown = {}
    if (typeof cropRaw === 'string' && cropRaw.trim()) {
      try {
        cropInput = JSON.parse(cropRaw)
      } catch {
        return NextResponse.json({ success: false, error: 'Invalid crop settings.' }, { status: 400 })
      }
    }

    const croppedPng = Buffer.from(await file.arrayBuffer())
    const useExistingSource = formData.get('useExistingSource') === 'true'

    const { branding, assets, deletedOldCount } = await saveBrandingLogoBundle({
      croppedPng,
      sourceImage,
      useExistingSource,
      cropInput,
    })

    return NextResponse.json({
      success: true,
      branding,
      sourceUrl: assets.sourceUrl || '',
      crop: assets.crop,
      deletedOldCount,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to upload company logo.'
    console.error('Branding logo upload failed:', err)
    return NextResponse.json({ success: false, error: message }, { status: 400 })
  }
}

/** Super Admin only: removes active logo settings and deletes ALL objects inside `crm-branding`. */
export async function DELETE() {
  try {
    await requireCrmAction('super_admin')
  } catch {
    return NextResponse.json({ success: false, error: 'Only the Super Admin can remove the company logo.' }, { status: 403 })
  }

  try {
    const { deletedCount } = await deleteAllBrandingLogos()
    return NextResponse.json({ success: true, deletedCount })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to remove company logo.'
    console.error('Branding logo removal failed:', err)
    return NextResponse.json({ success: false, error: message }, { status: 500 })
  }
}
