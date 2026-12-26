'use client'

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import {
  BRANDING_BROADCAST_CHANNEL,
  buildIconUrls,
  EMPTY_PUBLIC_BRANDING,
  type PublicBranding,
} from '@/lib/branding-types'
import { BRANDING_EVENT } from '@/lib/company-name'

interface BrandingContextValue {
  branding: PublicBranding
  updateBranding: (next: Partial<PublicBranding>) => void
}

const BrandingContext = createContext<BrandingContextValue>({
  branding: EMPTY_PUBLIC_BRANDING,
  updateBranding: () => {},
})

/**
 * Updates favicon, shortcut icon, and apple-touch-icon `<link>` tags in place
 * WITHOUT removing React-managed head nodes (removing React-owned `<link>` tags
 * in React 19 / Next.js 16 throws `Cannot read properties of null (reading 'removeChild')`).
 */
export function applyFaviconsToDom(version: string) {
  if (typeof document === 'undefined') return
  const urls = buildIconUrls(version)
  const head = document.head
  if (!head) return

  const iconLinks = Array.from(head.querySelectorAll<HTMLLinkElement>('link[rel="icon"]'))
  if (iconLinks.length > 0) {
    for (const link of iconLinks) {
      const sizes = link.getAttribute('sizes') || ''
      const type = link.getAttribute('type') || ''
      if (sizes.includes('192')) {
        link.href = urls.icon192
      } else if (sizes.includes('32') && !sizes.includes('16')) {
        link.href = urls.icon32
      } else if (type.includes('png') && !sizes) {
        link.href = urls.icon192
      } else {
        link.href = urls.faviconIco
      }
    }
  } else {
    const link = document.createElement('link')
    link.rel = 'icon'
    link.href = urls.faviconIco
    link.type = 'image/x-icon'
    link.setAttribute('data-branding-fallback', 'true')
    head.appendChild(link)
  }

  for (const link of Array.from(head.querySelectorAll<HTMLLinkElement>('link[rel="shortcut icon"]'))) {
    link.href = urls.faviconIco
  }

  for (const link of Array.from(head.querySelectorAll<HTMLLinkElement>('link[rel="apple-touch-icon"]'))) {
    link.href = urls.appleTouchIcon
  }
}

export function BrandingProvider({
  initialBranding,
  children,
}: {
  initialBranding: PublicBranding
  children: React.ReactNode
}) {
  const [override, setOverride] = useState<{ baseVersion: string; data: PublicBranding } | null>(null)
  const base = initialBranding || EMPTY_PUBLIC_BRANDING
  const branding = override && override.baseVersion === base.version ? override.data : base

  const commit = useCallback((next: PublicBranding, broadcast: boolean) => {
    setOverride({ baseVersion: base.version, data: next })
    applyFaviconsToDom(next.version)
    if (broadcast) {
      window.dispatchEvent(new CustomEvent(BRANDING_EVENT, { detail: next }))
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          const ch = new BroadcastChannel(BRANDING_BROADCAST_CHANNEL)
          ch.postMessage(next)
          ch.close()
        }
      } catch {
        // Ignore browsers blocking BroadcastChannel.
      }
    }
  }, [base.version])

  const updateBranding = useCallback(
    (patch: Partial<PublicBranding>) => {
      const next: PublicBranding = { ...branding, ...patch }
      commit(next, true)
    },
    [branding, commit]
  )

  useEffect(() => {
    const onCustomEvent = (event: Event) => {
      const detail = (event as CustomEvent<PublicBranding | undefined>).detail
      if (detail && typeof detail === 'object' && 'version' in detail) {
        setOverride({ baseVersion: base.version, data: detail })
        applyFaviconsToDom(detail.version)
      }
    }

    let channel: BroadcastChannel | null = null
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(BRANDING_BROADCAST_CHANNEL)
        channel.onmessage = (event) => {
          const data = event.data as PublicBranding | undefined
          if (data && typeof data === 'object' && 'version' in data) {
            commit(data, false)
          }
        }
      }
    } catch {
      channel = null
    }

    window.addEventListener(BRANDING_EVENT, onCustomEvent)
    return () => {
      window.removeEventListener(BRANDING_EVENT, onCustomEvent)
      channel?.close()
    }
  }, [base.version, commit])

  return (
    <BrandingContext.Provider value={{ branding, updateBranding }}>
      {children}
    </BrandingContext.Provider>
  )
}

export function useBranding(): BrandingContextValue {
  return useContext(BrandingContext)
}
