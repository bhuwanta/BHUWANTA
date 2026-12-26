import type { Metadata } from 'next'
import Link from 'next/link'
import { ShabadContact } from '@/app/(public)/shabad-open-plots/ShabadContact'
import { TrustStrip } from '@/components/ui/TrustStrip'
import { cache } from 'react'
import { MapPin, ArrowRight, FileCheck2, IndianRupee, CalendarCheck, Box } from 'lucide-react'
import { sanityFetch, projectByNameQuery } from '@/lib/sanity'
import { getSiteUrl } from '@/lib/site-url'
import { JsonLd, buildBreadcrumbSchema, buildFaqSchema, buildRealEstateListingSchema } from '@/components/seo/JsonLd'
import { ShabadMedia } from '@/app/(public)/shabad-open-plots/ShabadMedia'
import { CollaborateCountyFacts } from '@/components/ui/CollaborateCountyFacts'
import { COLLABORATE_COMMON_SIZES, COLLABORATE_COUNTY, COLLABORATE_FAQS, COLLABORATE_MIN_PLOT_BASE_LABEL, COLLABORATE_PRICE_LABEL, COLLABORATE_PRICE_PER_SQ_YD, COLLABORATE_SUMMARY } from '@/data/collaborateCounty'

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

const title = 'Open Plots for Sale in Shabad | Collaborate County | Bhuwanta'
const inr = new Intl.NumberFormat('en-IN')
const description = `Compare 150, 167 and 200 sq. yd. plots at Collaborate County in Shabad from ${COLLABORATE_PRICE_LABEL} per sq. yd. Request a quote or a site visit with Bhuwanta.`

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
    answer: 'Yes. Choose Book a site visit, pick a date and select morning or afternoon. Bhuwanta will call to confirm the time and meeting point for your free visit to Collaborate County in Shabad. Please wait for confirmation before travelling.',
  },
]

export default async function ShabadOpenPlotsPage() {
  const project = await getProject()
  const siteUrl = getSiteUrl()
  const pageUrl = `${siteUrl}/shabad-open-plots`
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
      <section className="relative overflow-hidden bg-brand-deep luxury-bg-grid-white pt-20 pb-9 sm:pt-32 sm:pb-14">
        <div className="relative z-10 mx-auto grid max-w-6xl items-center gap-x-12 gap-y-5 px-4 sm:px-6 lg:grid-cols-[1fr_1.08fr]">
          <div className="text-white">
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-brand-gold sm:tracking-[0.14em]">
              <MapPin className="size-4 shrink-0" aria-hidden="true" /> Shabad · {COLLABORATE_COUNTY.district}, {COLLABORATE_COUNTY.state}
            </p>
            <h1 className="mt-2 text-[clamp(1.625rem,8vw,2rem)] text-balance sm:mt-3 sm:text-5xl lg:text-[3.35rem]">
              Shabad open plots for sale <span className="block text-brand-gold">Collaborate County</span>
            </h1>
            <p className="mt-2 max-w-lg text-sm leading-relaxed text-white/85 sm:text-base">
              Compare 150, 167 and 200 sq. yd. plots.
            </p>
            <div className="mt-3 mb-2 border-l-2 border-brand-gold pl-4 sm:mt-6 sm:mb-4">
              <p className="text-xl font-semibold sm:text-2xl">From {COLLABORATE_PRICE_LABEL} per sq. yd.</p>
              <p className="mt-1 text-sm text-white/90">
                At this rate, {COLLABORATE_COUNTY.minSqYds} sq. yds cost {COLLABORATE_MIN_PLOT_BASE_LABEL} before registration and other charges.
              </p>
              <a href="#plot-prices" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-brand-gold underline underline-offset-4">
                Compare prices by plot size <ArrowRight className="size-4" aria-hidden="true" />
              </a>
            </div>
            <div className="text-xs leading-relaxed text-white/85 sm:text-sm">
              <p>HMDA approved · L.P. No. {COLLABORATE_COUNTY.hmdaLpNumber}</p>
              <a className="inline-block underline underline-offset-4" href={COLLABORATE_COUNTY.reraPortalUrl} target="_blank" rel="noopener noreferrer">
                TG RERA registered · {COLLABORATE_COUNTY.reraNumber}
              </a>
            </div>
          </div>
          <div id="book-visit" className="min-w-0 scroll-mt-24 rounded-2xl bg-brand-paper px-4 py-5 text-brand-ink sm:p-7">
            <ShabadContact enquiryProject={enquiryProject} />
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm font-semibold text-white lg:col-span-2">
            <p className="w-full font-normal leading-relaxed text-white/85">Collaborate County is about 3 km from Shabad Mandal headquarters and 18 km from Shadnagar.</p>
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

      <section id="plot-prices" aria-labelledby="plot-price-heading" className="scroll-mt-24 bg-brand-paper px-4 py-10 sm:px-6 sm:py-14">
        <div className="mx-auto max-w-4xl">
          <h2 id="plot-price-heading" className="text-2xl font-bold text-brand-ink sm:text-3xl">Compare Shabad plot prices</h2>
          <p className="mt-2 text-sm leading-relaxed text-brand-muted sm:text-base">
            These estimates use rounded plot sizes from the Collaborate County brochure and the starting rate of {COLLABORATE_PRICE_LABEL} per sq. yd.
            Registration and other charges are extra.
          </p>
          <table className="mt-5 w-full text-left text-sm tabular-nums text-brand-ink sm:text-base">
            <caption className="sr-only">Estimated land costs for three common plot sizes in Shabad</caption>
            <thead>
              <tr className="border-b border-brand-border text-brand-muted">
                <th scope="col" className="pb-3 pr-2 font-medium">Area</th>
                <th scope="col" className="pb-3 font-medium">Dimensions</th>
                <th scope="col" className="pb-3 pl-2 text-right font-medium">Land cost</th>
              </tr>
            </thead>
            <tbody>
              {COLLABORATE_COMMON_SIZES.map(({ sqYds, dimensions }) => (
                <tr key={sqYds} className="border-b border-brand-border">
                  <th scope="row" className="py-3 pr-2 font-medium">{sqYds} sq. yds</th>
                  <td className="py-3">{dimensions}</td>
                  <td className="py-3 pl-2 text-right font-semibold">₹{inr.format(sqYds * COLLABORATE_PRICE_PER_SQ_YD)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-4 text-sm leading-relaxed text-brand-muted">
            Ask Bhuwanta to confirm the plot number, facing, actual area and total price in writing.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2">
            <a href="#site-visit" className="btn-solid inline-flex min-h-12 items-center gap-2 rounded-xl px-5">
              <CalendarCheck className="size-5" aria-hidden="true" /> Book a site visit
            </a>
            <a href="#quote" className="inline-flex min-h-11 items-center gap-2 font-semibold text-brand-primary underline underline-offset-4">
              Request a written quote <ArrowRight className="size-4" aria-hidden="true" />
            </a>
          </div>
          {project?.images?.length ? (
            <ShabadMedia images={project.images} videoUrl={project.videoUrl} youtubeUrl={project.youtubeUrl} />
          ) : null}
        </div>
      </section>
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
        <a className="btn-solid mt-5 inline-flex min-h-12 items-center gap-2 rounded-xl px-6" href="#quote">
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
