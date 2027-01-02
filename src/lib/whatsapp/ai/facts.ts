import {
  COLLABORATE_AMENITIES, COLLABORATE_COMMON_SIZES, COLLABORATE_COUNTY as county, COLLABORATE_DISTANCES,
} from '@/data/collaborateCounty'
import { displayProjectName, displayProjectPlace } from '@/lib/project-links'

/**
 * Everything the WhatsApp AI bot is allowed to know. It answers from this text and nothing else,
 * so a fact missing here is a question for the sales team, not something to guess.
 * Prices are left out on purpose (Bhuwanta's decision, 2027-01-02): the company gives them, not the bot.
 */

/** Active projects with the facts the bot may quote. Switching a project off in Sanity removes it here too. */
export const botProjectsQuery = `
  *[_type == "projects"][0].projectEntries[coalesce(isActive, true) && defined(name)] {
    name,
    location,
    "area": category->title,
    approvalBadge,
    "highlights": projectHighlights,
    "brochureUrl": brochure[0].asset->url,
    "layoutUrl": layoutPdf[0].asset->url,
    googleMapsUrl
  }
`

export interface BotFactsProject {
  name: string
  location?: string | null
  area?: string | null
  approvalBadge?: string | null
  highlights?: string[] | null
  brochureUrl?: string | null
  layoutUrl?: string | null
  googleMapsUrl?: string | null
}

const isCounty = (name?: string | null) => name?.trim().toUpperCase() === county.sanityName

function countyFacts(): string[] {
  return [
    `Location: ${county.locality}, ${county.district} district, ${county.state}.`,
    `Approvals: HMDA layout approval L.P. No. ${county.hmdaLpNumber}. TG RERA ${county.reraNumber} (check at ${county.reraPortalUrl}).`,
    `Plots: ${county.totalPlots} plots, ${county.minSqYds} to ${county.maxSqYds} sq yd.`,
    `Common sizes: ${COLLABORATE_COMMON_SIZES.map(s => `${s.sqYds} sq yd (${s.dimensions})`).join('; ')}.`,
    `Roads inside the layout: ${county.roadWidths} wide.`,
    // The brochure's 100 ft road is 66 ft wide today, so the bot does not bring it up.
    `Features: ${COLLABORATE_AMENITIES.filter(item => !item.includes("100'")).join('; ')}.`,
    `Approximate distances: ${COLLABORATE_DISTANCES.map(d => `${d.place} ${d.km} km`).join('; ')}.`,
  ]
}

function projectFacts(project: BotFactsProject): string {
  const files = [
    project.brochureUrl && 'brochure', project.layoutUrl && 'layout', project.googleMapsUrl && 'location map',
  ].filter(Boolean).join(', ')
  const facts = isCounty(project.name) ? countyFacts() : [
    `Location: ${[displayProjectPlace(project.location), displayProjectPlace(project.area)].filter(Boolean).join(', ') || 'not given'}.`,
    `Approvals: ${project.approvalBadge?.trim() || 'not given'}.`,
    `Features: ${project.highlights?.filter(Boolean).map(h => h.trim()).join('; ') || 'not given'}.`,
  ]
  return [`## ${displayProjectName(project.name)}`, ...facts, `Files you can send: ${files || 'none'}.`].join('\n')
}

/** Off sale as confirmed by Bhuwanta on 2026-12-13. Left out as soon as Sanity shows the project again. */
const OFF_SALE = ['TJR Township', 'S.V. Kanaka Maple Homes']

export function buildFacts(projects: BotFactsProject[]): string {
  const key = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '')
  const active = new Set(projects.map(p => key(p.name)))
  const offSale = OFF_SALE.filter(name => !active.has(key(name)))
  return [
    '# Company',
    'Bhuwanta Developers sells open plots and villa plots near Hyderabad. 100+ plots sold, 1000+ happy customers.',
    'Office: Alluri Trade Center, Floor 5, Unit 406, KPHB, near KPHB Metro Station, Hyderabad, Telangana 500072.',
    'Email: info@bhuwanta.com. Website: https://bhuwanta.com',
    'NRI buying guide: https://bhuwanta.com/blog/nri-open-plots-hyderabad-guide',
    '',
    '# Projects on sale',
    ...projects.map(projectFacts),
    ...(offSale.length ? ['', `Not currently on sale: ${offSale.join(', ')}.`] : []),
    ...(active.has('vianvalley') ? [] : ['Vian Valley (Shabad): do not state its sale status. Customers can ask the sales team about it.']),
  ].join('\n')
}
