'use client'

import { useState } from 'react'
import { cn } from '@/lib/utils'
import { BRANDING_ACCENT_COLOR, BRANDING_DEFAULT_BG_COLOR, getBrandInitials } from '@/lib/branding-types'
import { useBranding } from './BrandingProvider'

export interface BrandLogoProps {
  /** Override logo URL (e.g., live preview inside Logo Studio or SSR prop). */
  src?: string | null
  /** Override company name for alt text and monogram initials fallback. */
  name?: string | null
  alt?: string
  /** Optional explicit square pixel size applied via inline style. */
  size?: number
  priority?: boolean
  className?: string
}

/**
 * Single circular brand emblem rendered identically across the Website, CRM, BDCP Platform,
 * 3D viewer, popups, login screens, and receipts. Falls back cleanly to a code-generated
 * green-and-gold circular monogram when no custom logo is uploaded or if an image fails to load.
 */
export function BrandLogo({
  src,
  name,
  alt,
  size,
  priority = false,
  className,
}: BrandLogoProps) {
  const { branding } = useBranding()
  const [failedUrl, setFailedUrl] = useState<string | null>(null)

  const resolvedSrc = src !== undefined ? (src || '') : branding.logoUrl
  const resolvedName = name !== undefined ? (name || '') : branding.name
  const resolvedAlt = alt !== undefined ? alt : (resolvedName ? `${resolvedName} logo` : 'Company logo')
  const showImage = Boolean(resolvedSrc) && resolvedSrc !== failedUrl
  const style = size ? { width: size, height: size } : undefined

  if (showImage) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={resolvedSrc}
        alt={resolvedAlt}
        width={size}
        height={size}
        style={style}
        decoding={priority ? 'sync' : 'async'}
        fetchPriority={priority ? 'high' : undefined}
        onError={() => setFailedUrl(resolvedSrc)}
        className={cn('rounded-full object-contain shrink-0 block aspect-square', className)}
      />
    )
  }

  const initials = getBrandInitials(resolvedName)
  return (
    <span
      role={resolvedAlt ? 'img' : undefined}
      aria-label={resolvedAlt || undefined}
      aria-hidden={resolvedAlt ? undefined : true}
      style={{
        ...style,
        backgroundColor: BRANDING_DEFAULT_BG_COLOR,
        color: BRANDING_ACCENT_COLOR,
        borderColor: BRANDING_ACCENT_COLOR,
        fontSize: size ? `${Math.max(10, Math.round(size * (initials.length > 1 ? 0.36 : 0.44)))}px` : undefined,
      }}
      className={cn(
        'inline-flex aspect-square shrink-0 items-center justify-center rounded-full border-2 font-bold tracking-tight select-none leading-none',
        !size && 'text-sm',
        className
      )}
    >
      {initials}
    </span>
  )
}
