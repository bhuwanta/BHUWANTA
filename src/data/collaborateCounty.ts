/**
 * Verified facts about Collaborate County, Bhuwanta's current project in Shabad.
 *
 * One source for every page that describes it: the Shabad landing page, the project page,
 * the homepage feature, the Shabad and Shadnagar guides and public/llms.txt (keep that file in step by hand).
 *
 * Sources (checked 2026-12-13):
 * - Approvals, plot count, size range, amenities and bank loans: the project's highlights in Sanity.
 * - Road widths: the brochure road labels in src/data/projects3d/collaborateRoadLabels.ts, which mark the
 *   100 ft road as "existing 66 ft". Pages say so instead of calling it a 100 ft road outright.
 * - Common plot sizes and dimensions: the brochure plot data in src/data/projects3d/collaborateDetails.ts.
 * - Distances: the 3D layout's region data (public/data/layouts/collaborate-county-region.json), rounded to the
 *   nearest km. They are approximate, so pages say "about" and tell buyers to check the route.
 *
 * - Starting price per sq. yd.: supplied by Bhuwanta (2026-12-13).
 *
 * Update this file when the brochure, approvals, highlights or price change.
 */

export const COLLABORATE_COUNTY = {
  name: 'Collaborate County',
  /** Exact project name in Sanity (projectByNameQuery matches on its start). */
  sanityName: 'COLLABORATE COUNTY',
  slug: 'collaborate-county',
  path: '/projects/collaborate-county',
  layout3dPath: '/projects/collaborate-county/3d',
  locality: 'Shabad',
  district: 'Ranga Reddy',
  state: 'Telangana',
  hmdaLpNumber: '000067/LO/Plg/HMDA/2023',
  reraNumber: 'P02400006329',
  totalPlots: 296,
  minSqYds: 150,
  maxSqYds: 731,
  /** Roads inside the layout. */
  roadWidths: '60 ft, 40 ft and 33 ft',
  /** The brochure's 100 ft road is 66 ft wide today. */
  mainRoad: '100 ft road (66 ft wide today)',
  googleMapsUrl: 'https://maps.app.goo.gl/AMEVD9psdRcqU1iy7',
  geo: { latitude: 17.176036, longitude: 78.149123 },
  reraPortalUrl: 'https://rera.telangana.gov.in/',
} as const

const inr = new Intl.NumberFormat('en-IN')

/** Starting rate per sq. yd., supplied by Bhuwanta on 2026-12-13. Update it here and every page follows. */
export const COLLABORATE_PRICE_PER_SQ_YD = 25999
/** "₹25,999" */
export const COLLABORATE_PRICE_LABEL = `₹${inr.format(COLLABORATE_PRICE_PER_SQ_YD)}`
/** Base land cost of the smallest plot at the starting rate: arithmetic, before registration and other charges. */
export const COLLABORATE_MIN_PLOT_BASE_LABEL = `₹${inr.format(COLLABORATE_PRICE_PER_SQ_YD * COLLABORATE_COUNTY.minSqYds)}`

/** Most common sizes in the brochure plot data; larger plots run up to maxSqYds. */
export const COLLABORATE_COMMON_SIZES = [
  { sqYds: 150, dimensions: "30' × 45'" },
  { sqYds: 167, dimensions: "30' × 50'" },
  { sqYds: 200, dimensions: "30' × 60'" },
] as const

export const COLLABORATE_AMENITIES = [
  'HMDA approved layout in a residential zone',
  '100% Vaastu compliant plots',
  "60', 40' and 33' wide CC and BT internal roads, and a 100' road (66' wide today)",
  'Underground water lines and drainage',
  'Electricity connection and rainwater harvesting',
  'Overhead water tank and avenue plantation',
  'Grand entrance arch, compound walls and 24/7 security',
  'Bank loans available',
] as const

/** Approximate distances from the project, nearest first. */
export const COLLABORATE_DISTANCES = [
  { place: 'Shabad Mandal headquarters', km: 3 },
  { place: 'Sitarampur SEZ (TSIIC industrial park)', km: 8 },
  { place: 'Hayathabad SEZ', km: 9 },
  { place: 'Chandanvelly SEZ', km: 12 },
  { place: 'Kanha Shanti Vanam', km: 12 },
  { place: 'Shadnagar town', km: 18 },
  { place: 'Chevella', km: 21 },
  { place: 'ORR Exit 16, Shamshabad (NH-44)', km: 38 },
  { place: 'Rajiv Gandhi International Airport', km: 40 },
] as const

const c = COLLABORATE_COUNTY

/** One sentence that names the project, the company and the key facts; reused wherever a summary is needed. */
export const COLLABORATE_SUMMARY =
  `${c.name} is an HMDA approved, TG RERA registered open plot layout in ${c.locality}, ${c.district} district, ` +
  `offered by Bhuwanta Developers. The layout has ${c.totalPlots} plots from ${c.minSqYds} to ${c.maxSqYds} sq. yds, ` +
  `from ${COLLABORATE_PRICE_LABEL} per sq. yd.`

/** Price question for the project's own page; the Shabad page asks it about Shabad instead. */
export const COLLABORATE_PRICE_FAQ = {
  question: `What is the price of ${c.name} plots?`,
  answer: `${c.name} plots start from ${COLLABORATE_PRICE_LABEL} per sq. yd. At that rate, the base land cost of a ${c.minSqYds} sq. yd. plot is ${COLLABORATE_MIN_PLOT_BASE_LABEL}, before registration and any other applicable charges. Ask Bhuwanta for a written quote for a specific plot.`,
}

/** Question-and-answer pairs about the project itself; pages add their own page-specific questions around these. */
export const COLLABORATE_FAQS = [
  {
    question: `Is ${c.name} HMDA approved and RERA registered?`,
    answer: `Yes. ${c.name} has HMDA layout approval L.P. No. ${c.hmdaLpNumber} and Telangana RERA registration ${c.reraNumber}. Check the RERA record on the Telangana RERA website, and match the survey and plot numbers to the approved layout before you buy.`,
  },
  {
    question: `Where is ${c.name} located?`,
    answer: `${c.name} is in ${c.locality}, ${c.district} district, southwest of Hyderabad. It is about 3 km from Shabad Mandal headquarters, about 8 km from the Sitarampur SEZ, about 18 km from Shadnagar town and about 40 km from Rajiv Gandhi International Airport. Distances are approximate; check the route from the project entrance.`,
  },
  {
    question: `Which plot sizes are available at ${c.name}?`,
    answer: `The layout has ${c.totalPlots} plots from ${c.minSqYds} to ${c.maxSqYds} sq. yds. Common sizes are 150, 167 and 200 sq. yds (30' × 45', 30' × 50' and 30' × 60'). Ask Bhuwanta for the current plot list with plot numbers, dimensions, facing and road width.`,
  },
  {
    question: `Are bank loans available for ${c.name} plots?`,
    answer: `Yes, bank loans are available for ${c.name} plots. Confirm your eligibility, the lender and the loan amount with the bank before booking.`,
  },
] as const
