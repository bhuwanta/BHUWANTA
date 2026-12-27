import type { Viewport } from 'next'

// On Android the page gets shorter when the keyboard opens, so popups fit above the keyboard
// instead of behind it. crm/layout.tsx then scrolls to the box being typed in.
export const viewport: Viewport = { interactiveWidget: 'resizes-content' }

export default function CrmSoftwareLayout({ children }: { children: React.ReactNode }) {
  return children
}
