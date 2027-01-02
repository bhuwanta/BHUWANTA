import { parseContactPhone } from '@/lib/phone-input'

/** Shown as the lead's source in the CRM. Must match the row in the lead_sources table. */
export const AGENT_LEAD_SOURCE = 'Agent Form'

/**
 * The agent name (Modules → Agent Names) of the login that Meta's reviewers test the CRM with. A lead goes to the agent
 * picked on the form, so this name is never offered or accepted there: no real customer may reach the reviewers.
 */
export const META_REVIEWER = 'Meta Reviewer'

export const AGENT_LEAD_LIMITS = { name: 100, email: 150, phone: 25, agent: 100, project: 150, notes: 1000 } as const

export type AgentLeadField = 'name' | 'phone' | 'email' | 'agent' | 'project' | 'notes'
export interface AgentLead { name: string; phone: string; email: string; agent: string; project: string; notes: string }

const oneLine = (value: unknown) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''

/** The same check runs in the form and on the server, so both always agree. */
export function checkAgentLead(input: Partial<Record<AgentLeadField, unknown>>): { lead: AgentLead | null; errors: Partial<Record<AgentLeadField, string>> } {
  const name = oneLine(input.name)
  const email = oneLine(input.email).toLowerCase()
  const agent = oneLine(input.agent)
  // Kept exactly as listed: project names in the website's list can carry their own spacing
  const project = typeof input.project === 'string' ? input.project : ''
  const notes = typeof input.notes === 'string' ? input.notes.trim() : ''
  const phoneText = oneLine(input.phone)
  const phone = phoneText.length <= AGENT_LEAD_LIMITS.phone ? parseContactPhone(phoneText) : null

  const errors: Partial<Record<AgentLeadField, string>> = {}
  if (!name) errors.name = 'Enter the customer’s name.'
  else if (name.length > AGENT_LEAD_LIMITS.name) errors.name = `Keep the name under ${AGENT_LEAD_LIMITS.name} characters.`
  if (!phoneText) errors.phone = 'Enter the customer’s mobile number.'
  else if (!phone) errors.phone = 'Enter a valid mobile number. For numbers outside India, start with + and the country code.'
  if (email && (email.length > AGENT_LEAD_LIMITS.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) errors.email = 'Enter a valid email address, or leave it empty.'
  if (!agent || agent === META_REVIEWER) errors.agent = 'Choose the agent’s name.'
  else if (agent.length > AGENT_LEAD_LIMITS.agent) errors.agent = `Keep the agent name under ${AGENT_LEAD_LIMITS.agent} characters.`
  if (project.length > AGENT_LEAD_LIMITS.project) errors.project = 'Choose a project from the list.'
  if (notes.length > AGENT_LEAD_LIMITS.notes) errors.notes = `Keep the notes under ${AGENT_LEAD_LIMITS.notes} characters.`

  if (Object.keys(errors).length || !phone) return { lead: null, errors }
  return { lead: { name, phone: phone.storageValue, email, agent, project, notes }, errors }
}
