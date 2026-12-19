import { createClient, type QueryParams } from 'next-sanity'
import { createImageUrlBuilder } from '@sanity/image-url'
import { correctImageUrls } from '@/lib/image-display'

export const client = createClient({
  projectId: process.env.NEXT_PUBLIC_SANITY_PROJECT_ID!,
  dataset: process.env.NEXT_PUBLIC_SANITY_DATASET!,
  apiVersion: '2024-01-01',
  // Off: Next.js already caches these fetches (ISR + tags, busted by the Sanity
  // webhook at /api/revalidate). The Sanity API CDN added a second cache layer,
  // so a revalidated page could still rebuild with stale content after publish.
  useCdn: false,
})

const builder = createImageUrlBuilder(client)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function urlFor(source: any) {
  return builder.image(source)
}

import type { ImageLoaderProps } from 'next/image'
export const sanityImageLoader = ({ src, width, quality }: ImageLoaderProps) => {
  // If it's already a sanity URL, use its transform API
  if (src.includes('cdn.sanity.io')) {
    const url = new URL(src)
    url.searchParams.set('auto', 'format')
    url.searchParams.set('w', width.toString())
    url.searchParams.set('q', (quality || 75).toString())
    return url.href
  }
  return src
}

// Client for secured API mutations
export const writeClient = createClient({
  projectId: process.env.NEXT_PUBLIC_SANITY_PROJECT_ID!,
  dataset: process.env.NEXT_PUBLIC_SANITY_DATASET!,
  apiVersion: '2024-01-01',
  token: process.env.SANITY_API_TOKEN,
  useCdn: false, // Bypassing CDN for accurate mutations
})

// Helper to fetch with type safety
export async function sanityFetch<T>({
  query,
  params = {},
  tags = [],
}: {
  query: string
  params?: QueryParams
  tags?: string[]
}): Promise<T> {
  const data = await client.fetch<T>(query, params, {
    next: {
      revalidate: 60,
      tags,
    },
  })
  // Trims images uploaded with a cut-off edge, everywhere they are used (see src/lib/image-display.ts).
  return correctImageUrls(data)
}

// ================================
// GROQ Queries for each page
// ================================

export const homeQuery = `*[_type == "home"][0]{
  // Hero
  heroPrimaryCta,
  heroSecondaryCta,
  heroImages[] {
    image {
      asset->{
        url
      }
    },
    asset->{
      url
    },
    text
  },
  // Why Choose
  whyChooseHeading,
  whyChooseSubheading,
  whyChooseFeatures[]{ icon, title },
  // Featured Projects
  featuredProjectsHeading,
  featuredProjectsSubheading,
  featuredProjects[]{ name, tag, "imageUrl": image.asset->url },
  featuredProjectsFooterText,
  // Journey
  journeyHeading,
  journeyHeadingHighlight,
  journeySteps[]{ stepNumber, title, description },
  // Certifications
  certificationsHeading,
  certificationsSubheading,
  certifications[]{ icon, title },
  // Testimonials
  testimonialsHeading,
  testimonialsSubheading,
  youtubeVideos[]{ title, videoId },
  // Site Visit
  siteVisitHeading,
  siteVisitSubheading,
  siteVisitPhone,
  siteVisitWhatsappHours
}`

export const aboutQuery = `*[_type == "about"][0]{
  // Banner
  pageHeading,
  pageSubtitle,
  // Our Story
  storyHeading,
  storyParagraphs,
  storyImage {
    asset->{
      url
    }
  },
  // Mission & Vision
  missionTitle,
  missionBody,
  visionTitle,
  visionBody,
  // Core Values
  coreValues[]{ title, description },
  // Leadership
  leadershipHeading,
  leaders[]{ name, role, bio },
  // Strengths
  strengthsHeading,
  strengths[]{ title, description },
  // CTA
  ctaTitle,
  ctaDescription
}`

