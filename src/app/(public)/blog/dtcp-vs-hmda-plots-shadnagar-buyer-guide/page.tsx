import { Metadata } from 'next'
import Link from 'next/link'
import { ArticleLayout } from '@/components/ui/ArticleLayout'
import { buildStaticOgMetadata } from '@/lib/seo'
import { sanityFetch, projectByNameQuery } from '@/lib/sanity'
import { COLLABORATE_COUNTY as cc, COLLABORATE_PRICE_LABEL } from '@/data/collaborateCounty'

export async function generateMetadata(): Promise<Metadata> {
  // Share image: Collaborate County, the live HMDA project this guide points to.
  const collaborate = await sanityFetch<{ images?: string[] } | null>({
    query: projectByNameQuery,
    params: { name: cc.sanityName },
    tags: ['projects'],
  }).catch(() => null)

  return buildStaticOgMetadata({
    title: 'DTCP vs HMDA Plots in Shadnagar: Buyer\'s Guide | Bhuwanta',
    description: 'DTCP vs HMDA approved plots in Shadnagar, what applies where, how to verify either type, and where Bhuwanta\'s nearest verified project fits in.',
    url: 'https://bhuwanta.com/blog/dtcp-vs-hmda-plots-shadnagar-buyer-guide',
    ogTitle: 'DTCP vs HMDA Plots in Shadnagar',
    ogSubtitle: "Complete Buyer's Guide (2026)",
    image: collaborate?.images?.[0],
  })
}

const faqs = [
  {
    question: 'Is Shadnagar under HMDA or DTCP?',
    answer: 'It depends on the specific layout and its location relative to the Hyderabad Metropolitan Development Authority boundary, some layouts in and around Shadnagar are DTCP approved, others may fall under HMDA depending on exact location. Always verify the approval type for the specific layout, not the town as a whole.',
  },
  {
    question: 'Does Bhuwanta have HMDA or DTCP approved plots near Shadnagar?',
    answer: `Not in Shadnagar itself, but nearby. ${cc.name} in Shabad, about 18 km from Shadnagar town, is HMDA approved (L.P. No. ${cc.hmdaLpNumber}) and TG RERA registered (${cc.reraNumber}), from ${COLLABORATE_PRICE_LABEL} per sq. yd. Arudra Exotica Earthstay Villas near Kothur on the Bengaluru Highway is HMDA approved.`,
  },
]

export default function DtcpVsHmdaShadnagarPage() {
  return (
    <ArticleLayout
      slug="dtcp-vs-hmda-plots-shadnagar-buyer-guide"
      title="DTCP vs HMDA Approved Plots in Shadnagar: Complete Buyer's Guide (2026)"
      description="DTCP vs HMDA approved plots in the Shadnagar area, what applies where, how to verify either approval type, and where Bhuwanta's nearest verified project fits in."
      tag="Shadnagar"
      whatsappContext="plots near Shadnagar and Collaborate County in Shabad"
      publishDate="2026-07-13"
      updatedDate="2026-12-13"
      faqs={faqs}
      relatedLinks={[
        { href: '/hmda-vs-dtcp-plots-hyderabad', label: 'HMDA vs DTCP Approved Plots in Hyderabad (full comparison)' },
        { href: cc.path, label: `${cc.name}: HMDA approved plots in Shabad` },
        { href: '/shadnagar-open-plots', label: 'Plots Near Shadnagar' },
        { href: '/blog/open-plots-shabad-hyderabad-hmda-approved-guide', label: 'Open Plots in Shabad Guide' },
        { href: '/resources/hyderabad-plot-buyer-legal-checklist', label: "Free: Hyderabad Plot Buyer's Legal Checklist" },
      ]}
    >
      <h2>Quick Definitions: What DTCP and HMDA Actually Approve</h2>
      <p>
        HMDA (Hyderabad Metropolitan Development Authority) approves layouts within the Hyderabad metropolitan
        region, applying stricter infrastructure standards. DTCP (Directorate of Town and Country Planning) approves
        layouts outside HMDA&apos;s jurisdiction, typically in emerging corridors further from the city. Both are
        legally valid, government-issued approvals, and both are bank-loan eligible when the layout is also RERA
        registered. For the full side-by-side comparison, pricing profile, infrastructure standards, and
        appreciation pattern: see our dedicated{' '}
        <Link href="/hmda-vs-dtcp-plots-hyderabad">HMDA vs DTCP Approved Plots in Hyderabad</Link> guide.
      </p>

      <h2>Which Applies Where in the Shadnagar / Shabad Belt</h2>
      <p>
        Shadnagar and the wider region, including Shabad, contain a variety of layouts: some layouts
        fall under DTCP, others under HMDA, depending on the specific parcel&apos;s location relative to the HMDA
        boundary. There is no single blanket answer for &quot;is Shadnagar HMDA or DTCP&quot;: it depends on the exact
        layout. This is exactly why buyers in this belt need to verify approval type per-project rather than
        assuming based on the town name.
      </p>

      <h2>Document Checklist for Verifying Either Approval Type</h2>
      <ul>
        <li>Request the layout&apos;s HMDA or DTCP approval number and verify it against the relevant government portal.</li>
        <li>Confirm RERA registration and check its live status on the Telangana RERA portal.</li>
        <li>Review the approved layout plan against the actual plot boundaries being offered.</li>
        <li>Request an Encumbrance Certificate to confirm clear, dispute-free title.</li>
        <li>For DTCP layouts specifically, confirm what infrastructure (roads, drainage) the developer is contractually committing to versus what already exists.</li>
      </ul>

      <h2>Where Bhuwanta Fits</h2>
      <p>
        Bhuwanta doesn&apos;t currently have inventory in Shadnagar itself. Our live HMDA approved project nearby is{' '}
        <Link href={cc.path}>{cc.name}</Link> in neighbouring Shabad, about 18 km from Shadnagar town: HMDA layout
        approval L.P. No. {cc.hmdaLpNumber} and TG RERA registration {cc.reraNumber}, the two numbers this guide tells
        you to check. Near Kothur on the Bengaluru Highway, <Link href="/projects/arudra">Arudra Exotica Earthstay
        Villas</Link> is also HMDA approved. If you&apos;re specifically evaluating Shadnagar, see our{' '}
        <Link href="/blog/open-plots-shadnagar-growth-story-2026">Shadnagar growth story guide</Link>{' '}
        alongside this one before deciding.
      </p>
      <p>
        {cc.name} plots start from {COLLABORATE_PRICE_LABEL} per sq. yd. For a written quote on a specific plot, use the
        enquiry form on the{' '}
        <Link href="/shabad-open-plots#book-visit">Shabad plots page</Link> to talk to our team directly.
      </p>
    </ArticleLayout>
  )
}
