'use client'

import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import { attributedWhatsAppUrl } from '@/lib/lead-attribution'
import { parseShabadPlot, shabadWhatsAppMessage } from '@/lib/shabad-plot'
import { trackWhatsAppClick } from '@/lib/gtag'
import { contactButtonsOffForPath } from '@/lib/project-contact-visibility'

const WHATSAPP_NUMBER = '919666504405'

// Pre-fills a project/location-relevant WhatsApp message based on the page the
// visitor is actually on, instead of one generic message sitewide.
const PAGE_CONTEXT: Record<string, string> = {
  '/projects/sv-kanaka-maple-homes': 'S.V. Kanaka Maple Homes on the Warangal Highway',
  '/projects/tjr-township': 'TJR Township at Sangareddy Junction',
  '/projects/vaibhav-county': 'Vaibhav County in Sadashivpet',
  '/projects/vian-vally': 'Vian Vally in Shabad',
  '/shabad-open-plots': 'Collaborate County plots in Shabad',
  '/shadnagar-open-plots': 'plots near Shadnagar (and the nearby Vian Vally project in Shabad)',
  '/projects': 'your projects',
  '/about': 'Bhuwanta Developers',
  '/gallery': 'your projects',
}

function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
    </svg>
  )
}

export function WhatsAppFloat() {
  const pathname = usePathname()
  const [showingContactCard, setShowingContactCard] = useState(false)
  useEffect(() => {
    if (pathname !== '/shabad-open-plots' || typeof IntersectionObserver === 'undefined') return
    const card = document.getElementById('book-visit')
    if (!card) return
    // The card has its own WhatsApp link. Keep the floating shortcut off the form.
    const observer = new IntersectionObserver(([entry]) => setShowingContactCard(entry.isIntersecting))
    observer.observe(card)
    return () => observer.disconnect()
  }, [pathname])
  if (pathname === '/shabad-open-plots' && showingContactCard) return null
  if (contactButtonsOffForPath(pathname)) return null
  const context = PAGE_CONTEXT[pathname] || 'your projects'
  const message = `Hi Bhuwanta, I'm interested in investor pricing for ${context}. Please share details.`

  return (
    <div className="fixed bottom-4 right-4 sm:bottom-8 sm:right-6 z-40 flex flex-col items-end gap-2 sm:gap-3">
      {/* WhatsApp Button */}
      <button
        type="button"
        onClick={() => {
          trackWhatsAppClick()
          const plot = pathname === '/shabad-open-plots'
            ? parseShabadPlot(new URLSearchParams(window.location.search).get('plot'))
            : null
          const text = plot ? shabadWhatsAppMessage(plot) : message
          const whatsappUrl = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`
          window.open(attributedWhatsAppUrl(whatsappUrl), '_blank', 'noopener,noreferrer')
        }}
        aria-label="Chat With Us on WhatsApp"
        className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-[#25D366] flex items-center justify-center shadow-lg shadow-[#25D366]/30 hover:scale-110 hover:shadow-xl hover:shadow-[#25D366]/40 transition-all duration-300 cursor-pointer border-none outline-none"
      >
        <WhatsAppIcon className="w-6 h-6 sm:w-7 sm:h-7 text-white" />
      </button>
    </div>
  )
}
