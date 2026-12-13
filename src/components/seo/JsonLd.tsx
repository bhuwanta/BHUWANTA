// SEO Component: JSON-LD structured data injection
// Usage: <JsonLd data={mySchemaObject} />

interface JsonLdProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: Record<string, any> | Record<string, any>[]
}

export function JsonLd({ data }: JsonLdProps) {
  return (
    <script
      type="application/ld+json"
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }}
    />
  )
}

// ================================================
// Schema Builder Functions
// ================================================

export function buildLocalBusinessSchema(business: {
  name: string
  /** Stable @id (e.g. `${siteUrl}/#organization`) that other schemas reference as their provider. */
  id?: string
  description?: string
  type?: string
  streetAddress?: string
  city?: string
  state?: string
  postalCode?: string
  country?: string
  phone?: string
  email?: string
  website?: string
  latitude?: number
  longitude?: number
  priceRange?: string
  logoUrl?: string
  openingHours?: Array<{ day: string; open: string; close: string }>
  sameAsLinks?: string[]
  areaServed?: Array<{ type: 'State' | 'Place'; name: string }>
  knowsAbout?: string[]
}) {
  return {
    '@context': 'https://schema.org',
    '@type': ['LocalBusiness', business.type || 'RealEstateAgent'],
    ...(business.id && { '@id': business.id }),
    name: business.name,
    ...(business.description && { description: business.description }),
    ...(business.streetAddress && {
      address: {
        '@type': 'PostalAddress',
        streetAddress: business.streetAddress,
        addressLocality: business.city,
        addressRegion: business.state,
        postalCode: business.postalCode,
        addressCountry: business.country,
      },
    }),
    ...(business.phone && { telephone: business.phone }),
    ...(business.email && { email: business.email }),
    ...(business.website && { url: business.website }),
    ...(business.latitude && business.longitude && {
      geo: {
        '@type': 'GeoCoordinates',
        latitude: business.latitude,
        longitude: business.longitude,
      },
    }),
    ...(business.priceRange && { priceRange: business.priceRange }),
    ...(business.logoUrl && { logo: business.logoUrl }),
    ...(business.sameAsLinks?.length && { sameAs: business.sameAsLinks }),
    ...(business.areaServed?.length && {
      areaServed: business.areaServed.map((a) => ({ '@type': a.type, name: a.name })),
    }),
    ...(business.knowsAbout?.length && { knowsAbout: business.knowsAbout }),
  }
}

export function buildOrganizationSchema(org: {
  name: string
  url: string
  logo?: string
  description?: string
  sameAs?: string[]
  foundingDate?: string
  founders?: string[]
}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: org.name,
    url: org.url,
    ...(org.logo && { logo: org.logo }),
    ...(org.description && { description: org.description }),
    ...(org.sameAs?.length && { sameAs: org.sameAs }),
    ...(org.foundingDate && { foundingDate: org.foundingDate }),
    ...(org.founders?.length && {
      founder: org.founders.map((name) => ({
        '@type': 'Person',
        name,
      })),
    }),
  }
}

export function buildWebSiteSchema(site: {
  name: string
  url: string
  searchUrl?: string
}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: site.name,
    url: site.url,
    ...(site.searchUrl && {
      potentialAction: {
        '@type': 'SearchAction',
        target: {
          '@type': 'EntryPoint',
          urlTemplate: site.searchUrl,
        },
        'query-input': 'required name=search_term_string',
      },
    }),
  }
}

export function buildBreadcrumbSchema(
  items: Array<{ name: string; url: string }>
) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  }
}

export function buildFaqSchema(
  faqs: Array<{ question: string; answer: string }>
) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.answer,
      },
    })),
  }
}

export function buildArticleSchema(article: {
  title: string
  description: string
  url: string
  imageUrl?: string
  datePublished: string
  dateModified?: string
  authorName: string
  publisherName: string
  publisherLogo?: string
}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: article.title,
    description: article.description,
    url: article.url,
    ...(article.imageUrl && { image: article.imageUrl }),
    datePublished: article.datePublished,
    dateModified: article.dateModified || article.datePublished,
    author: {
      '@type': 'Person',
      name: article.authorName,
    },
    publisher: {
      '@type': 'Organization',
      name: article.publisherName,
      ...(article.publisherLogo && {
        logo: { '@type': 'ImageObject', url: article.publisherLogo },
      }),
    },
  }
}