export const galleryQuery = `{
  "projectsData": *[_type == "projects"][0]{
    projectEntries[coalesce(isActive, true)]{
      name,
      "categoryTitle": category->title,
      "images": images[].asset->url,
      "videoUrl": videoFile.asset->url,
      "videoUrls": videoFiles[].asset->url,
      youtubeUrl,
      youtubeUrls,
      "slug": slug.current,
      highlightImages[defined(asset._ref)]{
        caption,
        alt,
        "url": asset->url
      },
      projectVideos[]{
        title,
        source,
        youtubeUrl,
        "videoUrl": videoFile.asset->url,
        "thumbnailUrl": thumbnail.asset->url
      }
    }
  },
  "galleryData": *[_type == "gallery"][0]{
    pageHeading,
    "siteVisitImages": siteVisitImages[].asset->url,
    "siteVisitVideos": siteVisitVideos[].asset->url,
    siteVisitYoutubeUrls,
    "generalImages": generalImages[].asset->url,
    "generalVideos": generalVideos[].asset->url,
    generalYoutubeUrls
  }
}`

// How many videos a project has, across the titled `projectVideos` entries and
// the legacy singular/plural fields. Kept in one place because it is needed by
// every project query and by the sitemap — four copies drifted apart before.
const videoCountExpr = `coalesce(count(projectVideos), 0) + coalesce(count(videoFiles[defined(asset._ref)]), 0) + coalesce(count(youtubeUrls[defined(@)]), 0) + select(defined(videoFile.asset._ref) => 1, 0) + select(defined(youtubeUrl) => 1, 0)`

// Empty rows are excluded: an editor who adds a row and never uploads the photo
// would otherwise put a Project Highlights button on a page with nothing in it.
const highlightImageCountExpr = `coalesce(count(highlightImages[defined(asset._ref)]), 0)`

// videoCount still exists on its own because the card carousel reasons about
// videos specifically. highlightCount is what gates the Project Highlights
// button — a project with photos and no videos must still get one.
const highlightCountsProjection = `"videoCount": ${videoCountExpr},
    "highlightCount": ${videoCountExpr} + ${highlightImageCountExpr}`

export const projectsQuery = `*[_type == "projects"][0]{
  pageHeading,
  overviewButtonLabel,
  "overviewUrls": overviewPdf[].asset->url,
  sectionOrder[]->{
    "id": slug.current,
    title,
    "label": title,
    order
  },
  projectEntries[coalesce(isActive, true)]{
    name,
    "category": category->slug.current,
    "categoryTitle": category->title,
    slug,
    location,
    googleMapsUrl,
    description,
    "images": images[].asset->url,
    // Homepage location slideshows show these after the listing pictures.
    "highlightPhotos": highlightImages[defined(asset._ref)].asset->url,
    "videoUrl": videoFile.asset->url,
    "videoUrls": videoFiles[].asset->url,
    youtubeUrl,
    youtubeUrls,
    projectHighlights,
    "brochureUrls": brochure[].asset->url,
    "layoutUrls": layoutPdf[].asset->url,
    "reraUrls": reraCertificate[].asset->url,
    approvalCertificateLabel,
    "hmdaDtcpUrls": hmdaDtcpCertificate[].asset->url,
    approvalBadge,
    ${highlightCountsProjection}
  }
}`

export const projectSlugsQuery = `*[_type == "projects"][0].projectEntries[coalesce(isActive, true) && defined(slug.current)][].slug.current`

// Looks a project up by its display name rather than its Sanity slug — used by
// the static /projects/<name-slug> pages, which exist as hand-authored routes
// independent of whether an editor has set the CMS slug field yet.
export const projectByNameQuery = `*[_type == "projects"][0].projectEntries[coalesce(isActive, true) && string::startsWith(name, $name)][0]{
  name,
  "category": category->slug.current,
  "categoryTitle": category->title,
  slug,
  location,
  googleMapsUrl,
  description,
  "images": images[].asset->url,
  "videoUrl": videoFile.asset->url,
  "videoUrls": videoFiles[].asset->url,
  youtubeUrl,
  youtubeUrls,
  projectHighlights,
  "brochureUrls": brochure[].asset->url,
  "layoutUrls": layoutPdf[].asset->url,
  "reraUrls": reraCertificate[].asset->url,
  approvalCertificateLabel,
  "hmdaDtcpUrls": hmdaDtcpCertificate[].asset->url,
  approvalBadge,
  ${highlightCountsProjection}
}`

export const projectBySlugQuery = `*[_type == "projects"][0].projectEntries[coalesce(isActive, true) && slug.current == $slug][0]{
  name,
  "category": category->slug.current,
  "categoryTitle": category->title,
  slug,
  location,
  googleMapsUrl,
  description,
  "images": images[].asset->url,
  "videoUrl": videoFile.asset->url,
  youtubeUrl,
  projectHighlights,
  "brochureUrls": brochure[].asset->url,
  "layoutUrls": layoutPdf[].asset->url,
  "reraUrls": reraCertificate[].asset->url,
  approvalCertificateLabel,
  "hmdaDtcpUrls": hmdaDtcpCertificate[].asset->url,
  approvalBadge,
  ${highlightCountsProjection}
}`

