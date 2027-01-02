'use client'

import { useState } from 'react'
import { Loader2, Lock, Plus, Tags, Trash2 } from 'lucide-react'
import { LEAD_SOURCES_EVENT } from '@/components/dashboard/nav-items'
import { createLeadSource, deleteLeadSource, getLeadSources, type LeadSource } from '../lead-sources-actions'

export default function LeadSourceManager({ initialSources }: { initialSources: LeadSource[] }) {
  const [sources, setSources] = useState(initialSources)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  async function reload() { const r = await getLeadSources(); if (r.success) setSources(r.data); window.dispatchEvent(new Event(LEAD_SOURCES_EVENT)) }

  async function add(e: React.FormEvent) {
    e.preventDefault()
    if (busy || !name.trim()) return
    setBusy(true); setMsg(null)
    const r = await createLeadSource(name)
    if (r.success) { setName(''); setMsg({ type: 'success', text: 'Source added. It now has its own page under Leads in the side menu.' }); await reload() }
    else setMsg({ type: 'error', text: r.error || 'Could not add.' })
    setBusy(false)
  }

  async function remove(s: LeadSource) {
    if (busy) return
    if (!window.confirm(`Delete source "${s.name}"? Leads tagged "${s.name}" will move to Unassigned.`)) return
    setBusy(true); setMsg(null)
    const r = await deleteLeadSource(s.id)
    if (r.success) { setMsg({ type: 'success', text: `Deleted "${s.name}". ${r.moved || 0} lead(s) moved to Unassigned.` }); await reload() }
    else setMsg({ type: 'error', text: r.error || 'Could not delete.' })
    setBusy(false)
  }

  return (
    <div className="rounded-xl border border-[#e8ecf2] bg-white shadow-sm overflow-hidden">
      <div className="border-b border-[#e8ecf2] px-6 py-5">
        <div className="flex items-center gap-2">
          <Tags className="h-5 w-5 text-[#c4a55a]" />
          <h2 className="text-lg font-medium text-[#0f1d33]">Lead Sources</h2>
        </div>
        <p className="mt-1 text-sm text-[#5a6a82]">
          Each source has its own page under Leads in the side menu, and shows in the source filter and dropdown. A lead belongs to a source when its source text contains the name. Built-in sources can’t be deleted. Deleting any other source moves its leads to Unassigned.
        </p>
      </div>
      <div className="px-6 py-5 space-y-4">
        {msg && <div className={`p-3 rounded-md text-sm ${msg.type === 'success' ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-600'}`}>{msg.text}</div>}
        <ul className="divide-y divide-[#e8ecf2] rounded-lg border border-[#e8ecf2]">
          {sources.map(s => (
            <li key={s.id} className="flex items-center gap-3 px-4 py-2.5">
              <span className="flex-1 text-sm font-medium text-[#0f1d33]">{s.name}</span>
              {s.is_system ? (
                <span className="inline-flex items-center gap-1 text-[11px] text-[#5a6a82]"><Lock className="h-3 w-3" /> Built in</span>
              ) : (
                <button onClick={() => remove(s)} disabled={busy} aria-label={`Delete ${s.name}`}
                  className="crm-tap rounded p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-40"><Trash2 className="h-4 w-4" /></button>
              )}
            </li>
          ))}
        </ul>
        <form onSubmit={add} className="flex gap-2">
          <input value={name} onChange={e => setName(e.target.value)} maxLength={60} placeholder="New source, e.g. Property Expo"
            className="flex-1 rounded-md border border-[#e8ecf2] px-3 py-2 text-sm focus:border-[#c4a55a] focus:outline-none focus:ring-1 focus:ring-[#c4a55a]" />
          <button type="submit" disabled={busy || !name.trim()}
            className="inline-flex items-center rounded-md bg-[#1e3a5f] px-4 py-2 text-sm font-medium text-white hover:bg-[#0f1d33] disabled:opacity-50">
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-1 h-4 w-4" />}Add
          </button>
        </form>
      </div>
    </div>
  )
}
