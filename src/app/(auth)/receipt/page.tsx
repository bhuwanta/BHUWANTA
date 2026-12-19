import ReceiptClient, { type ProjectOption } from './ReceiptClient'
import { sanityFetch } from '@/lib/sanity'
import { randomInvoiceTail } from '@/lib/receipt/format'

export const metadata = {
  title: 'Payment Invoice Generator',
  robots: { index: false, follow: false },
}

// Rendered per request so the date picker always starts on today's date.
export const dynamic = 'force-dynamic'

// Used only if the CMS can't be reached, so the form never opens empty.
const FALLBACK: ProjectOption[] = [
  { name: 'Collaborate County', location: 'Shabad, Hyderabad' },
  { name: 'Arudra', location: 'Kothur, Hyderabad' },
  { name: 'Vaibhav County', location: 'Sadashivpet, Hyderabad' },
]

// The same active projects the website lists (Sanity "projects" document).
const query = `*[_type == "projects"][0].projectEntries[coalesce(isActive, true) && defined(name)]{ name, location }`

export default async function ReceiptPage() {
  let projects = FALLBACK
  try {
    const rows = await sanityFetch<{ name: string; location?: string }[] | null>({ query, tags: ['projects'] })
    const clean = (rows ?? [])
      .filter((r) => r?.name)
      .map((r) => ({ name: r.name.trim(), location: (r.location ?? '').trim() }))
    if (clean.length) projects = clean
  } catch (e) {
    console.error('receipt: could not load projects from Sanity', e)
  }
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  return <ReceiptClient projects={projects} today={today} initialTail={randomInvoiceTail()} />
}