// Everything the /projects/<slug>/videos page needs. Kept separate from
// projectBySlugQuery so the detail page doesn't pull down a video list it
// never renders.
export const projectVideosBySlugQuery = `*[_type == "projects"][0].projectEntries[coalesce(isActive, true) && slug.current == $slug][0]{
  name,
  slug,
  location,
  "categoryTitle": category->title,
  googleMapsUrl,
  "images": images[].asset->url,
  videosPageHeading,
  videosPageIntro,
  projectVideos[]{
    title,
    description,
    source,
    youtubeUrl,
    recordedAt,
    "videoUrl": videoFile.asset->url,
    "uploadedAt": videoFile.asset->_createdAt,
    "thumbnailUrl": thumbnail.asset->url
  },
  highlightImages[defined(asset._ref)]{
    caption,
    alt,
    "url": asset->url,
    "lqip": asset->metadata.lqip,
    "dimensions": asset->metadata.dimensions
  },
  "legacyVideoFiles": videoFiles[]{ "url": asset->url, "uploadedAt": asset->_createdAt },
  "legacyYoutubeUrls": youtubeUrls,
  "legacyVideoFile": videoFile{ "url": asset->url, "uploadedAt": asset->_createdAt },
  "legacyYoutubeUrl": youtubeUrl
}`

// Slugs of projects that actually have at least one video or photo — used to
// keep empty Project Highlights pages out of the sitemap.
export const projectSlugsWithHighlightsQuery = `*[_type == "projects"][0].projectEntries[coalesce(isActive, true) && ${videoCountExpr} + ${highlightImageCountExpr} > 0][defined(slug.current)][].slug.current`


// Projects an editor switched off ("Show on website" = false in Sanity). Used to gate the
// hand-authored routes (static project pages, 3D layouts, sitemap) that exist in code.
export const hiddenProjectsQuery = `*[_type == "projects"][0].projectEntries[isActive == false]{
  name,
  "slug": slug.current
}`

export const projectCategoriesQuery = `*[_type == "projectCategory"] | order(order asc){
  "id": slug.current,
  title,
  "label": title,
  order,
  image {
    asset->{
      url
    }
  }
}`

export const blogListQuery = `*[_type == "blog"] | order(publishDate desc){
  _updatedAt,
  title,
  slug,
  excerpt,
  "mainImage": mainImage.asset->url,
  tags,
  publishDate,
  metaTitle,
  metaDescription
}`

// Slugs of every published Sanity post, for pre-rendering /blog/[slug].
export const blogSlugsQuery = `*[_type == "blog" && defined(slug.current)].slug.current`

export const blogPostQuery = `*[_type == "blog" && slug.current == $slug][0]{
  title,
  slug,
  body,
  "mainImage": mainImage.asset->url,
  tags,
  publishDate,
  metaTitle,
  metaDescription,
  "ogImage": ogImage.asset->url,
  canonicalUrl,
  focusKeyword,
  faqs[]{ question, answer }
}`


export const siteSettingsQuery = `*[_type == "siteSettings"][0]{
  siteName,
  tagline,
  logo,
  favicon,
  navLinks[]{ label, href },
  ctaButtonText,
  ctaButtonLink,
  footerAddress,
  footerAddressLabel,
  googleMapsUrl,
  footerEmail,
  copyrightText,
  metaTitleTemplate,
  defaultMetaDescription,
  defaultOgImage,
  googleSiteVerification,
  socialLinks,
  googleAnalyticsId,
  googleTagManagerId,
  metaPixelId
}`
export const autoresponderQuery = `*[_type == "autoresponder"][0]{
  fromName,
  fromEmail,
  subjectLine,
  "logoUrl": logo.asset->url,
  messageBody,
  "attachmentUrl": attachmentFile.asset->url,
  "attachmentFilename": attachmentFile.asset->originalFilename
}
`

export const reviewsQuery = `*[_type == "reviews"][0]{
  pageHeading,
  "reviewVideos": reviewVideos[].asset->url,
  reviewYoutubeUrls
}`
