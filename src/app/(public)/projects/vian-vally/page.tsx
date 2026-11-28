import type { Metadata } from 'next'
import { ProjectLandingTemplate, assertProjectVisible, ProjectLandingConfig, buildProjectPageMetadata } from '@/components/ui/ProjectLandingTemplate'

export const revalidate = 60

export async function generateMetadata(): Promise<Metadata> {
  return buildProjectPageMetadata(config,
    'Vian Valley Plots in Shabad | Bhuwanta',
    'Explore Vian Valley open plots in Shabad with Bhuwanta. Request current prices, the phase layout, project documents and a site visit.'
  )
}

const config: ProjectLandingConfig = {
  sanityName: 'VIAN VALLEY',
  // Preserve the established URL; the correctly-spelled alias redirects here.
  slug: 'vian-vally',
  displayName: 'Vian Valley',
  corridorLabel: 'Shabad · Southwest Hyderabad',
  h1: <>Vian Valley</>,
  opportunityParagraphs: [
    'Explore Vian Valley open plots in Shabad, Ranga Reddy district, with Bhuwanta. Request the current plot list and a written quote for the size, facing and phase you prefer.',
    'The master layout includes Vian Valley 1, Vian Valley 2 and Vian Jubilee Central. Confirm the exact phase, approval documents and plot availability before choosing. A site visit helps you assess the access roads and completed amenities.',
  ],
  locationAdvantages: [
    'Located in Shabad, southwest of Hyderabad',
    'Review the phase layout and project location before shortlisting a plot',
    'Request the exact entrance pin and a route from your starting point',
  ],
  faqs: [
    {
      question: 'What is the price of Vian Valley plots?',
      answer: 'Contact Bhuwanta for current Vian Valley prices. Request a plot-specific quote with dimensions, facing, phase and a breakdown of applicable charges.',
    },
    {
      question: 'How can I review the approvals?',
      answer: 'Request the layout approval, applicable RERA registration details and title documents for the exact phase and plot you are considering. Match the phase, plot number and dimensions to the layout before proceeding.',
    },
    {
      question: 'Is Vian Valley in Shabad or Shadnagar?',
      answer: 'Vian Valley is in Shabad. Shabad and Shadnagar are separate locations; ask the team for the project entrance pin before your site visit.',
    },
    {
      question: 'How do I arrange a Vian Valley site visit?',
      answer: 'Share your preferred day, starting location and plot requirements through the enquiry form or WhatsApp. Ask the team to confirm the phase, project entrance pin and visit schedule.',
    },
  ],
  relatedLinks: [
    { href: '/shabad-open-plots', label: 'Shabad prices and site visits' },
    { href: '/projects', label: 'All projects' },
    { href: '/blog/open-plots-shabad-hyderabad-hmda-approved-guide', label: 'Shabad buyer’s guide' },
    { href: '/blog/shabad-vs-shadnagar-investment-comparison', label: 'Shabad vs Shadnagar' },
  ],
}

export default async function VianValleyPage() {
  await assertProjectVisible(config)
  return <ProjectLandingTemplate config={config} />
}
