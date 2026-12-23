import type { Metadata } from 'next'
import Link from 'next/link'
import { ShabadCall } from '@/app/(public)/shabad-open-plots/ShabadCall'
import { TrustStrip } from '@/components/ui/TrustStrip'
import { cache } from 'react'
import { MapPin, ArrowRight, FileCheck2, IndianRupee, CalendarCheck, Box, MessageCircle } from 'lucide-react'
import { sanityFetch, projectByNameQuery } from '@/lib/sanity'
import { getSiteUrl } from '@/lib/site-url'
import { JsonLd, buildBreadcrumbSchema, buildFaqSchema, buildRealEstateListingSchema } from '@/components/seo/JsonLd'
import { ProjectImageCarousel } from '@/components/ui/ProjectImageCarousel'
import { TrackedWhatsAppAnchor } from '@/components/ui/TrackedWhatsAppAnchor'
import { ContactForm } from '@/components/ui/ContactForm'
import { CollaborateCountyFacts } from '@/components/ui/CollaborateCountyFacts'
import { COLLABORATE_COUNTY, COLLABORATE_FAQS, COLLABORATE_MIN_PLOT_BASE_LABEL, COLLABORATE_PRICE_LABEL, COLLABORATE_PRICE_PER_SQ_YD, COLLABORATE_SUMMARY } from '@/data/collaborateCounty'

export const revalidate = 60

interface ProjectData {
  name: string
  images?: string[]
  videoUrl?: string
  youtubeUrl?: string
}

// Collaborate County leads this page and supplies its photos. Vian Valley, Bhuwanta's other Shabad layout, is
// switched off on the website (its project page redirects here), so it is described in text with no link.
const getProject = cache(() => sanityFetch<ProjectData | null>({
  query: projectByNameQuery,
  params: { name: COLLABORATE_COUNTY.sanityName },
  tags: ['projects'],
}).catch(() => null))

const title = 'Open Plots in Shabad | Collaborate County | Bhuwanta'
const description = `Collaborate County, Shabad: 296 open plots in an HMDA approved, TG RERA registered layout, 150 to 731 sq. yds, from ${COLLABORATE_PRICE_LABEL} per sq. yd. Book a site visit with Bhuwanta.`

export async function generateMetadata(): Promise<Metadata> {
  const project = await getProject()
  const url = `${getSiteUrl()}/shabad-open-plots`
  const image = project?.images?.[0] || `${getSiteUrl()}/api/og?title=Open%20Plots%20in%20Shabad&subtitle=Collaborate%20County%20%E2%80%94%20Bhuwanta`
  return {
    title: { absolute: title }, description,
    alternates: { canonical: url },
    openGraph: { title, description, url, type: 'website', images: [{ url: image }] },
    twitter: { card: 'summary_large_image', title, description, images: [image] },
  }
}

const faqs = [
  {
    question: 'Which open plot projects does Bhuwanta have in Shabad?',
    answer: `Bhuwanta has two layouts in Shabad. ${COLLABORATE_SUMMARY} It is about 3 km from Shabad Mandal headquarters. Vian Valley is an HMDA and RERA approved layout whose master plan includes Vian Valley 1, Vian Valley 2 and Vian Jubilee Central; ask the team about current Vian Valley plots.`,
  },
  {
    question: 'What is the price of open plots in Shabad?',
    answer: `Collaborate County plots in Shabad start from ${COLLABORATE_PRICE_LABEL} per sq. yd. Ask Bhuwanta for a written quote for a specific plot, including its area, facing and all applicable charges. A per-yard rate is not the total purchase price.`,
  },
  ...COLLABORATE_FAQS,
  {
    question: 'Can I book a site visit with Bhuwanta?',
    answer: 'Yes. Call Bhuwanta, message us on WhatsApp or request a callback. Share your preferred date and plot size to arrange a free visit to Collaborate County in Shabad.',
  },
]

