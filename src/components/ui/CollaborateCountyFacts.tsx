import Link from 'next/link'
import { ArrowRight, Box, Check, MapPin, ShieldCheck } from 'lucide-react'
import {
  COLLABORATE_AMENITIES,
  COLLABORATE_COUNTY as c,
  COLLABORATE_DISTANCES,
  COLLABORATE_PRICE_LABEL,
} from '@/data/collaborateCounty'

/**
 * Collaborate County key facts, amenities and distances, rendered as plain server HTML so search engines and
 * AI assistants can read and quote them. Used on the Shabad landing page and the project page.
 */
export function CollaborateCountyFacts({
  showProjectLink = true,
  showAmenities = true,
}: {
  showProjectLink?: boolean
  /** Off on the project page, which already lists the project highlights from Sanity. */
  showAmenities?: boolean
}) {
  const facts = [
    { label: 'Location', value: `${c.locality}, ${c.district} district, ${c.state}` },
    { label: 'Starting price', value: `From ${COLLABORATE_PRICE_LABEL} per sq. yd.` },
    { label: 'HMDA layout approval', value: `L.P. No. ${c.hmdaLpNumber}` },
    { label: 'TG RERA registration', value: c.reraNumber },
    { label: 'Total plots', value: `${c.totalPlots} residential plots` },
    { label: 'Plot sizes', value: `${c.minSqYds} to ${c.maxSqYds} sq. yds` },
    { label: 'Roads', value: `${c.roadWidths} inside the layout, and a ${c.mainRoad}` },
    { label: 'Bank loans', value: 'Available' },
  ]

  return (
    <div>
      <h2 className="text-2xl sm:text-3xl font-bold text-brand-ink mb-2">{c.name} at a glance</h2>
      <p className="text-brand-muted leading-relaxed mb-6">
        {c.name} is an HMDA approved, TG RERA registered open plot layout in {c.locality}, offered by Bhuwanta Developers.
      </p>

      <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {facts.map((fact) => (
          <div key={fact.label} className="rounded-xl border border-brand-border bg-white p-4">
            <dt className="text-xs font-semibold uppercase tracking-widest text-brand-muted">{fact.label}</dt>
            <dd className="mt-1 font-bold text-brand-ink">{fact.value}</dd>
          </div>
        ))}
      </dl>

      <div className={`grid gap-8 mt-10 ${showAmenities ? 'md:grid-cols-2' : ''}`}>
        {showAmenities && (
        <div>
          <h3 className="text-lg font-bold text-brand-ink mb-4 flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-brand-accent" aria-hidden="true" /> Amenities and features
          </h3>
          <ul className="space-y-2.5">
            {COLLABORATE_AMENITIES.map((item) => (
              <li key={item} className="flex items-start gap-2 text-sm text-brand-ink">
                <span className="mt-0.5 w-4 h-4 rounded-full bg-brand-gold flex items-center justify-center shrink-0">
                  <Check className="w-3 h-3 text-white stroke-[3]" aria-hidden="true" />
                </span>
                {item}
              </li>
            ))}
          </ul>
        </div>
        )}
        <div>
          <h3 className="text-lg font-bold text-brand-ink mb-4 flex items-center gap-2">
            <MapPin className="w-5 h-5 text-brand-accent" aria-hidden="true" /> Distances from {c.name}
          </h3>
          <table className="w-full text-sm">
            <caption className="sr-only">Approximate distances from {c.name}, {c.locality}</caption>
            <tbody>
              {COLLABORATE_DISTANCES.map((d) => (
                <tr key={d.place} className="border-b border-brand-border last:border-0">
                  <th scope="row" className="py-2 pr-4 text-left font-medium text-brand-ink">{d.place}</th>
                  <td className="py-2 text-right whitespace-nowrap text-brand-muted">about {d.km} km</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-xs text-brand-muted">Distances are approximate. Check the route from the project entrance.</p>
        </div>
      </div>

      <div className="mt-8 flex flex-wrap gap-x-6 gap-y-3 text-sm font-semibold text-brand-primary">
        {showProjectLink && (
          <Link href={c.path} className="inline-flex items-center gap-1.5 hover:text-brand-accent">
            {c.name} project details <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        )}
        <Link href={c.layout3dPath} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 hover:text-brand-accent">
          <Box className="w-4 h-4" aria-hidden="true" /> 3D layout of {c.name}
        </Link>
        <a href={c.googleMapsUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 hover:text-brand-accent">
          <MapPin className="w-4 h-4" aria-hidden="true" /> {c.name} on Google Maps
        </a>
        <a href={c.reraPortalUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 hover:text-brand-accent">
          <ShieldCheck className="w-4 h-4" aria-hidden="true" /> Verify on Telangana RERA
        </a>
      </div>
    </div>
  )
}
