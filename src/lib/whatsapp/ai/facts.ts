import {
  COLLABORATE_AMENITIES, COLLABORATE_COMMON_SIZES, COLLABORATE_COUNTY as county,
  COLLABORATE_DISTANCES, COLLABORATE_PRICE_LABEL, COLLABORATE_PRICE_PER_SQ_YD,
} from '@/data/collaborateCounty'
import { displayProjectName, displayProjectPlace } from '@/lib/project-links'

/**
 * Everything the WhatsApp AI bot is allowed to know. It answers from this text and nothing else,
 * so a fact missing here is a question for the sales team, not something to guess.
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

export const isCounty = (name?: string | null) => name?.trim().toUpperCase() === county.sanityName

const inr = (amount: number) => `₹${amount.toLocaleString('en-IN')}`

/** Land price at the starting rate, or null for a size the layout does not have. Code does this sum, never the AI. */
export function landPrice(sqYds: number): number | null {
  if (!Number.isFinite(sqYds) || sqYds < county.minSqYds || sqYds > county.maxSqYds) return null
  return Math.round(sqYds * COLLABORATE_PRICE_PER_SQ_YD)
}

/**
 * Prices for the sizes this customer has typed ("250 yards", "300 gajalu"), ready to quote. Without this the AI
 * either guesses the sum or says it does not know.
 */
function askedSizePrices(customerText: string): string[] {
  const sizes = [...customerText.matchAll(/(?<![\d,.])(\d{2,4})\s*(?:-\s*)?(?:sq\b|sqy\w*|square|yards?|yds?\b|gaj\w*|గజ\S*|चौरस|गज\S*)/giu)].map(m => Number(m[1]))
  return [...new Set(sizes)].slice(-4).map(size => {
    const price = landPrice(size)
    return price === null
      ? `${size} sq yd: this layout has no such size (sizes are ${county.minSqYds} to ${county.maxSqYds} sq yd).`
      : `${size} sq yd: about ${inr(price)} at the starting price, before registration and other charges. The sales team confirms whether a plot of this exact size is available.`
  })
}

function countyFacts(customerText: string): string[] {
  const asked = askedSizePrices(customerText)
  return [
    `Location: ${county.locality}, ${county.district} district, ${county.state}.`,
    `Approvals: HMDA layout approval L.P. No. ${county.hmdaLpNumber}. TG RERA ${county.reraNumber} (check at ${county.reraPortalUrl}).`,
    `Plots: ${county.totalPlots} plots, ${county.minSqYds} to ${county.maxSqYds} sq yd.`,
    `Price: starts at ${COLLABORATE_PRICE_LABEL} per sq yd. Registration and other charges are extra.`,
    `Common sizes: ${COLLABORATE_COMMON_SIZES.map(s => `${s.sqYds} sq yd (${s.dimensions}) about ${inr(s.sqYds * COLLABORATE_PRICE_PER_SQ_YD)}`).join('; ')}.`,
    ...(asked.length ? [`Sizes this customer asked about: ${asked.join(' ')}`] : []),
    `Features: ${COLLABORATE_AMENITIES.join('; ')}.`,
    `Approximate distances: ${COLLABORATE_DISTANCES.map(d => `${d.place} ${d.km} km`).join('; ')}.`,
  ]
}

function projectFacts(project: BotFactsProject, customerText: string): string {
  const files = [
    project.brochureUrl && 'brochure', project.layoutUrl && 'layout', project.googleMapsUrl && 'location map',
  ].filter(Boolean).join(', ')
  const facts = isCounty(project.name) ? countyFacts(customerText) : [
    `Location: ${[displayProjectPlace(project.location), displayProjectPlace(project.area)].filter(Boolean).join(', ') || 'not given'}.`,
    `Approvals: ${project.approvalBadge?.trim() || 'not given'}.`,
    `Price: not published. Say the sales team will share it.`,
    `Features: ${project.highlights?.filter(Boolean).map(h => h.trim()).join('; ') || 'not given'}.`,
  ]
  return [`## ${displayProjectName(project.name)}`, ...facts, `Files you can send: ${files || 'none'}.`].join('\n')
}

/** Off sale as confirmed by Bhuwanta on 2026-12-13. Left out as soon as Sanity shows the project again. */
const OFF_SALE = ['TJR Township', 'S.V. Kanaka Maple Homes']

export function buildFacts(projects: BotFactsProject[], customerText = ''): string {
  const key = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '')
  const active = new Set(projects.map(p => key(p.name)))
  const offSale = OFF_SALE.filter(name => !active.has(key(name)))
  return [
    '# Company',
    'Bhuwanta Developers sells open plots and villa plots near Hyderabad. 100+ plots sold, 1000+ happy customers.',
    'Office: Alluri Trade Center, Floor 5, Unit 406, KPHB, near KPHB Metro Station, Hyderabad, Telangana 500072.',
    'Email: info@bhuwanta.com. Website: https://bhuwanta.com',
    '',
    '# Projects on sale',
    ...projects.map(project => projectFacts(project, customerText)),
    ...(offSale.length ? ['', `Not currently on sale: ${offSale.join(', ')}.`] : []),
    ...(active.has('vianvalley') ? [] : ['Vian Valley (Shabad): do not state its sale status. Customers can ask the sales team about it.']),
  ].join('\n')
}
