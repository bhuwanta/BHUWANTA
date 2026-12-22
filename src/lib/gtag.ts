// This Ads action records saved enquiries only. Clicks are separate GA events.
const LEAD_CONVERSION_SEND_TO = 'AW-18301435119/N10ICO3ygPscEO_55pZE'
const ANALYTICS_SEND_TO = 'G-98QJJZ5DCG'

type EnquiryStep = 'start' | 'otp_requested' | 'otp_sent' | 'otp_failed' |
  'otp_verified' | 'verification_failed' | 'submission_started' |
  'submission_failed' | 'submission_succeeded'

/** Diagnostic events only: never send contact values, OTPs or raw errors. */
export function trackEnquiryStep(step: EnquiryStep, form: 'contact' | 'popup') {
  if (typeof window === 'undefined') return
  try {
    window.dataLayer = window.dataLayer || []
    // eslint-disable-next-line prefer-rest-params
    window.gtag = window.gtag || function () { window.dataLayer!.push(arguments) }
    const path = window.location?.pathname?.replace(/\/$/, '')
    const project = path === '/projects/arudra' ? 'arudra' :
      path === '/shabad-open-plots' || path === '/projects/collaborate-county' ? 'collaborate_county' : 'other'
    window.gtag('event', `enquiry_${step}`, {
      send_to: ANALYTICS_SEND_TO,
      form_id: form,
      project_group: project,
    })
  } catch {
    // Analytics must never prevent an enquiry from being submitted.
  }
}

declare global {
  interface Window {
    dataLayer?: unknown[]
    gtag?: (...args: unknown[]) => void
  }
}

/** Only for confirmed saves. A callback indicates tag processing, not Ads attribution. */
export function fireLeadConversion(leadId?: string): Promise<void> {
  if (typeof window === 'undefined' || !leadId?.trim()) return Promise.resolve()
  return new Promise(resolve => {
    // A blocked or slow tag must never strand the buyer on a submitted form.
    const timeoutMs = 1200
    const timer = setTimeout(resolve, timeoutMs)
    const finish = () => {
      clearTimeout(timer)
      resolve()
    }
    try {
      window.dataLayer = window.dataLayer || []
      // Google tag's bootstrap queues IArguments, not a plain data-layer event object.
      // eslint-disable-next-line prefer-rest-params
      window.gtag = window.gtag || function () { window.dataLayer!.push(arguments) }
      window.gtag('event', 'conversion', {
        send_to: LEAD_CONVERSION_SEND_TO,
        transaction_id: leadId,
        event_callback: finish,
        event_timeout: timeoutMs,
      })
    } catch {
      finish()
    }
  })
}

/** A requested document is engagement, not the primary sales-enquiry action. */
export function trackDocumentDownload(leadId?: string) {
  if (typeof window === 'undefined' || !leadId) return
  try {
    window.dataLayer = window.dataLayer || []
    // Google tag's bootstrap queues IArguments, not a plain data-layer event object.
    // eslint-disable-next-line prefer-rest-params
    window.gtag = window.gtag || function () { window.dataLayer!.push(arguments) }
    window.gtag('event', 'document_download', { transaction_id: leadId })
  } catch {
    // Document access must not depend on analytics availability.
  }
}

/** Opening WhatsApp does not establish that the visitor sent a message. */
export function trackWhatsAppClick() {
  if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
    window.gtag('event', 'whatsapp_click', { contact_method: 'whatsapp' })
  }
}
