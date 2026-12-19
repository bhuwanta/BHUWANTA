'use server'

import { requireCrmAction } from '@/lib/auth/permissions'
import { client } from '@/lib/sanity'

/** Active projects with their area (Sanity category), for the Add/Edit Lead form's Location and Project dropdowns. */
export async function getLeadFormOptions(): Promise<{ locations: string[]; projects: { name: string; location: string }[] }> {
  await requireCrmAction()
  try {
    const rows: { name?: string; area?: string }[] = await client.fetch(`
      *[_type == "projects"][0].projectEntries[coalesce(isActive, true)] { name, "area": category->title }
    `)
    const projects = (rows || []).filter((r) => r?.name).map((r) => ({ name: String(r.name), location: String(r.area || '') }))
    const locations = Array.from(new Set(projects.map((p) => p.location).filter(Boolean))).sort()
    return { locations, projects }
  } catch {
    return { locations: [], projects: [] }
  }
}
