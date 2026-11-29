'use client'

import { enquiryHref } from '@/lib/project-links'
import { useState } from 'react'
import Link from 'next/link'
import { MapPin, Download, ClipboardList, Play, Box } from 'lucide-react'
import { ProjectImageCarousel } from '@/components/ui/ProjectImageCarousel'
import dynamic from 'next/dynamic'
import { trackWhatsAppClick } from '@/lib/gtag'
import { layout3dHref } from '@/data/projects3d/registry'
import { contactButtonsOff } from '@/lib/project-contact-visibility'

// Opens only after a click, so its code (and framer-motion) loads then.
const DownloadPopup = dynamic(
  () => import('@/components/ui/DownloadPopup').then((m) => m.DownloadPopup),
  { ssr: false },
)

interface ProjectDetailActionsProps {
  name: string
  enquiryLink?: string
  images?: string[]
  videoUrl?: string
  youtubeUrl?: string
  googleMapsUrl?: string
  brochureUrls?: string[]
  layoutUrls?: string[]
  reraUrls?: string[]
  hmdaDtcpUrls?: string[]
  approvalCertificateLabel?: string
  /** Slug this project is served at — needed to link to its highlights page. */
  slug?: string
  /** count() in GROQ returns null (not 0) when the field was never set. */
  videoCount?: number | null
  /** Videos + highlight photos. Gates the Project Highlights button. */
  highlightCount?: number | null
}

