import { META_REVIEWER } from '@/lib/agent-lead'
import { getLeadProjects } from '@/lib/lead-projects'
import { displayProjectName } from '@/lib/project-links'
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
  const loadAgents = async (): Promise<string[] | null> => {
    try {
      const { data, error } = await createServiceClient().from('lead_agents').select('name').is('removed_at', null).order('name')
      if (error) throw error
      return (data ?? []).map((a: { name: string }) => a.name).filter((name: string) => name !== META_REVIEWER)
    } catch (e) {
      console.error('Lead form: could not load agent names', e)
      return null
    }
  }
  // The project is optional, so the form still works without the list
  const loadProjects = async () => {
    try {
      return (await getLeadProjects()).map((p) => ({ value: p.name, label: displayProjectName(p.name) }))
    } catch (e) {
      console.error('Lead form: could not load projects', e)
      return []
    }
  }
  const [agents, projects] = await Promise.all([loadAgents(), loadProjects()])
  return <LeadFormClient agents={agents} projects={projects} />
}
