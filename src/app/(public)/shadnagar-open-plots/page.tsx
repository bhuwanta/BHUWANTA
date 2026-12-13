import { Metadata } from 'next'
import Link from 'next/link'
import { MapPin, Check } from 'lucide-react'
import { sanityFetch, projectByNameQuery } from '@/lib/sanity'
import { JsonLd, buildBreadcrumbSchema, buildFaqSchema } from '@/components/seo/JsonLd'
import { ProjectImageCarousel } from '@/components/ui/ProjectImageCarousel'
import { TrustStrip } from '@/components/ui/TrustStrip'
import { TrackedWhatsAppAnchor } from '@/components/ui/TrackedWhatsAppAnchor'
import { COLLABORATE_COUNTY, COLLABORATE_PRICE_LABEL } from '@/data/collaborateCounty'

// Collaborate County supplies this page's photos and highlights. The old 'VIAN VALLY' lookup matched nothing
// (the CMS name is VIAN VALLEY, and that project is switched off on the website), so the page showed neither.
const PROJECT_NAME = COLLABORATE_COUNTY.sanityName
const WHATSAPP_NUMBER = '919666504405'

interface ProjectData {
  images?: string[]
  videoUrl?: string
  youtubeUrl?: string
  projectHighlights?: string[]
  approvalBadge?: string
}

export const revalidate = 60

const PAGE_TITLE = 'Plots Near Shadnagar, NH-44 Corridor | Bhuwanta'
const PAGE_DESCRIPTION = 'Looking near Shadnagar? Collaborate County, our HMDA approved and TG RERA registered plot layout in Shabad, is about 18 km from Shadnagar town.'
const PAGE_URL = 'https://bhuwanta.com/shadnagar-open-plots'

export async function generateMetadata(): Promise<Metadata> {
  const project = await sanityFetch<ProjectData | null>({
    query: projectByNameQuery,
    params: { name: PROJECT_NAME },
    tags: ['projects'],
  }).catch(() => null)

  const ogImage = project?.images?.[0]
    || `https://bhuwanta.com/api/og?title=${encodeURIComponent('Plots Near Shadnagar')}&subtitle=${encodeURIComponent('Collaborate County, Shabad: about 18 km away')}`

  return {
    title: { absolute: PAGE_TITLE },
    description: PAGE_DESCRIPTION,
    alternates: { canonical: PAGE_URL },
    openGraph: {
      title: PAGE_TITLE,
      description: PAGE_DESCRIPTION,
      url: PAGE_URL,
      type: 'website',
      images: [{ url: ogImage, width: 1200, height: 630 }],
    },
    twitter: {
      card: 'summary_large_image',
      title: PAGE_TITLE,
      description: PAGE_DESCRIPTION,
      images: [ogImage],
    },
  }
}

const faqs = [
  {
    question: 'Does Bhuwanta have plots for sale in Shadnagar itself?',
    answer: 'Not currently. Bhuwanta\'s projects in the area are in Shabad, a separate town southwest of Hyderabad: Collaborate County, about 18 km from Shadnagar town, and Vian Valley. We\'d rather point you to real, approved inventory nearby than list something we don\'t have.',
  },
  {
    question: 'Is Shadnagar a good area to invest in 2026?',
    answer: 'Shadnagar sits on the NH-44 Bangalore Highway corridor southwest of Hyderabad and is part of the same broader growth belt as Shabad. See our comparison of the two towns for a fuller picture before deciding where to invest.',
  },
  {
    question: 'Which HMDA approved Bhuwanta projects are near Shadnagar?',
    answer: `Collaborate County in Shabad is HMDA approved (L.P. No. ${COLLABORATE_COUNTY.hmdaLpNumber}) and TG RERA registered (${COLLABORATE_COUNTY.reraNumber}), with ${COLLABORATE_COUNTY.totalPlots} plots from ${COLLABORATE_PRICE_LABEL} per sq. yd., about 18 km from Shadnagar town. Arudra, near Kothur on the Bangalore Highway (NH-44), is also an HMDA approved Bhuwanta layout.`,
  },
]

