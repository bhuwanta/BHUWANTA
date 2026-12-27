'use client'

import { useState } from 'react'
import { Loader2, Plus, Trash2, Users } from 'lucide-react'
import { createLeadAgent, deleteLeadAgent, getLeadAgents, type LeadAgent } from '../lead-agents-actions'

export default function LeadAgentManager({ initialAgents }: { initialAgents: LeadAgent[] }) {
  const [agents, setAgents] = useState(initialAgents)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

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
    if (await run(() => createLeadAgent(clean), `Added “${clean}”. The name now shows on the lead form and in Edit Lead.`)) setName('')
  }

  async function remove(a: LeadAgent) {
    if (busy) return
    if (!window.confirm(`Remove "${a.name}" from the agent list? Their leads keep the name.`)) return
    await run(() => deleteLeadAgent(a.id), `Removed “${a.name}” from the list.`)
  }

  return (
    <div className="rounded-xl border border-[#e8ecf2] bg-white shadow-sm overflow-hidden">
      <div className="border-b border-[#e8ecf2] px-6 py-5">
        <div className="flex items-center gap-2">
          <Users className="h-5 w-5 text-[#c4a55a]" />
          <h2 className="text-lg font-medium text-[#0f1d33]">Agent Names</h2>
        </div>
        <p className="mt-1 text-sm text-[#5a6a82]">
          These names show on the lead form at leads.bhuwanta.com and in the Edit Lead popup. Removing a name doesn’t change the leads that agent already has.
        </p>
      </div>
      <div className="px-6 py-5 space-y-4">
        {msg && <div role="status" className={`p-3 rounded-md text-sm ${msg.type === 'success' ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-600'}`}>{msg.text}</div>}
        {agents.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[#e8ecf2] px-4 py-5 text-center text-sm text-[#5a6a82]">No agent names yet. Leads can’t be sent from the form until you add one.</p>
        ) : (
          <ul className="max-h-80 divide-y divide-[#e8ecf2] overflow-y-auto rounded-lg border border-[#e8ecf2]">
            {agents.map(a => (
              <li key={a.id} className="flex items-center gap-3 px-4 py-2.5">
                <span className="min-w-0 flex-1 break-words text-sm font-medium text-[#0f1d33]">{a.name}</span>
                <button onClick={() => remove(a)} disabled={busy} aria-label={`Remove ${a.name}`}
                  className="rounded p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-40"><Trash2 className="h-4 w-4" /></button>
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
