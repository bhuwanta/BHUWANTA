'use server'

import { client } from '@/lib/sanity'
import { verifyCaller } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/auth'

/** Documents tab source: the website's own Sanity content, so the
 * brochures/layouts/certificates staff hand out are exactly the files
 * published on bhuwanta.com — never a second copy that can drift.
 *
 * Areas are Sanity's projectCategory documents (the website's
 * "Sections / Locations"); projects are the entries of the single
 * `projects` page document, each pointing at one category. */

export interface SanityDocumentFile {
  url: string
  filename: string
  size: number | null
}

export interface SanityDocumentGroup {
  key: 'brochure' | 'layout' | 'rera' | 'approval'
  label: string
  files: SanityDocumentFile[]
}

export interface SanityDocProject {
  id: string
  name: string
  areaId: string | null
  location: string | null
  showOnWebsite: boolean
  groups: SanityDocumentGroup[]
}

const QUERY = `{
  "areas": *[_type == "projectCategory"] | order(order asc) { _id, title },
  "projects": *[_type == "projects"][0].projectEntries[] {
    _key, name, location, isActive, approvalCertificateLabel,
    "areaId": category._ref,
    "brochure": brochure[].asset->{ url, originalFilename, size },
    "layout": layoutPdf[].asset->{ url, originalFilename, size },
    "rera": reraCertificate[].asset->{ url, originalFilename, size },
    "approval": hmdaDtcpCertificate[].asset->{ url, originalFilename, size }
  }
}`

type RawAsset = { url?: string; originalFilename?: string; size?: number } | null

// An upload slot added in the Studio but never given a file comes back
// as a null asset — drop those rather than render a dead link.
function toFiles(assets: RawAsset[] | null | undefined): SanityDocumentFile[] {
  return (assets || [])
    .filter((a): a is NonNullable<RawAsset> & { url: string } => !!a?.url)
    .map((a) => ({ url: a.url, filename: a.originalFilename || 'document.pdf', size: a.size ?? null }))
}

export async function getSanityDocumentsAction(): Promise<
  | { success: true; areas: { id: string; name: string }[]; projects: SanityDocProject[] }
  | { success: false; error: string }
> {
  try {
    // Any signed-in, active software user — the same audience that can
    // already open Areas & Projects; these files are public on the
    // website anyway, this only keeps the action off anonymous callers.
    const caller = await verifyCaller()
    if (!caller) return { success: false, error: 'Not authorized.' }

    const data = await client.fetch<{ areas: any[]; projects: any[] | null }>(QUERY, {}, { cache: 'no-store' })

    const areas = (data.areas || []).map((a) => ({ id: a._id as string, name: String(a.title || '').trim() || 'Untitled' }))

    const projects: SanityDocProject[] = (data.projects || []).map((p) => ({
      id: p._key as string,
      name: String(p.name || '').trim() || 'Untitled project',
      areaId: (p.areaId as string) || null,
      location: p.location ? String(p.location).trim() : null,
      // Same default as the website: unset means shown.
      showOnWebsite: p.isActive !== false,
      groups: [
        { key: 'brochure' as const, label: 'Brochures', files: toFiles(p.brochure) },
        { key: 'layout' as const, label: 'Layouts', files: toFiles(p.layout) },
        { key: 'rera' as const, label: 'RERA Certificates', files: toFiles(p.rera) },
        { key: 'approval' as const, label: String(p.approvalCertificateLabel || '').trim() || 'HMDA / DTCP Certificates', files: toFiles(p.approval) },
      ],
    }))

    return { success: true, areas, projects }
  } catch (error: any) {
    console.error('getSanityDocumentsAction error:', error)
    return { success: false, error: error?.message || 'Failed to load documents from Sanity.' }
  }
}
