import type { Metadata, Viewport } from 'next'
import { notFound, redirect } from 'next/navigation'
import { getLayoutProject } from '@/data/projects3d/registry'
import { LayoutTwinViewer } from '@/components/3d/layout/LayoutTwinViewer'
import { sanityFetch, projectBySlugQuery } from '@/lib/sanity'
import { isProjectHidden } from '@/lib/project-visibility'
import { areaPageForProject } from '@/lib/project-area-pages'
import { LeadAttributionCapture } from '@/components/ui/LeadAttributionCapture'
import { getSiteUrl } from '@/lib/site-url'

// Full-bleed on notched phones; the viewer pads its controls with the safe-area insets
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  viewportFit: 'cover',
  themeColor: '#0f172a',
}

interface PageProps {
  params: Promise<{ slug: string }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const project = getLayoutProject(slug)
  if (!project) return { title: '3D Layout | Bhuwanta' }
  if (await isProjectHidden({ slug: project.sanitySlug ?? project.slug, name: project.projectName })) {
    return { title: 'Project Not Found', robots: { index: false, follow: false } }
  }
  // `absolute`: the title already ends in "| Bhuwanta", and the root layout's
  // "%s | Bhuwanta" template was adding it a second time. The long form is used
  // when it fits in 60 characters.
  const longTitle = `${project.projectName} 3D Layout & Plot Availability | Bhuwanta`
  const title = longTitle.length <= 60 ? longTitle : `${project.projectName} 3D Plot Layout | Bhuwanta`
  const description = `Explore the interactive 3D layout of ${project.projectName}, ${project.location}. Find any plot by number and check its availability.`
  const url = `${getSiteUrl()}/projects/${project.slug}/3d`
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    openGraph: {
      type: 'website',
      siteName: 'Bhuwanta',
      locale: 'en_IN',
      title,
      description,
      url,
      images: [
        {
          url: `${getSiteUrl()}/api/og?title=${encodeURIComponent(project.projectName)}&subtitle=${encodeURIComponent('Interactive 3D Layout')}`,
        },
      ],
    },
  }
}

export default async function Project3DPage({ params }: PageProps) {
  const { slug } = await params
  const base = getLayoutProject(slug)
  if (!base) notFound()
  // Switched off in Sanity ("Show on website"): send visitors to the project's area page, not a 404
  if (await isProjectHidden({ slug: base.sanitySlug ?? base.slug, name: base.projectName })) redirect(areaPageForProject(base.slug))

  // Live project record from Sanity: verified map pin, brochure, highlights, photos, approvals
  const sanityProject = await sanityFetch<{
    googleMapsUrl?: string
    brochureUrls?: string[] | null
    projectHighlights?: string[] | null
    images?: string[] | null
    approvalBadge?: string | null
  } | null>({
    query: projectBySlugQuery,
    params: { slug: base.sanitySlug ?? base.slug },
    tags: ['projects'],
  }).catch(() => null)

  const project = {
    ...base,
    googleMapsUrl: sanityProject?.googleMapsUrl || base.googleMapsUrl,
    brochureUrls: (sanityProject?.brochureUrls ?? []).filter(Boolean),
    highlights: (sanityProject?.projectHighlights ?? []).filter(Boolean),
    images: (sanityProject?.images ?? []).filter(Boolean),
    approvalBadge: sanityProject?.approvalBadge ?? undefined,
  }

  return (
    <main className="relative h-[100dvh] w-screen overflow-hidden bg-slate-950">
      {/* The viewer shows the name in a small header that is hidden on phones, so the page heading for
          screen readers and search engines is given here. */}
      <h1 className="sr-only">{base.projectName}: interactive 3D layout and plot availability</h1>
      {base.slug === 'collaborate-county' && <LeadAttributionCapture />}
      <LayoutTwinViewer project={project} backHref={`/projects/${base.slug}`} />
    </main>
  )
}
