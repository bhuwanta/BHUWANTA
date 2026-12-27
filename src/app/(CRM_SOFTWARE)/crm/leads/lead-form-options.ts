'use server'

import { requireCrmAction } from '@/lib/auth/permissions'
import { getLeadProjects } from '@/lib/lead-projects'

/** Active projects with their area (Sanity category), for the Add/Edit Lead form's Location and Project dropdowns. */
export async function getLeadFormOptions(): Promise<{ locations: string[]; projects: { name: string; location: string }[] }> {
  await requireCrmAction()
  try {
    const projects = await getLeadProjects()
    const locations = Array.from(new Set(projects.map((p) => p.location).filter(Boolean))).sort()
    return { locations, projects }
  } catch {
    return { locations: [], projects: [] }
  }
}
