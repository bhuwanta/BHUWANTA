'use client'

import { useEffect, useState } from 'react'
import { AlertCircle, ArrowDown, ArrowUp, CheckCircle2, GripVertical, Loader2, PanelLeft, RotateCcw } from 'lucide-react'
import { getEffectivePermissionsClient } from '@/app/(CRM_SOFTWARE)/crm/modules/actions'
import { applySidebarOrder, SIDEBAR_ORDER_EVENT, visibleNavigation, type NavItem } from '@/components/dashboard/nav-items'
import { getMySidebarOrder, saveMySidebarOrder } from './sidebar-order-actions'

export default function SidebarOrderCard() {
  const [visible, setVisible] = useState<NavItem[]>([])
  const [saved, setSaved] = useState<string[]>([])      // ids as currently stored (or default)
  const [items, setItems] = useState<NavItem[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [dragId, setDragId] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  useEffect(() => {
    (async () => {
      try {
        const [perms, ord] = await Promise.all([getEffectivePermissionsClient(), getMySidebarOrder()])
        const vis = visibleNavigation(perms)
        const ordered = applySidebarOrder(vis, ord.order)
        setVisible(vis); setItems(ordered); setSaved(ordered.map(i => i.id))
      } finally { setLoading(false) }
    })()
  }, [])

  const dirty = items.map(i => i.id).join() !== saved.join()

  function move(from: number, to: number) {
    if (to < 0 || to >= items.length || from === to) return
    const next = [...items]
    const [it] = next.splice(from, 1)
    next.splice(to, 0, it)
    setItems(next); setMsg(null)
  }

  async function persist(order: string[] | null, okText: string) {
    setBusy(true); setMsg(null)
    const res = await saveMySidebarOrder(order)
    setBusy(false)
    if (!res.success) { setMsg({ type: 'error', text: res.error || 'Could not save.' }); return false }
    window.dispatchEvent(new Event(SIDEBAR_ORDER_EVENT))
    setMsg({ type: 'success', text: okText })
    return true
  }

  async function save() {
    // Keep ids this person can't see out of the stored list? They're harmless, but we only store visible ones.
    const ids = items.map(i => i.id)
    if (await persist(ids, 'Sidebar order saved.')) setSaved(ids)
  }

  async function reset() {
    if (await persist(null, 'Sidebar order reset to default.')) {
      setItems(visible); setSaved(visible.map(i => i.id))
    }
  }

  return (
    <div className="bg-white border border-[#e8ecf2] rounded-xl shadow-sm p-5">
      <div className="flex items-start gap-3 mb-4 pr-8">
        <div className="w-9 h-9 rounded-lg bg-[#1e3a5f]/10 flex items-center justify-center shrink-0">
          <PanelLeft className="w-4 h-4 text-[#1e3a5f]" />
        </div>
        <div>
          <h2 className="text-base font-bold text-[#0f1d33]">Sidebar Order</h2>
          <p className="text-xs text-[#5a6a82] mt-0.5">Drag, or use the arrows, to put your most-used pages first. Saved to your account, so it applies every time you sign in.</p>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-[#5a6a82]"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</div>
      ) : (
        <div className="space-y-1.5">
          {items.map((item, idx) => (
            <div
              key={item.id}
              draggable
              onDragStart={() => setDragId(item.id)}
              onDragOver={e => e.preventDefault()}
              onDrop={() => { if (dragId) move(items.findIndex(i => i.id === dragId), idx); setDragId(null) }}
              onDragEnd={() => setDragId(null)}
              className={`flex items-center gap-2 border rounded-lg px-2.5 py-2 bg-white transition-colors ${dragId === item.id ? 'border-[#c4a55a] bg-[#c4a55a]/5' : 'border-[#e8ecf2] hover:bg-[#f7f8fa]'}`}
            >
              <GripVertical className="w-4 h-4 text-[#a0abbb] cursor-grab shrink-0" aria-hidden />
              <span className="text-xs font-semibold text-[#a0abbb] w-5 shrink-0">{idx + 1}</span>
              <span className="text-sm font-medium text-[#0f1d33] flex-1">{item.name}</span>
              <button type="button" onClick={() => move(idx, idx - 1)} disabled={idx === 0 || busy} title="Move up" aria-label={`Move ${item.name} up`}
                className="crm-tap p-1 rounded text-[#5a6a82] hover:bg-[#f3f5f8] disabled:opacity-30"><ArrowUp className="w-3.5 h-3.5" /></button>
              <button type="button" onClick={() => move(idx, idx + 1)} disabled={idx === items.length - 1 || busy} title="Move down" aria-label={`Move ${item.name} down`}
                className="crm-tap p-1 rounded text-[#5a6a82] hover:bg-[#f3f5f8] disabled:opacity-30"><ArrowDown className="w-3.5 h-3.5" /></button>
            </div>
          ))}
        </div>
      )}

      {msg && (
        <p className={`flex items-center gap-1.5 text-xs mt-3 ${msg.type === 'success' ? 'text-emerald-700' : 'text-red-700'}`}>
          {msg.type === 'success' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
          {msg.text}
        </p>
      )}

      <div className="flex items-center justify-between gap-2 mt-4">
        <button type="button" onClick={reset} disabled={busy || loading}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#5a6a82] hover:bg-[#f3f5f8] rounded-lg transition-colors disabled:opacity-40">
          <RotateCcw className="w-3.5 h-3.5" /> Reset to default
        </button>
        <div className="flex items-center gap-2">
          {dirty && (
            <button type="button" onClick={() => { setItems(applySidebarOrder(visible, saved)); setMsg(null) }} disabled={busy}
              className="px-3 py-2 text-xs font-semibold text-[#5a6a82] hover:bg-[#f3f5f8] rounded-lg transition-colors">Cancel</button>
          )}
          <button type="button" onClick={save} disabled={!dirty || busy || loading}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0f1d33] hover:bg-[#1e3a5f] rounded-lg transition-colors disabled:opacity-40">
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}Save order
          </button>
        </div>
      </div>
    </div>
  )
}
