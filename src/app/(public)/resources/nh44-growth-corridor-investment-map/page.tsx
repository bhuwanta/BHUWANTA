import { Metadata } from 'next'
import Link from 'next/link'
import { MapPin } from 'lucide-react'
import { JsonLd, buildBreadcrumbSchema } from '@/components/seo/JsonLd'
import { PageBanner } from '@/components/ui/PageBanner'
import { GatedResource } from '@/components/ui/GatedResource'
import { CtaSection } from '@/components/ui/CtaSection'
import { buildStaticOgMetadata } from '@/lib/seo'
import { COLLABORATE_COUNTY as cc, COLLABORATE_PRICE_LABEL } from '@/data/collaborateCounty'

export const metadata: Metadata = buildStaticOgMetadata({
  title: 'NH-44 Growth Corridor Investment Guide | Bhuwanta',
  description: "The NH-44 Bangalore Highway corridor south of Hyderabad: Shabad, Kothur and Shadnagar, its infrastructure drivers, and Bhuwanta's HMDA approved plots on sale.",
  url: 'https://bhuwanta.com/resources/nh44-growth-corridor-investment-map',
  ogTitle: 'NH-44 Growth Corridor',
  ogSubtitle: 'Free Investment Guide: Shabad & Shadnagar',
})

type Waypoint = {
  name: string
  note: string
  hasInventory: boolean
  /** Project page for a waypoint where Bhuwanta has plots on sale. */
  href?: string
  linkLabel?: string
}

// Only projects on sale are named here. Shabad used to point to Vian Valley, which is no longer on the site,
// and Kothur was marked as having no inventory although Arudra is on sale there.
const waypoints: Waypoint[] = [
  {
    name: 'Shabad',
    note: `${cc.name}: HMDA approved, TG RERA registered, ${cc.totalPlots} plots from ${COLLABORATE_PRICE_LABEL} per sq. yd. Shabad lies west of NH-44, about 18 km from Shadnagar town.`,
    hasInventory: true,
    href: cc.path,
    linkLabel: `View ${cc.name}`,
  },
  {
    name: 'Kothur',
    note: 'Arudra Exotica Earthstay Villas: HMDA approved villa plots near Kothur, on NH-44.',
    hasInventory: true,
    href: '/projects/arudra',
    linkLabel: 'View Arudra',
  },
  { name: 'Shadnagar', note: 'The larger neighbouring town on NH-44, with higher search demand; no Bhuwanta layout in the town itself', hasInventory: false },
  { name: 'Balanagar / Kammadanam', note: 'Micro-locations within the broader Shadnagar belt', hasInventory: false },
]

const drivers = [
  {
    title: 'NH-44 Bangalore Highway',
    body: 'The corridor\'s core connectivity asset, a national highway running south from the Outer Ring Road at Shamshabad, past Kothur and Shadnagar, toward Bangalore. Shabad sits west of the highway, about 18 km from Shadnagar town.',
  },
  {
    title: 'Regional Ring Road (RRR)',
    body: 'A Telangana government infrastructure project intended to improve connectivity around Hyderabad\'s outer periphery. Large infrastructure projects like this typically take years to move from announcement to completion, treat it as directional context, not a near-term guarantee.',
  },
  {
    title: 'Microsoft Data Center Investment',
    body: 'Microsoft has publicly announced data center investment in the broader southwest Hyderabad region, which is relevant context for the corridor\'s long-term profile.',
  },
  {
    title: 'Metro Extension Proposals',
    body: 'There has been public discussion of metro extension proposals reaching further into this side of the city. Proposals of this kind can take years to move from discussion to funded construction, treat as a long-term possibility, not a committed timeline.',
  },
]

