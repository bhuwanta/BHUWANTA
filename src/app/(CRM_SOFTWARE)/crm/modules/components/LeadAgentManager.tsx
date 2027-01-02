'use client'

import { useEffect, useState } from 'react'
import { Loader2, Plus, Trash2, Users } from 'lucide-react'
import { createLeadAgent, deleteLeadAgent, getAgentLogins, getLeadAgents, setAgentLogin, type LeadAgent } from '../lead-agents-actions'
import { getCrmLogins, type CrmLogin } from '../../leads/assign-actions'
import CrmSelect from '@/components/ui/CrmSelect'

export default function LeadAgentManager({ initialAgents, canLink = false }: { initialAgents: LeadAgent[]; /** Super Admin: connect a name to a login */ canLink?: boolean }) {
  const [agents, setAgents] = useState(initialAgents)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const [people, setPeople] = useState<CrmLogin[]>([])
  const [logins, setLogins] = useState<Record<string, string>>({})
  useEffect(() => {
    if (canLink) Promise.all([getCrmLogins(), getAgentLogins()]).then(([p, l]) => { setPeople(p); setLogins(l) }).catch(() => {})
  }, [canLink])

  async function link(a: LeadAgent, userId: string) {
    if (busy || userId === (logins[a.id] || '')) return
    const person = people.find((p) => p.id === userId)?.name
    const done = person ? `${person} now sees every lead of “${a.name}”, old and new.` : `“${a.name}” is no longer connected to a CRM account. The leads stay with the agent, but that account no longer sees them.`
    if (await run(() => setAgentLogin(a.id, userId || null), done)) setLogins((l) => ({ ...l, [a.id]: userId }))
  }

  async function run(work: () => Promise<{ success: boolean; error?: string }>, done: string) {
    setBusy(true); setMsg(null)
    try {
      const r = await work()
      if (!r.success) { setMsg({ type: 'error', text: r.error || 'Could not save.' }); return false }
      const list = await getLeadAgents()
      if (list.success) setAgents(list.data)
      setMsg({ type: 'success', text: done })
      return true
    } catch {
      setMsg({ type: 'error', text: 'Could not save. Check your internet and try again.' })
      return false
    } finally { setBusy(false) }
  }

  async function add(e: React.FormEvent) {
    e.preventDefault()
    const clean = name.trim()
    if (busy || !clean) return
    if (await run(() => createLeadAgent(clean), `Added “${clean}”. The name now shows on the lead form and under “Assigned to” on Leads.`)) setName('')
  }

  async function remove(a: LeadAgent) {
    if (busy) return
    if (!window.confirm(`Remove "${a.name}" from the agent list? Their leads keep the name.`)) return
    await run(() => deleteLeadAgent(a.id), `Removed “${a.name}” from the list.`)
  }

  return (
    <div className="rounded-xl border border-[#e8ecf2] bg-white shadow-sm">
      <div className="border-b border-[#e8ecf2] px-6 py-5">
        <div className="flex items-center gap-2">
          <Users className="h-5 w-5 text-[#c4a55a]" />
          <h2 className="text-lg font-medium text-[#0f1d33]">Agent Names</h2>
        </div>
        <p className="mt-1 text-sm text-[#5a6a82]">
          These names show on the lead form at leads.bhuwanta.com and under “Assigned to” on Leads, where you give leads to them. Removing a name doesn’t change the leads that agent already has.
          {canLink && people.length > 0 && ' If the agent also signs in to the CRM, choose their account next to the name: they then see all leads given to that name. If they only use the form, leave it as “Not connected”.'}
        </p>
      </div>
      <div className="px-6 py-5 space-y-4">
        {msg && <div role="status" className={`p-3 rounded-md text-sm ${msg.type === 'success' ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-600'}`}>{msg.text}</div>}
        {agents.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[#e8ecf2] px-4 py-5 text-center text-sm text-[#5a6a82]">No agent names yet. Leads can’t be sent from the form until you add one.</p>
        ) : (
          <ul className="divide-y divide-[#e8ecf2] rounded-lg border border-[#e8ecf2]">
            {agents.map(a => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
                <span className="min-w-0 flex-1 break-words text-sm font-medium text-[#0f1d33]">{a.name}</span>
                {canLink && people.length > 0 && (
                  <div className="order-last w-full sm:order-none sm:w-64">
                    <span className="mb-1 block text-xs font-medium text-[#5a6a82]">CRM account</span>
                    <CrmSelect ariaLabel={`CRM account of ${a.name}`} value={logins[a.id] || ''} onChange={(v) => link(a, v)} disabled={busy} className="w-full"
                      options={[{ value: '', label: 'Not connected' }, ...people.map((p) => ({ value: p.id, label: `${p.name} (${p.role})` }))]} />
                  </div>
                )}
                <button onClick={() => remove(a)} disabled={busy} aria-label={`Remove ${a.name}`}
                  className="crm-tap rounded p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-40"><Trash2 className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={add} className="flex gap-2">
          <input value={name} onChange={e => setName(e.target.value)} maxLength={100} placeholder="Agent name, e.g. Suresh Kumar" aria-label="New agent name"
            className="min-w-0 flex-1 rounded-md border border-[#e8ecf2] px-3 py-2 text-sm focus:border-[#c4a55a] focus:outline-none focus:ring-1 focus:ring-[#c4a55a]" />
          <button type="submit" disabled={busy || !name.trim()}
            className="inline-flex items-center rounded-md bg-[#1e3a5f] px-4 py-2 text-sm font-medium text-white hover:bg-[#0f1d33] disabled:opacity-50">
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-1 h-4 w-4" />}Add
          </button>
        </form>
      </div>
    </div>
  )
}
