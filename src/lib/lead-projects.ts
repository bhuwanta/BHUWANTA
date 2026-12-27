import { client } from '@/lib/sanity'

export interface LeadProject { name: string; location: string }

/** Active projects with their area (Sanity category), in Sanity's order: the names used on every lead. */
export async function getLeadProjects(): Promise<LeadProject[]> {
  const rows: { name?: string; area?: string }[] = await client.fetch(`
      *[_type == "projects"][0].projectEntries[coalesce(isActive, true)] { name, "area": category->title }
    `)
  return (rows || []).filter((r) => r?.name).map((r) => ({ name: String(r.name), location: String(r.area || '') }))
}
