import LeadFormClient from './LeadFormClient'

// Opened by agents at leads.bhuwanta.com (see src/proxy.ts); not a page for search engines.
export const metadata = {
  title: 'Lead Form',
  robots: { index: false, follow: false },
}

export default function LeadFormPage() {
  return <LeadFormClient />
}
