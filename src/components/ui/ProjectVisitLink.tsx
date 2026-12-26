'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ComponentPropsWithoutRef } from 'react'
import { projectVisitHref } from '@/lib/project-links'

/** Keep visitors on a project's inline form when it is available. */
export function ProjectVisitLink({ children, ...props }: Omit<ComponentPropsWithoutRef<'a'>, 'href'>) {
  const pathname = usePathname()
  const href = projectVisitHref(pathname)
  // Native hash navigation also switches the form when a visitor is already on Shabad.
  if (href === '#site-visit') return <a {...props} href={href}>{children}</a>
  return <Link {...props} href={href}>{children}</Link>
}
