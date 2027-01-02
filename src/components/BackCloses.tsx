'use client'

import { useEffect, useLayoutEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'
import { popupBack } from '@/lib/popup-back'

/**
 * Put this inside a CRM popup: while the popup is on screen, Back calls `onBack` instead of leaving the page.
 * `onBack` is what the popup's own Close does, and may do nothing while something is being saved.
 */
export default function BackCloses({ onBack }: { onBack: () => void }) {
  const latest = useRef(onBack)
  useEffect(() => { latest.current = onBack })
  useEffect(() => popupBack.opened(() => latest.current()), [])
  return null
}

/** Once, in the CRM layout: listens for Back and knows which page is on screen. */
export function PopupBackListener() {
  const pathname = usePathname()
  useLayoutEffect(() => { popupBack.pageShown(pathname) }, [pathname])
  useEffect(() => popupBack.start(), [])
  return null
}
