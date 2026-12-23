'use client'

import { Phone } from 'lucide-react'

// Only this campaign landing page publishes a direct sales line. Do not add
// this number to shared phone settings, schema or the WhatsApp destination.
export function ShabadCall() {
  return (
    <a
      href="tel:+919000008479"
      className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl bg-brand-deep px-2 text-sm font-semibold text-white hover:bg-brand-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
      onClick={() => {
        // A dialler open is engagement. Only a confirmed lead is a conversion.
        try {
          window.gtag?.('event', 'phone_click', {
            send_to: 'G-98QJJZ5DCG',
            project_group: 'collaborate_county',
            contact_method: 'phone',
          })
        } catch {
          // The native tel link works even when analytics is unavailable.
        }
      }}
    >
      <Phone className="size-4 shrink-0" aria-hidden="true" />
      <span>Call <span className="whitespace-nowrap">90000 08479</span></span>
    </a>
  )
}
