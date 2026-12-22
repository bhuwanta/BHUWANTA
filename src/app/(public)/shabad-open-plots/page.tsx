import type { Metadata } from 'next'
import Link from 'next/link'
import { TrustStrip } from '@/components/ui/TrustStrip'
import { cache } from 'react'
import { MapPin, ArrowRight, FileCheck2, IndianRupee, CalendarCheck, Box } from 'lucide-react'
import { sanityFetch, projectByNameQuery } from '@/lib/sanity'
import { getSiteUrl } from '@/lib/site-url'
import { JsonLd, buildBreadcrumbSchema, buildFaqSchema, buildRealEstateListingSchema } from '@/components/seo/JsonLd'
import { ProjectImageCarousel } from '@/components/ui/ProjectImageCarousel'
import { TrackedWhatsAppAnchor } from '@/components/ui/TrackedWhatsAppAnchor'
import { ContactForm } from '@/components/ui/ContactForm'
import { CollaborateCountyFacts } from '@/components/ui/CollaborateCountyFacts'
import { COLLABORATE_COUNTY, COLLABORATE_FAQS, COLLABORATE_PRICE_LABEL, COLLABORATE_PRICE_PER_SQ_YD, COLLABORATE_SUMMARY } from '@/data/collaborateCounty'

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
const description = `Collaborate County, Shabad: 296 HMDA & TG RERA approved open plots, 150 to 731 sq. yds, from ${COLLABORATE_PRICE_LABEL} per sq. yd. Book a site visit with Bhuwanta.`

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
    answer: 'Yes. Request a callback using the enquiry form or contact us on WhatsApp. When you speak with the team, share your budget and preferred date to arrange a visit to Collaborate County.',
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
      {/* Same centred hero as the other location pages. */}
      <section className="relative overflow-hidden bg-brand-deep luxury-bg-grid-white pt-32 sm:pt-40 pb-16 sm:pb-20">
        <div className="absolute top-0 right-0 w-[600px] h-[600px] bg-brand-gold/10 rounded-full blur-[150px]" />
        <div className="max-w-5xl mx-auto px-4 relative z-10 text-center">
          <span className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-brand-gold/10 text-brand-accent text-xs font-semibold uppercase tracking-widest border border-brand-gold/20 mb-6">
            <MapPin className="w-3.5 h-3.5" /> Shabad · Southwest Hyderabad
          </span>
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-white tracking-tight mb-6">
            Open Plots in Shabad: <span className="text-brand-accent">Collaborate County</span>
          </h1>
          <p className="text-base sm:text-lg text-white/70 max-w-2xl mx-auto leading-relaxed mb-8">
            Collaborate County is an HMDA approved, TG RERA registered layout of 296 residential plots in Shabad, from 150 to 731 sq. yds. Compare plots, review the documents and visit the site with Bhuwanta.
          </p>
          <div className="mb-8">
            <p className="text-white/70 text-sm">HMDA L.P. No. {COLLABORATE_COUNTY.hmdaLpNumber} · TG RERA {COLLABORATE_COUNTY.reraNumber}</p>
            <p className="text-2xl sm:text-3xl font-bold text-brand-accent">From {COLLABORATE_PRICE_LABEL} per sq. yd.</p>
            <p className="text-sm text-white/70 mt-2">Get a written quote for your preferred size, facing and road width.</p>
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <Link
              href={COLLABORATE_COUNTY.layout3dPath}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-8 py-4 rounded-xl bg-gradient-to-r from-brand-primary to-brand-deep text-white border border-brand-gold/60 font-bold hover:shadow-xl hover:border-brand-gold transition-all shadow-md"
            >
              <Box className="w-5 h-5 text-brand-gold animate-pulse" /> View 3D Layout of Collaborate County
            </Link>
            <Link href="#book-visit" className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-8 py-4 rounded-xl btn-outline">
              Request Price &amp; Plot Details
            </Link>
            <TrackedWhatsAppAnchor href={whatsappUrl} className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-8 py-4 bg-white/10 border border-white/20 text-white font-bold rounded-xl hover:bg-white/20 transition-all">
              Chat With Us on WhatsApp
            </TrackedWhatsAppAnchor>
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
      <section id="book-visit" className="py-16 bg-white scroll-mt-28">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 grid lg:grid-cols-[0.85fr_1.15fr] gap-10">
          <div>
            <p className="text-sm font-bold uppercase tracking-widest text-brand-accent mb-3">Your next step</p>
            <h2 className="text-3xl font-bold text-brand-ink mb-5">Get a quote for Collaborate County</h2>
            <p className="text-brand-muted leading-relaxed">Enter your name and mobile number to request a callback about plots in Shabad.</p>
            <p className="text-sm text-brand-muted mt-5">On the call, share your budget and preferred plot size. Our team can check availability, provide a written cost breakdown and arrange a site visit.</p>
          </div>
          <div className="p-6 sm:p-8 rounded-2xl border border-brand-border bg-brand-paper">
            <ContactForm
              projectsList={[enquiryProject]}
              locationNames={[enquiryProject.location]}
              initialProject={enquiryProject.name}
              submitLabel="Request a callback"
              submittingLabel="Requesting a callback..."
              compact
            />
          </div>
        </div>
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
