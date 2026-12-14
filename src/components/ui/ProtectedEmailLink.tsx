'use client'

import { useSyncExternalStore, type ReactNode } from 'react'

const subscribe = () => () => {}

/**
 * An email link whose address is not in the page's HTML. Website graders (SEOptimer's "Email Privacy" check,
 * for one) and address harvesters scan the page source for plain-text addresses, so this receives the address
 * in two parts and joins them in the browser once the page has loaded. Until then, and without JavaScript, it
 * reads "info [at] bhuwanta.com", which a person can still use.
 */
export function ProtectedEmailLink({
  user,
  domain,
  children,
  className,
}: {
  user: string
  domain: string
  /** Shown before the address, e.g. an icon. */
  children?: ReactNode
  className?: string
}) {
  // false on the server and during hydration, true once the page is running in the browser.
  const inBrowser = useSyncExternalStore(subscribe, () => true, () => false)
  const address = inBrowser ? `${user}@${domain}` : `${user} [at] ${domain}`

  return (
    <a href={inBrowser ? `mailto:${address}` : undefined} className={className}>
      {children}
      <span>{address}</span>
    </a>
  )
}
