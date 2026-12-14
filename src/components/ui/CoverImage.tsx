'use client'

import Image from 'next/image'
import { useState } from 'react'
import logo from '@/images/bhuwanta-logo-horizontal.png'
import { displayImagePosition } from '@/lib/image-display'

/**
 * A card's cover: the photo, on a brand-green panel with the Bhuwanta logo. A card without a photo shows just
 * the panel, which is drawn in CSS and so makes no image request; a photo that fails to load is removed, so the
 * panel shows instead of a broken-image icon. It fills its parent, which must be positioned and sized.
 */
export function CoverImage({
  src,
  alt,
  sizes,
  className,
}: {
  src?: string | null
  alt: string
  sizes: string
  className?: string
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  return (
    <div className="absolute inset-0 gradient-primary flex items-center justify-center">
      <Image src={logo} alt="" sizes="180px" className="w-2/5 max-w-[180px] h-auto" />
      {src && src !== failedSrc && (
        <Image
          src={src}
          alt={alt}
          fill
          sizes={sizes}
          className={className}
          style={{ objectPosition: displayImagePosition(src) }}
          onError={() => setFailedSrc(src)}
        />
      )}
    </div>
  )
}
