'use client'

import { useEffect, useMemo, useState } from 'react'
import { Loader2, Search, UserPlus, X } from 'lucide-react'
import { toast } from 'sonner'
import { assignLeads, type Assignee } from '../assign-actions'
import BackCloses from '@/components/BackCloses'

const plural = (n: number) => `${n} lead${n === 1 ? '' : 's'}`

/** Gives the selected leads to one or more agents (Modules → Agent Names): shared out equally, or all of them to everyone. */
export default function AssignLeadsDialog({ people, selectedIds, listCount, loadListIds, onClose, onDone }: {
  people: Assignee[]
  selectedIds: string[]
  /** How many leads match the filters, over all pages */
  listCount: number
  loadListIds: () => Promise<string[]>
  onClose: () => void
  onDone: () => void
}) {
  const [chosen, setChosen] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const [split, setSplit] = useState(true)
  const [keep, setKeep] = useState(false)
  const [wholeList, setWholeList] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const shown = useMemo(() => people.filter((p) => `${p.name} ${p.login?.name || ''}`.toLowerCase().includes(search.trim().toLowerCase())), [people, search])
  const total = wholeList ? listCount : selectedIds.length
  const sharing = split && chosen.length > 1
  const low = Math.floor(total / Math.max(1, chosen.length))
  const each = total % Math.max(1, chosen.length) ? `${low} or ${low + 1}` : String(low)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', onKey)
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = before }
  }, [busy, onClose])

  async function save(agentIds: string[]) {
    if (busy) return
    if (!agentIds.length && !window.confirm(`Take back ${plural(total)}? Nobody will have them until you assign them again.`)) return
    setBusy(true); setError('')
    try {
      const ids = wholeList ? await loadListIds() : selectedIds
      const r = await assignLeads(ids, agentIds, { split: sharing && agentIds.length > 0, keep })
      if (!r.ok) { setError(r.error); return }
      const names = people.filter((p) => agentIds.includes(p.id)).map((p) => p.name)
      toast.success(!names.length ? `${plural(r.count)} taken back` : `${plural(r.count)} assigned to ${names.length > 2 ? `${names.length} agents` : names.join(' and ')}`)
      onDone()
    } catch {
      setError('Could not assign the leads. Refresh the page and try again.')
    } finally { setBusy(false) }
  }

  const choice = (on: boolean) => `flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 ${on ? 'border-[#1e3a5f] bg-[#f0f4f9]' : 'border-[#e8ecf2]'}`

  return (
    <div onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose() }} className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f1d33]/50 p-3 sm:p-4">
      <BackCloses onBack={() => { if (!busy) onClose() }} />
      <div role="dialog" aria-modal="true" aria-labelledby="assign-title" className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#e8ecf2] px-4 py-3.5 sm:px-5">
          <h2 id="assign-title" className="text-lg font-bold text-[#0f1d33]">Assign {plural(total)}</h2>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="rounded-md p-1.5 text-[#5a6a82] hover:bg-[#f3f5f8] hover:text-[#0f1d33]"><X className="h-5 w-5" /></button>
        </div>

        <div className="space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
          {listCount > selectedIds.length && (
            <div role="radiogroup" aria-label="Which leads" className="grid gap-2 sm:grid-cols-2">
              {[{ all: false, label: `The ${selectedIds.length} I selected` }, { all: true, label: `All ${listCount} in this list` }].map((o) => (
                <label key={o.label} className={choice(wholeList === o.all)}>
                  <input type="radio" name="assign-which" checked={wholeList === o.all} onChange={() => setWholeList(o.all)} className="mt-0.5 h-4 w-4 shrink-0 accent-[#1e3a5f]" />
                  <span className="text-sm font-medium text-[#0f1d33]">{o.label}</span>
                </label>
              ))}
            </div>
          )}

          <div>
            <h3 className="mb-1.5 text-sm font-semibold text-[#0f1d33]">Assign to</h3>
            {people.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[#e8ecf2] px-4 py-5 text-center text-sm text-[#5a6a82]">There are no agents yet. Add them in Modules → Agent Names first.</p>
            ) : (
              <div className="rounded-lg border border-[#e8ecf2]">
                {people.length > 6 && (
                  <div className="flex items-center gap-2 border-b border-[#e8ecf2] px-3 py-2">
                    <Search className="h-4 w-4 shrink-0 text-[#5a6a82]" />
                    <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name" aria-label="Search agents" className="w-full bg-transparent text-sm text-[#0f1d33] outline-none placeholder:text-[#5a6a82]" />
                  </div>
                )}
                <ul className="max-h-56 divide-y divide-[#e8ecf2] overflow-y-auto">
                  {shown.map((p) => (
                    <li key={p.id}>
                      <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-[#f7f8fa]">
                        <input type="checkbox" checked={chosen.includes(p.id)} onChange={() => setChosen((c) => (c.includes(p.id) ? c.filter((x) => x !== p.id) : [...c, p.id]))} className="h-4 w-4 shrink-0 accent-[#1e3a5f]" />
                        <span className="min-w-0 flex-1">
                          <span className="block break-words text-sm font-medium text-[#0f1d33]">{p.name}</span>
                          {p.login ? <span className="block text-xs text-[#5a6a82]">CRM account: {p.login.name} ({p.login.role}){p.login.seesAll && ' · sees all leads anyway'}</span>
                            : <span className="block text-xs font-medium text-orange-700">No CRM account connected. Connect one in Modules if they should see these leads in the CRM.</span>}
                          {p.login?.problem && <span className="block text-xs font-medium text-orange-700">{p.login.problem}</span>}
                        </span>
                      </label>
                    </li>
                  ))}
                  {shown.length === 0 && <li className="px-3 py-4 text-center text-sm text-[#5a6a82]">No one found.</li>}
                </ul>
              </div>
            )}
          </div>

          {chosen.length > 1 && (
            <div role="radiogroup" aria-label="How to share the leads" className="grid gap-2 sm:grid-cols-2">
              {[{ on: true, label: 'Split equally', hint: `${each} lead${each === '1' ? '' : 's'} each` }, { on: false, label: 'Everyone gets all', hint: `The same ${plural(total)} for each agent` }].map((o) => (
                <label key={o.label} className={choice(split === o.on)}>
                  <input type="radio" name="assign-share" checked={split === o.on} onChange={() => setSplit(o.on)} className="mt-0.5 h-4 w-4 shrink-0 accent-[#1e3a5f]" />
                  <span>
                    <span className="block text-sm font-medium text-[#0f1d33]">{o.label}</span>
                    <span className="block text-xs text-[#5a6a82]">{o.hint}</span>
                  </span>
                </label>
              ))}
            </div>
          )}

          <label className="flex cursor-pointer items-start gap-2.5">
            <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[#1e3a5f]" />
            <span>
              <span className="block text-sm font-medium text-[#0f1d33]">Also keep the agents who already have these leads</span>
              <span className="block text-xs text-[#5a6a82]">Without this, the leads move to the agents you choose now.</span>
            </span>
          </label>
          {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e8ecf2] px-4 py-3.5 sm:px-5">
          <button type="button" onClick={() => save([])} disabled={busy} className="rounded-lg px-3 py-2 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50">Take back</button>
          <button type="button" onClick={() => save(chosen)} disabled={busy || !chosen.length} className="inline-flex items-center justify-center rounded-lg bg-[#1e3a5f] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0f1d33] disabled:opacity-50">
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <UserPlus className="mr-2 h-4 w-4" />}Assign
          </button>
        </div>
      </div>
    </div>
  )
}
