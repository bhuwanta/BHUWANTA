import type { Metadata } from 'next'
import Link from 'next/link'
import { ArticleLayout } from '@/components/ui/ArticleLayout'
import { buildStaticOgMetadata } from '@/lib/seo'
import { sanityFetch, projectByNameQuery } from '@/lib/sanity'
import { COLLABORATE_COUNTY, COLLABORATE_MIN_PLOT_BASE_LABEL, COLLABORATE_PRICE_LABEL } from '@/data/collaborateCounty'

export async function generateMetadata(): Promise<Metadata> {
  const project = await sanityFetch<{ images?: string[] } | null>({ query: projectByNameQuery, params: { name: COLLABORATE_COUNTY.sanityName }, tags: ['projects'] }).catch(() => null)
  return buildStaticOgMetadata({
    title: 'Shabad Plot Prices, Location & Buyer Checklist | Bhuwanta',
    description: 'Compare Shabad open plots by price, location, layout documents and total cost. Request current Collaborate County plot prices and plan a site visit.',
    url: 'https://bhuwanta.com/blog/open-plots-shabad-hyderabad-hmda-approved-guide',
    ogTitle: 'Buying Open Plots in Shabad', ogSubtitle: 'Price, Location & Documents', image: project?.images?.[0],
  })
}

const faqs = [
  { question: 'Which Shabad projects does Bhuwanta offer?', answer: `Collaborate County: ${COLLABORATE_COUNTY.totalPlots} HMDA approved (L.P. No. ${COLLABORATE_COUNTY.hmdaLpNumber}), TG RERA registered (${COLLABORATE_COUNTY.reraNumber}) residential plots from ${COLLABORATE_COUNTY.minSqYds} to ${COLLABORATE_COUNTY.maxSqYds} sq. yds in Shabad, Ranga Reddy district. Bhuwanta also has Vian Valley, an HMDA and RERA approved layout in Shabad.` },
  { question: 'What is Bhuwanta’s starting price for Shabad plots?', answer: `Collaborate County plots start from ${COLLABORATE_PRICE_LABEL} per sq. yd. Request a written quote for the exact plot and a breakdown of all applicable charges.` },
  { question: 'Does an approval badge verify every plot in a township?', answer: 'No. Request the documents for the particular project phase and plot. Match the approval and registration details, survey numbers and plot number, and have the title documents reviewed independently.' },
  { question: 'Is Shabad the same as Shadnagar?', answer: 'No. They are separate towns. Compare actual routes from the project entrances rather than treating every southwest Hyderabad project as a highway-front property.' },
]

