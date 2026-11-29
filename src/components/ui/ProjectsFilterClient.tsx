'use client'

import { projectEnquiryHref, displayProjectName, displayProjectPlace } from '@/lib/project-links'
import { useState, useRef, useEffect } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { MapPin, Crown, Check, Download, Play, Box } from 'lucide-react'
import { ProjectImageCarousel } from '@/components/ui/ProjectImageCarousel'
import dynamic from 'next/dynamic'
import { canonicalProjectSlug } from '@/lib/project-links'
import { layout3dHref } from '@/data/projects3d/registry'
import { OverviewDownloadButton } from '@/components/ui/OverviewDownloadButton'

// Opens only after a click, so its code (and framer-motion) loads then.
const DownloadPopup = dynamic(
  () => import('@/components/ui/DownloadPopup').then((m) => m.DownloadPopup),
  { ssr: false },
)

export interface ProjectEntry {
  name: string
  category?: string
  categoryTitle?: string
  slug?: { current: string }
  location: string
  googleMapsUrl?: string
  description: string
  plotSizes: string
  images?: string[]
  projectHighlights?: string[]
  brochureUrls?: string[]
  layoutUrls?: string[]
  reraUrls?: string[]
  approvalCertificateLabel?: string
  hmdaDtcpUrls?: string[]
  approvalBadge?: string
  videoUrl?: string
  youtubeUrl?: string
  videoUrls?: string[]
  youtubeUrls?: string[]
  // count() in GROQ returns null (not 0) when the field was never set.
  videoCount?: number | null
  /** Videos + highlight photos. Gates the Project Highlights button. */
  highlightCount?: number | null
}

// Fallback slugs for the hand-authored /projects/<slug> pages, keyed by the
// exact project name as stored in Sanity — used until/unless an editor sets
// the CMS slug field, at which point project.slug?.current takes precedence.
const KNOWN_PROJECT_SLUGS: Record<string, string> = {
  'S.V.KANAKA MAPLE HOMES': 'sv-kanaka-maple-homes',
  'TJR TownShip': 'tjr-township',
  'VAIBHAV COUNTY': 'vaibhav-county',
  'VIAN VALLEY': 'vian-vally',
}

function getKnownSlug(name: string): string | undefined {
  return KNOWN_PROJECT_SLUGS[name] || KNOWN_PROJECT_SLUGS[name.trim()]
}

// Resolve the slug the same way the "View Project" link does, so the Project
// Highlights button never sends someone to a different spelling of the project
// they are already looking at.
function getProjectSlug(project: ProjectEntry): string | undefined {
  return project.slug?.current || getKnownSlug(project.name)
}

interface ProjectsDirectoryProps {
  projects: ProjectEntry[]
  categories?: { id: string; title: string; label: string; order?: number }[]
  sectionOrder?: { id: string; title: string; label: string; order?: number }[]
  overviewUrls?: string[] | null
  overviewButtonLabel?: string
}

// Reads ?category= in the browser and hands it to the directory. Kept apart
// so the page can be statically cached: the page renders <ProjectsDirectory>
// with no category as the Suspense fallback, which puts the full project list
// in the pre-rendered HTML for search engines.
export function ProjectsFilterClient(props: ProjectsDirectoryProps) {
  const requestedCategory = useSearchParams().get('category')
  return <ProjectsDirectory {...props} requestedCategory={requestedCategory} />
}

