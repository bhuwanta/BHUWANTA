import { createServiceClient } from '@/lib/supabase/server'
import LeadFormClient from './LeadFormClient'

// Opened by agents at leads.bhuwanta.com (see src/proxy.ts); not a page for search engines.
export const metadata = {
  title: 'Lead Form',
  robots: { index: false, follow: false },
}

// A name added in Modules → Agent Names must show the next time the form is opened.
export const dynamic = 'force-dynamic'

export default async function LeadFormPage() {
  // null = could not be read, which is not the same as "no names added yet"
  let agents: string[] | null = null
  try {
    const { data, error } = await createServiceClient().from('lead_agents').select('name').order('name')
    if (error) throw error
    agents = (data ?? []).map((a: { name: string }) => a.name)
  } catch (e) {
    console.error('Lead form: could not load agent names', e)
  }
  return <LeadFormClient agents={agents} />
}