export default function ShabadOpenPlotsGuidePage() {
  return <ArticleLayout slug="open-plots-shabad-hyderabad-hmda-approved-guide" title="Buying Open Plots in Shabad: Price, Location and Documents" description="A practical guide to comparing plot options in Shabad before a site visit or booking." tag="Shabad" whatsappContext="Collaborate County plots in Shabad" publishDate="2026-07-13" updatedDate="2026-12-13" faqs={faqs} relatedLinks={[
    { href: '/shabad-open-plots', label: 'Shabad prices and site visits' },
    { href: COLLABORATE_COUNTY.path, label: 'Collaborate County project details' },
    { href: '/blog/shabad-vs-shadnagar-investment-comparison', label: 'Shabad vs Shadnagar' },
  ]}>
    <h2>Start with the particular plot</h2>
    <p>Shabad is in Ranga Reddy district, southwest of Hyderabad. Buyers looking here often consider the wider Chandanvelly and Seetharampur industrial corridor. For your shortlist, the relevant details are the plot number, phase, legal access, completed services and total cost.</p>
    <p>Ask for the project entrance pin and check the route from your home or workplace. A brochure showing a national highway nearby does not establish that the plot has direct highway frontage. Shabad and Shadnagar are distinct locations.</p>
    <h2>Shabad plot price: rate versus total cost</h2>
    <p>Explore <Link href="/shabad-open-plots">Collaborate County plots in Shabad with Bhuwanta</Link>. Request current prices and a written quote for your chosen plot, including its size, facing, phase and applicable charges. Rates and availability can differ between plots.</p>
    <p>To estimate the base land cost, multiply the per-square-yard rate by the plot area: a 200 square yard plot costs 200 times the quoted rate. At Collaborate County’s starting rate of {COLLABORATE_PRICE_LABEL} per sq. yd., a {COLLABORATE_COUNTY.minSqYds} sq. yd. plot comes to {COLLABORATE_MIN_PLOT_BASE_LABEL}. That is arithmetic, not an available-plot offer or an all-inclusive price. Confirm plot availability and any additional charges separately.</p>
    <ul>
      <li>Plot area and dimensions, with the measurement unit stated clearly.</li>
      <li>Rate per square yard and any facing or corner premium.</li>
      <li>Development, amenities, maintenance and other charges, where applicable.</li>
      <li>Registration-related costs, payment schedule and written booking terms.</li>
    </ul>
    <h2>Compare plot sizes and the layout carefully</h2>
    <p><Link href={COLLABORATE_COUNTY.path}>Collaborate County</Link> has {COLLABORATE_COUNTY.totalPlots} plots from {COLLABORATE_COUNTY.minSqYds} to {COLLABORATE_COUNTY.maxSqYds} sq. yds. Common sizes are 150, 167 and 200 sq. yds (30&apos; × 45&apos;, 30&apos; × 50&apos; and 30&apos; × 60&apos;), on internal roads of {COLLABORATE_COUNTY.roadWidths}, and the layout has a {COLLABORATE_COUNTY.mainRoad}. You can explore every plot on the <Link href={COLLABORATE_COUNTY.layout3dPath}>3D layout</Link>.</p>
    <p>Bhuwanta’s other Shabad layout, Vian Valley, has a master plan with Vian Valley 1, Vian Valley 2 and Vian Jubilee Central. Ask which phase an offered plot belongs to.</p>
    <p>A coloured master plan may show mortgage plots, commercial plots and reserved areas as well as sale plots; it is not a live availability list. Ask for the current plot list with plot numbers, dimensions, facing and road width.</p>
    <h2>Review approvals and title documents</h2>
    <p>Ask for the layout approval and the RERA registration details for the exact project. Collaborate County’s are HMDA L.P. No. {COLLABORATE_COUNTY.hmdaLpNumber} and TG RERA {COLLABORATE_COUNTY.reraNumber}. The <a href="https://rera.telangana.gov.in/" target="_blank" rel="noopener noreferrer">Telangana RERA website</a> links to registered projects, agents and project progress. Use the project’s registered name and number to check its record.</p>
    <p>Match the survey numbers and plot number to the approved layout. Ask an independent property lawyer to review the title chain, encumbrances and any mortgage or release documents. Approval and registration are separate from a complete title review, and an Encumbrance Certificate alone does not prove that there are no disputes.</p>
    <h2>Assess development at the site</h2>
    <p>During your visit, check the access road, boundary, internal roads, drainage, water arrangements and electricity. Separate completed facilities from proposed amenities. Ask for written details of unfinished works and their delivery commitments.</p>
    <p>Collaborate County is about 8 km from the Sitarampur SEZ, about 12 km from the Chandanvelly SEZ and about 18 km from Shadnagar town (approximate distances). Nearby industrial announcements provide context, but do not establish a plot’s resale value. For example, <a href="https://olectra.com/wp-content/uploads/23.-01.01.2026.pdf" target="_blank" rel="noopener noreferrer">Olectra reported</a> commercial operations at its Seetharampur facility from 31 December 2025. Measure the route from your chosen project instead of applying one travel-time claim to the entire area.</p>
    <h2>Make the site visit useful</h2>
    <p>Share your budget, preferred size, purpose and buying timeline with Bhuwanta. Request the plot shortlist and documents before the visit so you can compare specific options. <Link href="/shabad-open-plots#book-visit">Request prices and arrange a Collaborate County site visit</Link>.</p>
  </ArticleLayout>
}