export function ProjectsDirectory({
  projects,
  categories = [],
  sectionOrder,
  overviewUrls,
  overviewButtonLabel,
  requestedCategory = null,
}: ProjectsDirectoryProps & { requestedCategory?: string | null }) {
  // Deep link from the homepage category cards: /projects?category=<slug>
  // opens that filter directly instead of dropping the visitor on "All".
  const isKnownCategory = Boolean(requestedCategory && (categories.some((c) => c.id === requestedCategory) || projects.some((p) => (p.category || 'other-projects') === requestedCategory)))

  // Derived rather than synced: the URL decides unless the visitor has clicked
  // a filter for this particular URL. Remembering which param a manual choice
  // was made against means arriving from a different homepage card still opens
  // the right filter, without an effect writing state on every render.
  const [userChoice, setUserChoice] = useState<{ forParam: string | null; id: string } | null>(null)
  const activeFilter =
    userChoice && userChoice.forParam === requestedCategory
      ? userChoice.id
      : isKnownCategory
        ? (requestedCategory as string)
        : 'all'
  const filterRef = useRef<HTMLDivElement>(null)

  // This list hydrates late (it sits in a Suspense boundary). Until it has, PublicMotion must not
  // touch its DOM, or React reports a hydration mismatch. Effects only run after hydration.
  useEffect(() => {
    filterRef.current?.setAttribute('data-hydrated', '')
  }, [])
  const [downloadQueue, setDownloadQueue] = useState<{ urls: string[]; projectName: string; projectSlug?: string; documentType: string } | null>(null)

  // Follow the param when it changes (clicking a second homepage card, or
  // using the back button), and bring the filter row into view.
  useEffect(() => {
    if (!isKnownCategory) return
    const el = filterRef.current
    if (!el) return
    const y = el.getBoundingClientRect().top + window.scrollY - 100
    window.scrollTo({ top: y, behavior: 'smooth' })
  }, [requestedCategory, isKnownCategory])

  const handleFilterClick = (catId: string) => {
    setUserChoice({ forParam: requestedCategory, id: catId })
    setTimeout(() => {
      if (filterRef.current) {
        // Adjust scroll offset to account for navbar height
        const y = filterRef.current.getBoundingClientRect().top + window.scrollY - 100
        window.scrollTo({ top: y, behavior: 'smooth' })
      }
    }, 10)
  }

  // Preserve discoverability when a project exists before its category is published.
  const resolvedCategories = [...categories]
  for (const project of projects) {
    const id = project.category || 'other-projects'
    if (!resolvedCategories.some(category => category.id === id)) {
      resolvedCategories.push({ id, title: project.categoryTitle || 'Other Projects', label: project.categoryTitle || 'Other Projects' })
    }
  }

  // Map order from Sanity's sectionOrder if configured
  const orderMap = new Map<string, number>()
  if (sectionOrder && sectionOrder.length > 0) {
    sectionOrder.forEach((sec, idx) => {
      if (sec?.id) orderMap.set(sec.id, idx)
    })
  }

  // A category with no (visible) projects gets no filter tab: Shankarpally Highway and Apartments
  // stay hidden until a project is assigned to them, and a tab disappears when every project in it is
  // switched off in Sanity. (If the project list failed to load, keep every tab.)
  const visibleCategories = projects.length > 0
    ? resolvedCategories.filter((c) => projects.some((p) => (p.category || 'other-projects') === c.id))
    : resolvedCategories

  const sortedCategories = visibleCategories.sort((a, b) => {
    const aOrder = orderMap.has(a.id) ? orderMap.get(a.id)! : 1000 + (a.order || 99)
    const bOrder = orderMap.has(b.id) ? orderMap.get(b.id)! : 1000 + (b.order || 99)
    if (aOrder !== bOrder) return aOrder - bOrder
    return (a.order || 99) - (b.order || 99)
  })

  const filterCategories = [
    { id: 'all', title: 'All Projects', label: 'All' },
    ...sortedCategories
  ]

  const activeCategories = activeFilter === 'all' 
    ? filterCategories.filter(c => c.id !== 'all') 
    : filterCategories.filter(c => c.id === activeFilter)

  return (
    <div ref={filterRef} className="project-directory" data-hydration-gate>
      <div className="bg-white border-b border-brand-border py-4 shadow-sm z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="area-filters flex flex-wrap lg:flex-nowrap items-center justify-center gap-2.5 w-full">
            {filterCategories.map((cat) => (
              <button 
                key={cat.id} 
                aria-pressed={activeFilter === cat.id}
                onClick={() => handleFilterClick(cat.id)}
                className={`lg:flex-1 flex items-center justify-center gap-1.5 text-xs lg:text-sm font-semibold px-4 py-2 min-h-11 rounded-full transition-all duration-300 whitespace-nowrap ${
                  activeFilter === cat.id 
                    ? 'btn-solid' 
                    : 'btn-outline'
                }`}
              >
                <MapPin className="w-3.5 h-3.5 lg:w-4 lg:h-4" />
                <span className="capitalize">{cat.label}</span>
              </button>
            ))}

            {/* Not a filter — an action. Solid gold so it doesn't read as a
                seventh category tab. Reuses the same OTP download popup as the
                project brochures, so it captures a lead the same way. */}
            <OverviewDownloadButton urls={overviewUrls} label={overviewButtonLabel} variant="pill" />
          </div>
        </div>
      </div>

      <div className="py-16 bg-brand-paper">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-20">
          {projects.length === 0 && <div className="border border-brand-border p-10 text-center"><h2 className="text-3xl mb-4">Let us help you find a plot</h2><p className="text-brand-muted mb-6">Project details are currently unavailable. Contact our team for current locations and availability.</p><Link href="/#book-visit" className="site-button btn-outline">Request Project Details</Link></div>}
          {activeCategories.map((category) => (
            <section key={category.id} id={category.id} className="scroll-mt-36">
              <div className="flex items-center justify-center gap-3 mb-8 text-center">
                <div className="w-10 h-10 rounded-full bg-brand-primary/10 flex items-center justify-center flex-shrink-0">
                  <MapPin className="w-5 h-5 text-brand-ink" />
                </div>
                <h2 className="text-2xl sm:text-3xl font-bold text-brand-accent">{category.title}</h2>
              </div>
              
              <div className="grid grid-cols-1 gap-8">
                {projects.filter(p => (p.category || 'other-projects') === category.id).length > 0 ? (
                  projects.filter(p => (p.category || 'other-projects') === category.id).map((project, idx) => {
                    const projectSlug = getProjectSlug(project)
                    const showHighlights = (project.highlightCount ?? project.videoCount ?? 0) > 0 && Boolean(projectSlug)
                    // The mobile button grid is 2 columns. Two of the buttons are
                    // conditional, so whether the last one has to span both
                    // columns to sit flush depends on how many are showing.
                    const has3d = Boolean(layout3dHref(projectSlug ? canonicalProjectSlug(projectSlug) : null))
                    const buttonCount = 6 + (projectSlug ? 1 : 0) + (has3d ? 1 : 0) + (showHighlights ? 1 : 0)
                    const lastButtonSpan = buttonCount % 2 === 0 ? 'col-span-1' : 'col-span-2'
                    return (
                    <div key={idx} className="bg-white border border-brand-border shadow-sm rounded-xl overflow-hidden flex flex-col lg:flex-row transition-premium hover:shadow-md group">
                      
                      {/* Left: Image Area */}
                      <div className="w-full lg:w-2/5 h-64 lg:h-auto bg-brand-soft relative overflow-hidden flex-shrink-0 flex items-center justify-center border-b lg:border-b-0 lg:border-r border-brand-border">
                        <ProjectImageCarousel 
                          images={project.images} 
                          projectName={project.name} 
                          videoUrl={project.videoUrl || project.videoUrls?.[0]} 
                          youtubeUrl={project.youtubeUrl || project.youtubeUrls?.[0]} 
                        />
                        <div className="absolute inset-0 bg-brand-primary/5 group-hover:bg-transparent transition-colors z-30 pointer-events-none"></div>
                      </div>

                      {/* Right: Content */}
                      <div className="p-6 md:p-8 flex flex-col w-full">
                         <div className="flex flex-wrap gap-2 mb-3">
                           <span className="px-3 py-1 border border-brand-primary bg-transparent text-brand-primary rounded-md text-[10px] font-bold uppercase tracking-wider">Open Plots</span>
                           {project.approvalBadge && (
                             <span className="px-3 py-1 border border-brand-primary bg-transparent text-brand-primary rounded-md text-[10px] font-bold uppercase tracking-wider">{project.approvalBadge}</span>
                           )}
                         </div>

                         <h3 className="text-xl font-extrabold text-brand-primary mb-1 flex items-center gap-2"><Crown className="w-5 h-5 text-brand-accent shrink-0" /> {displayProjectName(project.name)}</h3>
                         <p className="text-sm font-semibold text-brand-accent mb-6">
                           {displayProjectPlace(project.location) || 'Request the project location'}
                         </p>

                         {project.projectHighlights && project.projectHighlights.length > 0 && (
                           <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-3 gap-x-4 mb-8 text-sm font-medium text-brand-ink">
                             {project.projectHighlights.map((highlight, i) => (
                               <div key={i} className="flex items-center gap-2">
                                 <div className="w-4 h-4 rounded-full bg-brand-gold flex items-center justify-center shrink-0">
                                   <Check className="w-3 h-3 text-white stroke-[3]" />
                                 </div>
                                 {highlight}
                               </div>
                             ))}
                           </div>
                         )}

                         <div className="mt-auto">
                            <div className="grid grid-cols-2 md:flex md:flex-wrap items-center gap-2 md:gap-3 mb-4">
                              <Link href={projectEnquiryHref(project.name, projectSlug)} className="w-full col-span-1 px-2 py-2 min-h-11 md:px-6 md:w-auto rounded-lg text-xs sm:text-sm text-center flex items-center justify-center md:justify-start btn-solid">
                                Request Plot Details
                              </Link>
                              {projectSlug && (
                                <Link href={`/projects/${canonicalProjectSlug(projectSlug!)}`} className="w-full col-span-1 px-2 py-2 min-h-11 md:px-6 md:w-auto rounded-lg text-xs sm:text-sm text-center flex items-center justify-center md:justify-start btn-outline">
                                  View Project
                                </Link>
                              )}
                              <button type="button" disabled={!project.googleMapsUrl} onClick={() => project.googleMapsUrl && window.open(project.googleMapsUrl, '_blank', 'noopener,noreferrer')} className="w-full col-span-1 px-2 py-2 min-h-11 md:px-5 md:w-auto bg-white border border-brand-border text-brand-primary font-semibold rounded-lg hover:border-brand-gold hover:shadow-md transition-all text-xs sm:text-sm text-center flex items-center justify-center md:justify-start gap-1 md:gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed">
                                <MapPin className="w-3 h-3 sm:w-4 sm:h-4 text-brand-accent flex-shrink-0" /> <span className="truncate">View Location</span>
                              </button>
                              {layout3dHref(projectSlug ? canonicalProjectSlug(projectSlug) : null) && (
                                <Link
                                  href={layout3dHref(canonicalProjectSlug(projectSlug!))!}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="w-full col-span-1 px-2 py-2 min-h-11 md:px-5 md:w-auto bg-brand-primary text-white font-semibold rounded-lg hover:border-brand-gold hover:shadow-md transition-all text-xs sm:text-sm text-center flex items-center justify-center md:justify-start gap-1 md:gap-2 cursor-pointer border border-brand-gold/60 shadow-sm"
                                >
                                  <Box className="w-3 h-3 sm:w-4 sm:h-4 text-brand-gold animate-pulse flex-shrink-0" />
                                  <span className="truncate">View 3D</span>
                                </Link>
                              )}
                              {showHighlights && (
                                <Link href={`/projects/${projectSlug}/videos`} className="w-full col-span-1 px-2 py-2 min-h-11 md:px-5 md:w-auto bg-white border border-brand-border text-brand-primary font-semibold rounded-lg hover:border-brand-gold hover:shadow-md transition-all text-xs sm:text-sm text-center flex items-center justify-center md:justify-start gap-1 md:gap-2">
                                  <Play className="w-3 h-3 sm:w-4 sm:h-4 text-brand-accent flex-shrink-0" />{' '}
                                  <span className="truncate"><span className="hidden sm:inline">Project </span>Highlights</span>
                                </Link>
                              )}
                              <button type="button" onClick={() => setDownloadQueue({ urls: project.brochureUrls!, projectName: project.name, projectSlug: getProjectSlug(project), documentType: 'Brochure' })} className="w-full col-span-1 px-2 py-2 min-h-11 md:px-5 md:w-auto bg-white border border-brand-border text-brand-primary font-semibold rounded-lg hover:border-brand-gold hover:shadow-md transition-all text-xs sm:text-sm text-center flex items-center justify-center md:justify-start gap-1 md:gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed" disabled={!project.brochureUrls || project.brochureUrls.length === 0}>
                                <Download className="w-3 h-3 sm:w-4 sm:h-4 text-brand-accent flex-shrink-0" /> <span className="truncate">Brochure</span>
                              </button>
                              <button type="button" onClick={() => setDownloadQueue({ urls: project.layoutUrls!, projectName: project.name, projectSlug: getProjectSlug(project), documentType: 'Layout' })} className="w-full col-span-1 px-2 py-2 min-h-11 md:px-5 md:w-auto bg-white border border-brand-border text-brand-primary font-semibold rounded-lg hover:border-brand-gold hover:shadow-md transition-all text-xs sm:text-sm text-center flex items-center justify-center md:justify-start gap-1 md:gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed" disabled={!project.layoutUrls || project.layoutUrls.length === 0}>
                                <Download className="w-3 h-3 sm:w-4 sm:h-4 text-brand-accent flex-shrink-0" /> <span className="truncate">Layout</span>
                              </button>
                              <button type="button" onClick={() => setDownloadQueue({ urls: project.reraUrls!, projectName: project.name, projectSlug: getProjectSlug(project), documentType: 'RERA Documents' })} className="w-full col-span-1 px-2 py-2 min-h-11 md:px-5 md:w-auto bg-white border border-brand-border text-brand-primary font-semibold rounded-lg hover:border-brand-gold hover:shadow-md transition-all text-xs sm:text-sm text-center flex items-center justify-center md:justify-start gap-1 md:gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed" disabled={!project.reraUrls || project.reraUrls.length === 0}>
                                <Download className="w-3 h-3 sm:w-4 sm:h-4 text-brand-accent flex-shrink-0" /> <span className="truncate">RERA <span className="hidden md:inline">Documents</span><span className="md:hidden">Docs</span></span>
                              </button>
                              <button type="button" onClick={() => setDownloadQueue({ urls: project.hmdaDtcpUrls!, projectName: project.name, projectSlug: getProjectSlug(project), documentType: project.approvalCertificateLabel || 'HMDA/DTCP Approved' })} className={`w-full ${lastButtonSpan} md:col-span-1 px-2 py-2 min-h-11 md:px-5 md:w-auto bg-white border border-brand-border text-brand-primary font-semibold rounded-lg hover:border-brand-gold hover:shadow-md transition-all text-xs sm:text-sm text-center flex items-center justify-center md:justify-start gap-1 md:gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed`} disabled={!project.hmdaDtcpUrls || project.hmdaDtcpUrls.length === 0}>
                                <Download className="w-3 h-3 sm:w-4 sm:h-4 text-brand-accent flex-shrink-0" /> <span className="truncate">{project.approvalCertificateLabel || 'HMDA/DTCP Approved'}</span>
                              </button>
                            </div>
                         </div>
                      </div>
                    </div>
                    )
                  })
                ) : (
                  <div className="bg-white border border-brand-border shadow-sm rounded-xl p-12 text-center">
                    <div className="w-16 h-16 bg-brand-soft rounded-full flex items-center justify-center mx-auto mb-4">
                      <MapPin className="w-8 h-8 text-brand-primary/40" />
                    </div>
                    <h3 className="text-xl font-bold text-brand-ink mb-2">New Projects Coming Soon</h3>
                    <p className="text-brand-muted">Contact our team for current availability in {category.title.replace(' Projects', '')}.</p>
                  </div>
                )}
              </div>
            </section>
          ))}
        </div>
      </div>

      <DownloadPopup
        isOpen={downloadQueue !== null}
        onClose={() => setDownloadQueue(null)}
        urls={downloadQueue?.urls || []}
        projectName={downloadQueue?.projectName || ''}
        documentType={downloadQueue?.documentType || ''}
        allowInternationalPhone={downloadQueue?.projectSlug === 'arudra'}
      />
    </div>
  )
}