export default async function ShadnagarOpenPlotsPage() {
  const project = await sanityFetch<ProjectData | null>({
    query: projectByNameQuery,
    params: { name: PROJECT_NAME },
    tags: ['projects'],
  }).catch(() => null)

  const siteUrl = 'https://bhuwanta.com'
  const pageUrl = `${siteUrl}/shadnagar-open-plots`
  const waMessage = encodeURIComponent('Hi Bhuwanta, I was looking at plots near Shadnagar. Can you tell me about Collaborate County in Shabad and current prices?')
  const whatsappUrl = `https://wa.me/${WHATSAPP_NUMBER}?text=${waMessage}`

  const breadcrumb = buildBreadcrumbSchema([
    { name: 'Home', url: siteUrl },
    { name: 'Plots Near Shadnagar', url: pageUrl },
  ])
  const faqSchema = buildFaqSchema(faqs)

  return (
    <>
      <JsonLd data={[breadcrumb, faqSchema]} />

      {/* Hero */}
      <section className="relative overflow-hidden bg-brand-deep luxury-bg-grid-white pt-32 sm:pt-40 pb-16 sm:pb-20">
        <div className="absolute top-0 right-0 w-[600px] h-[600px] bg-brand-gold/10 rounded-full blur-[150px]" />
        <div className="max-w-5xl mx-auto px-4 relative z-10 text-center">
          <span className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-brand-gold/10 text-brand-accent text-xs font-semibold uppercase tracking-widest border border-brand-gold/20 mb-6">
            <MapPin className="w-3.5 h-3.5" /> Shadnagar &amp; NH-44 Corridor
          </span>
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-white tracking-tight mb-6">
            Plots Near Shadnagar / NH-44: <span className="text-brand-accent">Curated HMDA &amp; DTCP Options</span>
          </h1>
          <p className="text-base sm:text-lg text-white/70 max-w-2xl mx-auto leading-relaxed mb-8">
            We don&apos;t have plots for sale in Shadnagar itself yet. What we do have is Collaborate County in Shabad, about 18 km from Shadnagar town: {COLLABORATE_COUNTY.totalPlots} HMDA approved, TG RERA registered plots with clear legal documentation.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <Link href="/shabad-open-plots#book-visit" className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-8 py-4 rounded-xl btn-outline">
              Request Price & Plot Details
            </Link>
            <TrackedWhatsAppAnchor href={whatsappUrl} className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-8 py-4 bg-white/10 border border-white/20 text-white font-bold rounded-xl hover:bg-white/20 transition-all">
              Chat With Us on WhatsApp
            </TrackedWhatsAppAnchor>
          </div>
        </div>
      </section>

      <TrustStrip />

      {/* Honest positioning */}
      <section className="py-16 bg-white">
        <div className="max-w-4xl mx-auto px-4 sm:px-6">
          <h2 className="text-2xl sm:text-3xl font-bold text-brand-ink mb-6">Bhuwanta Projects Near Shadnagar</h2>
          <p className="text-brand-muted leading-relaxed mb-6">
            Shadnagar and Shabad are separate towns south and southwest of Hyderabad. Shadnagar is associated with NH-44; access to a Shabad project depends on its own approach roads. We&apos;d rather be direct about this than stretch the truth: Bhuwanta doesn&apos;t currently have plots for sale in Shadnagar itself. What we do have, in the wider region, is{' '}
            <Link href={COLLABORATE_COUNTY.path} className="font-semibold text-brand-primary hover:text-brand-accent">Collaborate County</Link>{' '}
            in Shabad: HMDA L.P. No. {COLLABORATE_COUNTY.hmdaLpNumber}, TG RERA {COLLABORATE_COUNTY.reraNumber}, {COLLABORATE_COUNTY.totalPlots} plots from {COLLABORATE_COUNTY.minSqYds} to {COLLABORATE_COUNTY.maxSqYds} sq. yds, about 18 km from Shadnagar town (approximate). Bhuwanta&apos;s other Shabad layout is Vian Valley; see{' '}
            <Link href="/shabad-open-plots" className="font-semibold text-brand-primary hover:text-brand-accent">open plots in Shabad</Link>.
          </p>
          <p className="text-brand-muted leading-relaxed">
            If your interest is specifically Shadnagar, we&apos;d encourage you to compare the two towns directly: see our{' '}
            <Link href="/blog/shabad-vs-shadnagar-investment-comparison" className="font-semibold text-brand-primary hover:text-brand-accent">Shabad vs Shadnagar comparison</Link>{' '}
            and our{' '}
            <Link href="/blog/open-plots-shadnagar-growth-story-2026" className="font-semibold text-brand-primary hover:text-brand-accent">Shadnagar growth story</Link>{' '}
, before deciding whether the nearby Shabad corridor works for your goals. You may also find our free{' '}
            <Link href="/resources/nh44-growth-corridor-investment-map" className="font-semibold text-brand-primary hover:text-brand-accent">NH-44 Growth Corridor Investment Guide</Link>{' '}
            useful before deciding.
          </p>

          {project?.images && project.images.length > 0 && (
            <div className="mt-10 rounded-2xl overflow-hidden border border-brand-border aspect-[16/9] relative bg-brand-soft">
              <ProjectImageCarousel images={project.images} projectName="Collaborate County" videoUrl={project.videoUrl} youtubeUrl={project.youtubeUrl} />
            </div>
          )}

          {project?.projectHighlights && project.projectHighlights.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-3 gap-x-4 mt-10 pt-8 border-t border-brand-border text-sm font-medium text-brand-ink">
              {project.projectHighlights.map((highlight, i) => (
                <div key={i} className="flex items-center gap-2">
                  <div className="w-4 h-4 rounded-full bg-brand-gold flex items-center justify-center shrink-0">
                    <Check className="w-3 h-3 text-white stroke-[3]" />
                  </div>
                  {highlight}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* FAQ */}
      <section className="py-16 bg-brand-paper">
        <div className="max-w-4xl mx-auto px-4 sm:px-6">
          <h2 className="text-2xl font-bold text-brand-primary mb-8">Frequently Asked Questions</h2>
          <div className="space-y-6">
            {faqs.map((faq, i) => (
              <div key={i}>
                <h3 className="text-lg font-bold text-brand-ink mb-2">{faq.question}</h3>
                <p className="text-brand-muted leading-relaxed">{faq.answer}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  )
}
