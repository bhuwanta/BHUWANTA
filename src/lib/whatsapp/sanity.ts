import { client } from '@/lib/sanity'

export interface BotProject {
  name: string
  location?: string | null
  /** The Sanity category, e.g. "Mumbai Highway" */
  area?: string | null
  brochureUrl?: string | null
  layoutUrl?: string | null
  googleMapsUrl?: string | null
}

/** Every active project, in Sanity's order. */
export async function getActiveProjects(): Promise<BotProject[]> {
  const projects = await client.fetch(`
    *[_type == "projects"][0].projectEntries[coalesce(isActive, true) && defined(name)] {
      name,
      location,
      "area": category->title,
      "brochureUrl": brochure[0].asset->url,
      "layoutUrl": layoutPdf[0].asset->url,
      googleMapsUrl
    }
  `)
  return projects || []
}

export async function getProjectDetails(projectName: string) {
  const query = `
    *[_type == "projects"][0].projectEntries[coalesce(isActive, true) && name == $projectName][0] {
      name,
      location,
      "brochureUrl": brochure[0].asset->url,
      "layoutUrl": layoutPdf[0].asset->url,
      googleMapsUrl
    }
  `
  const project = await client.fetch(query, { projectName })
  return project
}
