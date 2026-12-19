import ReceiptClient, { type ProjectOption } from './ReceiptClient'
import { sanityFetch } from '@/lib/sanity'
import { randomInvoiceTail } from '@/lib/receipt/format'
import { createServiceClient } from '@/lib/supabase/server'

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
  // The CRM's lead statuses (Modules → Lead Statuses), for the "Lead status" dropdown
  let statuses: { key: string; name: string }[] = []
  try {
    const { data } = await createServiceClient().from('lead_statuses').select('key, name').order('sort_order', { ascending: true }).order('name', { ascending: true })
    statuses = (data ?? []).map((r: any) => ({ key: String(r.key), name: String(r.name) }))
  } catch (e) {
    console.error('receipt: could not load lead statuses', e)
  }
  // The company logo set in the CRM (Settings → Branding)
  let logoUrl = ''
  try {
    const { data } = await createServiceClient().from('crm_settings').select('value').eq('key', 'company_logo_url').maybeSingle()
    if (/^https:\/\//.test(String(data?.value || ''))) logoUrl = String(data!.value)
  } catch (e) {
    console.error('receipt: could not load the CRM logo', e)
  }
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  return <ReceiptClient logoUrl={logoUrl} statuses={statuses} projects={projects} today={today} initialTail={randomInvoiceTail()} />
}
