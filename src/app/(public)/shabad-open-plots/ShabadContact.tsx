'use client'

import { useSyncExternalStore } from 'react'
import { MessageCircle } from 'lucide-react'
import { ShabadCall } from '@/app/(public)/shabad-open-plots/ShabadCall'
import { TrackedWhatsAppAnchor } from '@/components/ui/TrackedWhatsAppAnchor'
import { ContactForm } from '@/components/ui/ContactForm'
import { parseShabadPlot, shabadWhatsAppMessage } from '@/lib/shabad-plot'

function observePlot(update: () => void) {
  window.addEventListener('popstate', update)
  window.addEventListener('shabad-plot-cleared', update)
  return () => {
    window.removeEventListener('popstate', update)
    window.removeEventListener('shabad-plot-cleared', update)
  }
}

function readPlot() {
  return parseShabadPlot(new URLSearchParams(window.location.search).get('plot'))
}

function clearPlot() {
  const url = new URL(window.location.href)
  url.searchParams.delete('plot')
  window.history.replaceState(null, '', url)
  window.dispatchEvent(new window.Event('shabad-plot-cleared'))
}

export function ShabadContact({ enquiryProject }: { enquiryProject: { name: string; location: string } }) {
  // Keep the cached landing page and its normal contact options usable before hydration.
  const plot = useSyncExternalStore(observePlot, readPlot, () => null)
  const whatsappUrl = `https://wa.me/919666504405?text=${encodeURIComponent(shabadWhatsAppMessage(plot))}`
  return (
    <>
      <h2 className="text-[1.65rem] sm:text-3xl">{plot ? `Ask about Plot ${plot}` : 'Get prices or book a free visit'}</h2>
      <p className="mt-2 text-sm leading-relaxed text-brand-muted">
        {plot
          ? 'Ask Bhuwanta to confirm availability, the full price or a site visit at Collaborate County, Shabad.'
          : 'Ask for available plot numbers, facing and a written quote for Collaborate County, Shabad.'}
      </p>
      {plot && (
        <button type="button" onClick={clearPlot} className="min-h-11 text-sm font-semibold text-brand-primary underline underline-offset-4">
          Clear plot selection
        </button>
      )}
      <div className="mt-4 grid grid-cols-[1.35fr_1fr] gap-2">
        <ShabadCall />
        <TrackedWhatsAppAnchor href={whatsappUrl} className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-brand-primary px-1 text-sm font-semibold text-brand-primary hover:bg-white">
          <MessageCircle aria-hidden="true" className="size-4 shrink-0" /> WhatsApp
        </TrackedWhatsAppAnchor>
      </div>
      <div className="my-4 flex items-center gap-3 text-xs font-medium text-brand-muted">
        <span className="h-px flex-1 bg-brand-border" /> Or leave your details <span className="h-px flex-1 bg-brand-border" />
      </div>
      <span id="site-visit" className="block scroll-mt-28" />
      <span id="quote" className="block scroll-mt-28" />
      <ContactForm
        projectsList={[enquiryProject]}
        locationNames={[enquiryProject.location]}
        initialProject={enquiryProject.name}
        shabadPlot={plot}
        submitLabel="Request a callback"
        submittingLabel="Requesting a callback..."
        hideTitle
        compact
      />
    </>
  )
}