export function buildJobPostingSchema(job: {
  title: string
  description: string
  datePosted: string
  employmentType: string
  location: string
  salaryMin?: number
  salaryMax?: number
  companyName: string
  applyUrl?: string
}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: job.title,
    description: job.description,
    datePosted: job.datePosted,
    employmentType: job.employmentType.toUpperCase().replace('-', '_'),
    jobLocation: {
      '@type': 'Place',
      address: {
        '@type': 'PostalAddress',
        addressLocality: job.location,
      },
    },
    hiringOrganization: {
      '@type': 'Organization',
      name: job.companyName,
    },
    ...(job.salaryMin && job.salaryMax && {
      baseSalary: {
        '@type': 'MonetaryAmount',
        currency: 'INR',
        value: {
          '@type': 'QuantitativeValue',
          minValue: job.salaryMin,
          maxValue: job.salaryMax,
          unitText: 'YEAR',
        },
      },
    }),
    ...(job.applyUrl && { applicationContact: { '@type': 'ContactPoint', url: job.applyUrl } }),
  }
}

export function buildRealEstateListingSchema(listing: {
  name: string
  description: string
  url: string
  imageUrl?: string
  price?: string
  /** Free-text address, used when locality is not given. */
  address?: string
  locality?: string
  region?: string
  latitude?: number
  longitude?: number
  /** @id of the company schema in the site layout, so the listing is tied to Bhuwanta. */
  providerId?: string
  /** Starting rate per square yard in INR, for plots priced by area rather than per plot. */
  pricePerSqYd?: number
  status?: string
}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'RealEstateListing',
    name: listing.name,
    description: listing.description,
    url: listing.url,
    ...(listing.imageUrl && { image: listing.imageUrl }),
    ...(listing.price && {
      offers: {
        '@type': 'Offer',
        price: listing.price,
        priceCurrency: 'INR',
      },
    }),
    ...(!listing.price && listing.pricePerSqYd && {
      offers: {
        '@type': 'Offer',
        priceCurrency: 'INR',
        priceSpecification: {
          '@type': 'UnitPriceSpecification',
          price: listing.pricePerSqYd,
          priceCurrency: 'INR',
          // UN/CEFACT code for square yard
          unitCode: 'YDK',
          unitText: 'square yard',
          referenceQuantity: { '@type': 'QuantitativeValue', value: 1, unitCode: 'YDK' },
        },
      },
    }),
    // RealEstateListing is a page type, so the plot's address and coordinates belong on the place it is about
    // (contentLocation), not on the listing itself.
    ...((listing.locality || listing.address) && {
      contentLocation: {
        '@type': 'Place',
        name: listing.name,
        address: listing.locality
          ? {
              '@type': 'PostalAddress',
              addressLocality: listing.locality,
              ...(listing.region && { addressRegion: listing.region }),
              addressCountry: 'IN',
            }
          : { '@type': 'PostalAddress', streetAddress: listing.address },
        ...(listing.latitude !== undefined && listing.longitude !== undefined && {
          geo: { '@type': 'GeoCoordinates', latitude: listing.latitude, longitude: listing.longitude },
        }),
      },
    }),
    ...(listing.providerId && { provider: { '@id': listing.providerId } }),
  }
}

export function buildPersonSchema(person: {
  name: string
  jobTitle?: string
  image?: string
  url?: string
  sameAs?: string[]
}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: person.name,
    ...(person.jobTitle && { jobTitle: person.jobTitle }),
    ...(person.image && { image: person.image }),
    ...(person.url && { url: person.url }),
    ...(person.sameAs?.length && { sameAs: person.sameAs }),
  }
}

export function buildImageGallerySchema(images: Array<{ url: string; caption?: string }>) {
  return {
    '@context': 'https://schema.org',
    '@type': 'ImageGallery',
    image: images.map((img) => ({
      '@type': 'ImageObject',
      contentUrl: img.url,
      ...(img.caption && { caption: img.caption }),
    })),
  }
}

// One per video on /projects/<slug>/videos. This is what makes those pages
// eligible for video rich results and Google's Videos tab — without it the
// page is just an embed grid as far as search is concerned.
export function buildVideoObjectSchema(video: {
  name: string
  description?: string
  thumbnailUrl?: string
  contentUrl?: string
  embedUrl?: string
  uploadDate: string
  pageUrl: string
}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name: video.name,
    description: video.description || video.name,
    // uploadDate is required by Google for video rich results; editors often
    // leave the date blank. It used to fall back to today's date, which changed
    // on every rebuild, so callers now pass a real date (the recording date, or
    // when the file was uploaded) and leave out a video that has neither.
    uploadDate: video.uploadDate,
    ...(video.thumbnailUrl ? { thumbnailUrl: [video.thumbnailUrl] } : {}),
    ...(video.contentUrl ? { contentUrl: video.contentUrl } : {}),
    ...(video.embedUrl ? { embedUrl: video.embedUrl } : {}),
    publisher: {
      '@type': 'Organization',
      name: 'Bhuwanta',
    },
    mainEntityOfPage: video.pageUrl,
  }
}