export default async function ShabadOpenPlotsPage() {
  const project = await getProject()
  const siteUrl = getSiteUrl()
  const pageUrl = `${siteUrl}/shabad-open-plots`
  const whatsappUrl = `https://wa.me/919666504405?text=${encodeURIComponent('Hi Bhuwanta, I am interested in Collaborate County plots in Shabad. Please share available plot sizes, the total cost breakdown and site visit options.')}`
  const enquiryProject = {
    name: project?.name || COLLABORATE_COUNTY.sanityName,
    location: COLLABORATE_COUNTY.locality,
  }

  return (
    <>
      <JsonLd data={[
        buildBreadcrumbSchema([{ name: 'Home', url: siteUrl }, { name: 'Open Plots in Shabad', url: pageUrl }]),
        buildFaqSchema(faqs),
        buildRealEstateListingSchema({
          name: 'Collaborate County: Open Plots in Shabad',
          description: COLLABORATE_SUMMARY,
          url: pageUrl,
          locality: COLLABORATE_COUNTY.locality,
          region: COLLABORATE_COUNTY.state,
          latitude: COLLABORATE_COUNTY.geo.latitude,
          longitude: COLLABORATE_COUNTY.geo.longitude,
          providerId: `${siteUrl}/#organization`,
          pricePerSqYd: COLLABORATE_PRICE_PER_SQ_YD,
          ...(project?.images?.[0] ? { imageUrl: project.images[0] } : {}),
        }),
      ]} />
      <section className="relative overflow-hidden bg-brand-deep luxury-bg-grid-white pt-24 pb-9 sm:pt-32 sm:pb-14">
        <div className="relative z-10 mx-auto grid max-w-6xl items-center gap-x-12 gap-y-5 px-4 sm:px-6 lg:grid-cols-[1fr_1.08fr]">
          <div className="text-white">
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-brand-gold">
              <MapPin className="size-4" aria-hidden="true" /> Shabad · Southwest Hyderabad
            </p>
            <h1 className="mt-3 text-[2rem] sm:text-5xl lg:text-[3.35rem]">
              Open plots in Shabad <span className="block text-brand-gold">Collaborate County</span>
            </h1>
            <p className="mt-3 max-w-lg text-sm leading-relaxed text-white/85 sm:text-base">
              Residential plots from {COLLABORATE_COUNTY.minSqYds} to {COLLABORATE_COUNTY.maxSqYds} sq. yds, about 18 km from Shadnagar and 12 km from Kanha Shanti Vanam.
            </p>
            <div className="my-4 border-l-2 border-brand-gold pl-4 sm:my-6">
              <p className="text-xl font-semibold sm:text-2xl">From {COLLABORATE_PRICE_LABEL} per sq. yd.</p>
              <p className="mt-1 text-sm text-white/90">
                At this rate, a {COLLABORATE_COUNTY.minSqYds} sq. yd. plot costs {COLLABORATE_MIN_PLOT_BASE_LABEL} before registration and other charges.
              </p>
            </div>
            <div className="text-xs leading-relaxed text-white/85 sm:text-sm">
              <p>HMDA approved · L.P. No. {COLLABORATE_COUNTY.hmdaLpNumber}</p>
              <a className="inline-block underline underline-offset-4" href={COLLABORATE_COUNTY.reraPortalUrl} target="_blank" rel="noopener noreferrer">
                TG RERA registered · {COLLABORATE_COUNTY.reraNumber}
              </a>
            </div>
          </div>
          <div id="book-visit" className="min-w-0 scroll-mt-24 rounded-2xl bg-brand-paper px-4 py-5 text-brand-ink sm:p-7">
            <h2 className="text-[1.65rem] sm:text-3xl">Get prices or book a free visit</h2>
            <p className="mt-2 text-sm leading-relaxed text-brand-muted">
              Ask Bhuwanta for available plots and a written cost breakdown for Collaborate County, Shabad.
            </p>
            <div className="mt-4 grid grid-cols-[1.35fr_1fr] gap-2">
              <ShabadCall />
              <TrackedWhatsAppAnchor href={whatsappUrl} className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-brand-primary px-1 text-sm font-semibold text-brand-primary hover:bg-white">
                <MessageCircle aria-hidden="true" className="size-4 shrink-0" /> WhatsApp
              </TrackedWhatsAppAnchor>
            </div>
            <div className="my-4 flex items-center gap-3 text-xs font-medium text-brand-muted">
              <span className="h-px flex-1 bg-brand-border" /> Or request a callback <span className="h-px flex-1 bg-brand-border" />
            </div>
            <ContactForm
              projectsList={[enquiryProject]}
              locationNames={[enquiryProject.location]}
              initialProject={enquiryProject.name}
              submitLabel="Request a callback"
              submittingLabel="Requesting a callback..."
              hideTitle
              compact
            />
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm font-semibold text-white lg:col-span-2">
            <Link href={COLLABORATE_COUNTY.layout3dPath} prefetch={false} className="inline-flex min-h-11 items-center gap-2 hover:underline">
              <Box className="size-5 text-brand-gold" aria-hidden="true" /> View 3D layout
            </Link>
            <a href={COLLABORATE_COUNTY.googleMapsUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 hover:underline">
              <MapPin className="size-5 text-brand-gold" aria-hidden="true" /> Get directions
            </a>
          </div>
        </div>
      </section>

      <TrustStrip />

      {project?.images?.length ? (
        <section className="py-14 bg-brand-paper">
          <div className="max-w-4xl mx-auto px-4 sm:px-6">
            <div className="relative aspect-[4/3] rounded-2xl overflow-hidden bg-brand-deep border border-brand-border">
              <ProjectImageCarousel images={project.images} projectName="Collaborate County, Shabad" videoUrl={project.videoUrl} youtubeUrl={project.youtubeUrl} />
            </div>
          </div>
        </section>
      ) : null}
      <section className="py-14 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 grid md:grid-cols-3 gap-7">
          {[
            { icon: IndianRupee, title: 'A quote for your plot', text: 'Compare the rate, plot area and total payable amount. Ask which charges are included before you shortlist.' },
            { icon: FileCheck2, title: 'Documents for your phase', text: 'Request the approved layout, registration details and title documents that match the plot you are considering.' },
            { icon: CalendarCheck, title: 'See the location', text: 'Visit the site to assess access roads, completed amenities and the surroundings for yourself.' },
          ].map(item => <div key={item.title} className="rounded-xl border border-brand-border p-6"><item.icon className="w-6 h-6 text-brand-accent mb-4" /><h2 className="text-lg font-bold text-brand-ink mb-2">{item.title}</h2><p className="text-sm leading-relaxed text-brand-muted">{item.text}</p></div>)}
        </div>
      </section>
      <section className="py-14 bg-brand-paper">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <CollaborateCountyFacts />
          <div className="mt-10 rounded-xl border border-brand-border bg-white p-6">
            <h2 className="text-xl font-bold text-brand-ink mb-2">Also in Shabad: Vian Valley</h2>
            <p className="text-brand-muted leading-relaxed">Vian Valley is Bhuwanta&apos;s other HMDA and RERA approved layout in Shabad. Its master plan includes Vian Valley 1, Vian Valley 2 and Vian Jubilee Central. Ask our team about Vian Valley when we call if you want to compare the two layouts.</p>
          </div>
        </div>
      </section>
      <section className="py-14 bg-white">
        <div className="max-w-4xl mx-auto px-4 sm:px-6">
          <h2 className="text-2xl sm:text-3xl font-bold text-brand-ink mb-5">Shabad’s wider industrial corridor</h2>
          <p className="text-brand-muted leading-relaxed mb-4">Shabad buyers often compare access to Chandanvelly, Hayathabad and Seetharampur. These are distinct locations: check the route from the particular plot rather than relying on a regional map or a headline travel time.</p>
          <p className="text-brand-muted leading-relaxed mb-4">Olectra reported the start of commercial operations at its Seetharampur EV facility on 31 December 2025. Its first phase has an annual production capacity of 2,500 buses per shift. <a href="https://olectra.com/wp-content/uploads/23.-01.01.2026.pdf" target="_blank" rel="noopener noreferrer" className="underline text-brand-primary">Read Olectra’s announcement</a>.</p>
          <p className="text-brand-muted leading-relaxed mb-4">Collaborate County is about 8 km from the Sitarampur SEZ, about 9 km from the Hayathabad SEZ and about 12 km from the Chandanvelly SEZ. These distances are approximate; check the route from the project entrance.</p>
          <p className="text-brand-muted leading-relaxed">Consider both existing activity and announced plans when comparing locations. Future development does not guarantee a particular resale price or completion date.</p>
          <Link href={COLLABORATE_COUNTY.path} className="inline-flex items-center gap-2 font-semibold text-brand-primary mt-6">View Collaborate County project details <ArrowRight className="w-4 h-4" /></Link>
        </div>
      </section>
      <section className="bg-brand-deep px-4 py-9 text-center text-white">
        <h2 className="text-2xl sm:text-3xl">Which plots are available in Shabad?</h2>
        <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-white/85">
          Ask for plot numbers, facing, road width and a written quote. We can also help you apply to a bank for a plot loan. The bank decides approval.
        </p>
        <a className="btn-solid mt-5 inline-flex min-h-12 items-center gap-2 rounded-xl px-6" href="#book-visit">
          Check availability <ArrowRight className="size-4" aria-hidden="true" />
        </a>
      </section>
      <section className="py-16 bg-brand-paper">
        <div className="max-w-4xl mx-auto px-4 sm:px-6">
          <h2 className="text-2xl font-bold text-brand-ink mb-8">Questions about Shabad plots</h2>
          <div className="space-y-6">{faqs.map(faq => <div key={faq.question}><h3 className="font-bold text-brand-ink mb-2">{faq.question}</h3><p className="text-brand-muted leading-relaxed">{faq.answer}</p></div>)}</div>
          <div className="mt-10 pt-6 border-t border-brand-border flex flex-wrap gap-5 text-sm font-semibold text-brand-primary"><Link href={COLLABORATE_COUNTY.path}>Collaborate County project page</Link><Link href="/blog/open-plots-shabad-hyderabad-hmda-approved-guide">Shabad buyer’s guide</Link><Link href="/blog/shabad-vs-shadnagar-investment-comparison">Shabad vs Shadnagar</Link><Link href="/shadnagar-open-plots">Plots near Shadnagar</Link><Link href="/resources/hyderabad-plot-buyer-legal-checklist">Plot document checklist</Link></div>
        </div>
      </section>
    </>
  )
}
