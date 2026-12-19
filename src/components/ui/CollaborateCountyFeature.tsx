import Link from 'next/link'
import { ArrowUpRight, Box, MapPin } from 'lucide-react'
import { ProjectImageCarousel } from '@/components/ui/ProjectImageCarousel'
import { COLLABORATE_COUNTY as c, COLLABORATE_PRICE_LABEL } from '@/data/collaborateCounty'

/**
 * Homepage feature for Collaborate County, Bhuwanta's Shabad project: the key facts as crawlable text with
 * links to the project page, its 3D layout and the Shabad landing page.
 */
export function CollaborateCountyFeature({ images = [] }: { images?: string[] }) {
  const chips = [
    `From ${COLLABORATE_PRICE_LABEL} per sq. yd.`,
    `HMDA L.P. No. ${c.hmdaLpNumber}`,
    `TG RERA ${c.reraNumber}`,
    `${c.totalPlots} plots, ${c.minSqYds} to ${c.maxSqYds} sq. yds`,
    'Bank loans available',
  ]

  return (
    <section className="home-section py-16 sm:py-20" id="featured-project" aria-labelledby="featured-project-title">
      <div className="site-container grid gap-10 lg:grid-cols-[1.05fr_0.95fr] items-center">
        <div>
          <span className="eyebrow">Featured project · Shabad</span>
          <h2 id="featured-project-title" className="text-3xl sm:text-4xl font-bold text-brand-ink tracking-tight">
            {c.name}, <em className="text-brand-accent not-italic">{c.locality}</em>
          </h2>
          <p className="mt-5 text-brand-muted leading-relaxed max-w-xl">
            {c.totalPlots} HMDA approved, TG RERA registered open plots from {c.minSqYds} to {c.maxSqYds} sq. yds in{' '}
            {c.locality}, {c.district} district: about 8 km from the Sitarampur SEZ and about 18 km from Shadnagar town.
          </p>
          <ul className="mt-6 flex flex-wrap gap-2" aria-label={`${c.name} key facts`}>
            {chips.map((chip) => (
              <li key={chip} className="rounded-full border border-brand-border bg-white px-3 py-1.5 text-xs font-semibold text-brand-ink">
                {chip}
              </li>
            ))}
          </ul>
          <div className="mt-8 flex flex-col sm:flex-row gap-3">
            <Link href={c.path} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand-primary px-6 py-3 text-sm font-semibold text-white hover:bg-brand-deep transition-colors">
              View {c.name} <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <Link href={c.layout3dPath} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 border-brand-primary bg-brand-primary/10 px-6 py-3 text-sm font-semibold text-brand-primary hover:bg-brand-primary hover:text-white transition-colors">
              <Box className="w-4 h-4" aria-hidden="true" /> Explore the 3D layout
            </Link>
            <Link href="/shabad-open-plots" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 border-brand-primary bg-brand-primary/10 px-6 py-3 text-sm font-semibold text-brand-primary hover:bg-brand-primary hover:text-white transition-colors">
              <MapPin className="w-4 h-4" aria-hidden="true" /> Open plots in Shabad
            </Link>
          </div>
        </div>
        {/* A compact slideshow of the listing picture and the project's highlight photos, each shown whole;
            it opens the Project Highlights page. */}
        <Link
          href={`${c.path}/videos`}
          className="relative block w-full max-w-sm mx-auto lg:mr-0 aspect-[4/5] overflow-hidden rounded-2xl border border-brand-border bg-brand-deep"
          aria-label={`${c.name} project highlights`}
        >
          {images.length > 0 ? (
            <ProjectImageCarousel images={images} projectName={c.name} fit="contain" />
          ) : (
            <span className="absolute inset-0 flex items-center justify-center text-white/70 text-sm font-semibold">
              <MapPin className="w-5 h-5 mr-2" aria-hidden="true" /> {c.name}, {c.locality}
            </span>
          )}
        </Link>
      </div>
    </section>
  )
}
