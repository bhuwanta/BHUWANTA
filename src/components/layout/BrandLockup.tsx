'use client'

import { BrandLogo } from '@/components/branding/BrandLogo'
import { useBranding } from '@/components/branding/BrandingProvider'

export function BrandLockup({
  tagline = false,
  priority = false,
  className,
}: {
  tagline?: boolean
  priority?: boolean
  className?: string
}) {
  const { branding } = useBranding()
  const label = branding.name
    ? `${branding.name}: Your land. Your legacy.`
    : 'Bhuwanta Developers Pvt Ltd: Your land. Your legacy.'

  return (
    <span
      className={[
        tagline ? 'brand-artwork brand-artwork-footer' : 'brand-artwork',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <BrandLogo
        alt={label}
        priority={priority}
        className="brand-artwork-image h-full w-auto aspect-square rounded-full text-xl"
      />
    </span>
  )
}
