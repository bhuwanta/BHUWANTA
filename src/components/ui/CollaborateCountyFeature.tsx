import Link from 'next/link'
import { ArrowUpRight, Box, MapPin } from 'lucide-react'
import { SanityImage } from '@/components/ui/SanityImage'
import { displayImageSize } from '@/lib/image-display'
import { COLLABORATE_COUNTY as c, COLLABORATE_PRICE_LABEL } from '@/data/collaborateCounty'

/**
 * Homepage feature for Collaborate County, Bhuwanta's Shabad project: the key facts as crawlable text with
 * links to the project page, its 3D layout and the Shabad landing page.
 */
export function CollaborateCountyFeature({ imageUrl }: { imageUrl?: string }) {
  // The frame takes the image's own proportions. A fixed 4:3 frame cropped a third off the 2:1 project
  // graphic, cutting through the family and the stat cards printed on it.
  const size = displayImageSize(imageUrl)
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
            <Link href={c.path} className="btn-outline inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-6 py-3 text-sm font-semibold">
              View {c.name} <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <Link href={c.layout3dPath} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-6 py-3 text-sm font-semibold text-brand-primary hover:text-brand-accent">
              <Box className="w-4 h-4" aria-hidden="true" /> Explore the 3D layout
            </Link>
            <Link href="/shabad-open-plots" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-6 py-3 text-sm font-semibold text-brand-primary hover:text-brand-accent">
              <MapPin className="w-4 h-4" aria-hidden="true" /> Open plots in Shabad
            </Link>
          </div>
        </div>
        <Link
          href={c.path}
          className="relative block overflow-hidden rounded-2xl border border-brand-border bg-brand-deep"
          style={{ aspectRatio: size ? `${size.width} / ${size.height}` : '4 / 3' }}
          aria-label={`${c.name} project page`}
        >
          {imageUrl ? (
            <SanityImage
              src={imageUrl}
              alt={`${c.name} open plot layout in ${c.locality}`}
              fill
              sizes="(max-width: 1024px) 100vw, 45vw"
              className={size ? 'object-cover' : 'object-contain'}
            />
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