export default function Nh44CorridorGuidePage() {
  const siteUrl = 'https://bhuwanta.com'
  const pageUrl = `${siteUrl}/resources/nh44-growth-corridor-investment-map`
  const breadcrumb = buildBreadcrumbSchema([
    { name: 'Home', url: siteUrl },
    { name: 'NH-44 Growth Corridor Investment Guide', url: pageUrl },
  ])

  return (
    <>
      <JsonLd data={breadcrumb} />

      <PageBanner
        title={<>NH-44 Growth Corridor <span className="text-brand-accent">Investment Guide</span></>}
        subtitle="Key towns, infrastructure drivers, and where Bhuwanta has verified inventory today"
      />

      <section className="py-16 bg-white">
        <div className="max-w-3xl mx-auto px-4 sm:px-6">
          {/* The waypoints, and which Bhuwanta projects are on sale at each, are public so search engines and AI
              assistants can read them; the infrastructure drivers stay behind the form. */}
          <h2 className="text-2xl font-bold text-brand-ink mb-5">The corridor at a glance</h2>
          <p className="text-brand-muted leading-relaxed mb-6">
            NH-44, the Bangalore Highway, runs south from the Outer Ring Road at Shamshabad, past Kothur and
            Shadnagar. Bhuwanta has two projects on sale along the corridor:{' '}
            <Link href={cc.path} className="font-semibold text-brand-primary hover:text-brand-accent">{cc.name}</Link> in
            Shabad, west of the highway, and{' '}
            <Link href="/projects/arudra" className="font-semibold text-brand-primary hover:text-brand-accent">Arudra Exotica Earthstay Villas</Link>{' '}
            near Kothur.
          </p>
          <div className="space-y-4 mb-6">
            {waypoints.map((wp) => (
              <div key={wp.name} className="flex items-start gap-3 p-4 rounded-xl bg-brand-paper border border-brand-border">
                <MapPin className={`w-5 h-5 shrink-0 mt-0.5 ${wp.hasInventory ? 'text-brand-accent' : 'text-brand-muted'}`} />
                <div>
                  <h3 className="font-bold text-brand-ink">{wp.name}</h3>
                  <p className="text-sm text-brand-muted">{wp.note}</p>
                  {wp.href && (
                    <Link href={wp.href} className="mt-1 inline-block text-sm font-semibold text-brand-primary hover:text-brand-accent">
                      {wp.linkLabel}
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
          <p className="text-sm text-brand-muted mb-12">
            The full guide covers the corridor&apos;s four infrastructure drivers:{' '}
            {drivers.map((driver) => driver.title).join(', ')}.
          </p>
          <GatedResource
            resourceName="NH-44 Growth Corridor Investment Map"
            teaser="Enter your name and mobile number to unlock the full breakdown of the corridor's infrastructure drivers, free, no obligation."
          >
            <div className="space-y-12">
              <div>
                <h2 className="text-xl font-bold text-brand-primary mb-6">Infrastructure Drivers</h2>
                <div className="space-y-6">
                  {drivers.map((driver, i) => (
                    <div key={i}>
                      <h3 className="font-bold text-brand-ink mb-1">{driver.title}</h3>
                      <p className="text-sm text-brand-muted leading-relaxed">{driver.body}</p>
                    </div>
                  ))}
                </div>
              </div>

              <p className="text-sm text-brand-muted border-t border-brand-border pt-6">
                This guide reflects publicly available information as of 2026 and is not a guarantee of
                future appreciation. For the live, verified projects on this corridor, see{' '}
                <Link href={cc.path} className="font-semibold text-brand-primary hover:text-brand-accent">{cc.name} in Shabad</Link>{' '}
                and{' '}
                <Link href="/projects/arudra" className="font-semibold text-brand-primary hover:text-brand-accent">Arudra near Kothur</Link>,
                or read the full{' '}
                <Link href="/blog/shabad-vs-shadnagar-investment-comparison" className="font-semibold text-brand-primary hover:text-brand-accent">Shabad vs Shadnagar comparison</Link>.
              </p>
            </div>
          </GatedResource>
        </div>
      </section>

      <CtaSection />
    </>
  )
}
