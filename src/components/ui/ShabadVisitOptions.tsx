'use client'

import { useEffect } from 'react'
import { CalendarDays } from 'lucide-react'
import { parseShabadPlot } from '@/lib/shabad-plot'
import { shabadVisitBounds, type ShabadVisit } from '@/lib/shabad-visit'
import { COLLABORATE_COMMON_SIZES } from '@/data/collaborateCounty'

export function ShabadVisitOptions({ visit, onChange, disabled, plot, previous }: {
  visit: boolean
  onChange: (visit: boolean) => void
  disabled: boolean
  plot?: string | null
  previous?: ShabadVisit
}) {
  useEffect(() => {
    function readLink() {
      const { hash, search } = window.location
      if (hash === '#book-visit') {
        // The main price ad and the 3D layout use the same legacy anchor as
        // the visit sitelink. Only the price ad includes this campaign tag.
        // Read this link, not stored attribution from an earlier visit.
        const query = new URLSearchParams(search)
        const priceAd = query.get('utm_campaign') === 'collaborate_county_shabad_search'
        onChange(!priceAd && !parseShabadPlot(query.get('plot')))
      } else if (hash === '#site-visit' || hash === '#quote' || !hash) {
        onChange(hash === '#site-visit')
      }
    }
    readLink()
    window.addEventListener('hashchange', readLink)
    window.addEventListener('popstate', readLink)
    return () => {
      window.removeEventListener('hashchange', readLink)
      window.removeEventListener('popstate', readLink)
    }
  }, [onChange])

  function choose(next: boolean) {
    const url = new URL(window.location.href)
    url.hash = next ? 'site-visit' : 'quote'
    window.history.replaceState(null, '', url)
    onChange(next)
  }

  // Visit fields mount after the fragment is read in the browser. Only the
  // listed sizes may be preselected, independently of any 3D plot reference.
  const linkedSize = visit && typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('size') : null
  const initialSize = COLLABORATE_COMMON_SIZES.find(({ sqYds }) => String(sqYds) === linkedSize)

  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-4 text-sm text-brand-ink">
      <legend className="sr-only">How can we help you?</legend>
      <div className="grid grid-cols-[1fr_1.35fr] gap-1 rounded-xl border border-brand-border bg-white p-1">
        {[false, true].map(isVisit => (
          <button
            key={String(isVisit)} type="button" aria-pressed={visit === isVisit}
            onClick={() => choose(isVisit)}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-1 font-semibold text-brand-primary hover:bg-brand-soft aria-pressed:bg-brand-deep aria-pressed:text-white"
          >
            {isVisit && <CalendarDays className="hidden size-4 shrink-0 min-[375px]:block" aria-hidden="true" />}
            {isVisit ? 'Book a site visit' : 'Get a quote'}
          </button>
        ))}
      </div>
      {visit && (
        <>
          <div className={plot ? '' : 'grid min-w-0 gap-3 sm:grid-cols-2'}>
            <label className="block min-w-0 font-medium">
              Preferred date <span aria-hidden="true" className="text-red-600">*</span>
              <input name="visitDate" type="date" required {...shabadVisitBounds()} defaultValue={previous?.date}
                className="mt-1 block min-h-12 w-full min-w-0 max-w-full appearance-none rounded-lg border border-brand-border bg-white px-2 text-base font-normal focus:ring-2 focus:ring-brand-gold" />
            </label>
            {!plot && (
              <label className="block min-w-0 font-medium">
                Plot size (optional)
                <select name="visitSize" defaultValue={previous?.size ?? (previous ? '' : initialSize?.sqYds ?? '')}
                  className="mt-1 block min-h-12 w-full rounded-lg border border-brand-border bg-white px-2 text-base font-normal focus:ring-2 focus:ring-brand-gold">
                  <option value="">Help me choose</option>
                  {COLLABORATE_COMMON_SIZES.map(({ sqYds }) => <option key={sqYds} value={sqYds}>{sqYds} sq yd</option>)}
                </select>
              </label>
            )}
          </div>
          <fieldset className="min-w-0">
            <legend className="mb-1 font-medium">Preferred time (IST) <span aria-hidden="true" className="text-red-600">*</span></legend>
            <div className="grid grid-cols-2 gap-2">
              {(['morning', 'afternoon'] as const).map(period => (
                <label key={period} className="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-brand-border bg-white has-checked:border-brand-primary has-checked:bg-brand-soft">
                  <input type="radio" name="visitPeriod" value={period} required defaultChecked={previous?.period === period}
                    className="size-4 accent-brand-primary" />
                  {period === 'morning' ? 'Morning' : 'Afternoon'}
                </label>
              ))}
            </div>
          </fieldset>
          <p className="text-sm leading-snug text-brand-muted">
            Please wait for Bhuwanta to call and confirm your time and meeting point before travelling to Shabad.
          </p>
        </>
      )}
    </fieldset>
  )
}