export function ProjectDetailActions({
  name,
  enquiryLink,
  images,
  videoUrl,
  youtubeUrl,
  googleMapsUrl,
  brochureUrls,
  layoutUrls,
  reraUrls,
  hmdaDtcpUrls,
  approvalCertificateLabel,
  slug,
  videoCount,
  highlightCount,
}: ProjectDetailActionsProps) {
  const [downloadQueue, setDownloadQueue] = useState<{ urls: string[]; documentType: string } | null>(null)
  const showHighlights = (highlightCount ?? videoCount ?? 0) > 0 && Boolean(slug)
  // every project with a 3D layout gets the View 3D button (Vian Valley may arrive without a slug)
  const href3d = layout3dHref(slug) ?? (name.toLowerCase().includes('vian') ? '/projects/vian-vally/3d' : null)
  const isShabadProject = Boolean(href3d)
  // Mobile grid is 2 columns; three buttons here are conditional, so whether the
  // last one must span both columns to sit flush depends on the count.
  const hideContact = contactButtonsOff(slug)
  const buttonCount = 6 - (hideContact ? 2 : 0) + (isShabadProject ? 1 : 0) + (googleMapsUrl ? 1 : 0) + (showHighlights ? 1 : 0)
  const lastButtonSpan = buttonCount % 2 === 0 ? 'col-span-1' : 'col-span-2'

  return (
    <>
      <div className="w-full aspect-[16/10] relative bg-brand-soft rounded-2xl overflow-hidden border border-brand-border">
        <ProjectImageCarousel images={images} projectName={name} videoUrl={videoUrl} youtubeUrl={youtubeUrl} />
      </div>

      <div id="project-documents" className="scroll-mt-28 grid grid-cols-2 md:flex md:flex-wrap items-center gap-2 md:gap-3 mt-6">
        {!hideContact && (
          <>
        <Link
          href={enquiryLink || enquiryHref(name)}
          className="w-full col-span-1 px-2 py-2.5 min-h-11 md:px-6 md:w-auto rounded-lg text-xs sm:text-sm text-center flex items-center justify-center md:justify-start btn-outline"
        >
          Enquire Now
        </Link>
        <a
          href={`https://wa.me/919666504405?text=${encodeURIComponent(`Hi Bhuwanta, I'm interested in investor pricing for ${name}. Please share details.`)}`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={trackWhatsAppClick}
          className="w-full col-span-1 px-2 py-2.5 min-h-11 md:px-5 md:w-auto bg-[#25D366] text-white font-semibold rounded-lg hover:opacity-90 transition-all text-xs sm:text-sm text-center flex items-center justify-center md:justify-start"
        >
          WhatsApp
        </a>
          </>
        )}
        {isShabadProject && (
          <Link
            href={href3d!}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full col-span-1 px-2 py-2.5 min-h-11 md:px-5 md:w-auto bg-brand-primary text-white font-semibold rounded-lg hover:border-brand-gold hover:shadow-md transition-all text-xs sm:text-sm text-center flex items-center justify-center md:justify-start gap-1 md:gap-2 cursor-pointer border border-brand-gold/60 shadow-sm"
          >
            <Box className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-brand-gold animate-pulse flex-shrink-0" />
            <span className="truncate">View 3D</span>
          </Link>
        )}
        {googleMapsUrl && (
          <a
            href={googleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full col-span-1 px-2 py-2.5 min-h-11 md:px-5 md:w-auto bg-white border border-brand-border text-brand-primary font-semibold rounded-lg hover:border-brand-gold hover:shadow-md transition-all text-xs sm:text-sm text-center flex items-center justify-center md:justify-start gap-1 md:gap-2"
          >
            <MapPin className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-brand-accent flex-shrink-0" /> <span className="truncate">View Location</span>
          </a>
        )}
        {showHighlights && (
          <Link
            href={`/projects/${slug}/videos`}
            className="w-full col-span-1 px-2 py-2.5 min-h-11 md:px-5 md:w-auto bg-white border border-brand-border text-brand-primary font-semibold rounded-lg hover:border-brand-gold hover:shadow-md transition-all text-xs sm:text-sm text-center flex items-center justify-center md:justify-start gap-1 md:gap-2"
          >
            <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-brand-accent flex-shrink-0" />{' '}
            <span className="truncate"><span className="hidden sm:inline">Project </span>Highlights</span>
          </Link>
        )}
        <button
          type="button"
          onClick={() => setDownloadQueue({ urls: brochureUrls!, documentType: 'Brochure' })}
          disabled={!brochureUrls || brochureUrls.length === 0}
          className="w-full col-span-1 px-2 py-2.5 min-h-11 md:px-5 md:w-auto bg-white border border-brand-border text-brand-primary font-semibold rounded-lg hover:border-brand-gold hover:shadow-md transition-all text-xs sm:text-sm text-center flex items-center justify-center md:justify-start gap-1 md:gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Download className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-brand-accent flex-shrink-0" /> <span className="truncate">Brochure</span>
        </button>
        <button
          type="button"
          onClick={() => setDownloadQueue({ urls: layoutUrls!, documentType: 'Layout' })}
          disabled={!layoutUrls || layoutUrls.length === 0}
          className="w-full col-span-1 px-2 py-2.5 min-h-11 md:px-5 md:w-auto bg-white border border-brand-border text-brand-primary font-semibold rounded-lg hover:border-brand-gold hover:shadow-md transition-all text-xs sm:text-sm text-center flex items-center justify-center md:justify-start gap-1 md:gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Download className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-brand-accent flex-shrink-0" /> <span className="truncate">Layout</span>
        </button>
        <button
          type="button"
          onClick={() => setDownloadQueue({ urls: reraUrls!, documentType: 'RERA Documents' })}
          disabled={!reraUrls || reraUrls.length === 0}
          className="w-full col-span-1 px-2 py-2.5 min-h-11 md:px-5 md:w-auto bg-white border border-brand-border text-brand-primary font-semibold rounded-lg hover:border-brand-gold hover:shadow-md transition-all text-xs sm:text-sm text-center flex items-center justify-center md:justify-start gap-1 md:gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Download className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-brand-accent flex-shrink-0" /> <span className="truncate">RERA Documents</span>
        </button>
        <button
          type="button"
          onClick={() => setDownloadQueue({ urls: hmdaDtcpUrls!, documentType: approvalCertificateLabel || 'HMDA/DTCP Approved' })}
          disabled={!hmdaDtcpUrls || hmdaDtcpUrls.length === 0}
          className={`w-full ${lastButtonSpan} md:col-span-1 px-2 py-2.5 min-h-11 md:px-5 md:w-auto bg-white border border-brand-border text-brand-primary font-semibold rounded-lg hover:border-brand-gold hover:shadow-md transition-all text-xs sm:text-sm text-center flex items-center justify-center md:justify-start gap-1 md:gap-2 disabled:opacity-40 disabled:cursor-not-allowed`}
        >
          <Download className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-brand-accent flex-shrink-0" /> <span className="truncate">{approvalCertificateLabel || 'HMDA/DTCP Approved'}</span>
        </button>
      </div>

      <div className="mt-6 pt-4 border-t border-brand-border flex items-center gap-2 text-xs font-semibold text-brand-muted">
        <ClipboardList className="w-4 h-4 text-brand-muted" />
        Ask for current plot availability and a written quote
      </div>

      <DownloadPopup
        isOpen={downloadQueue !== null}
        onClose={() => setDownloadQueue(null)}
        urls={downloadQueue?.urls || []}
        projectName={name}
        documentType={downloadQueue?.documentType || ''}
        allowInternationalPhone={slug === 'arudra'}
      />
    </>
  )
}
