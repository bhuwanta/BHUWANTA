'use client'

import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, GripVertical, ListOrdered, Loader2 } from 'lucide-react'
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
    <div className="rounded-xl border border-[#e8ecf2] bg-white shadow-sm overflow-hidden">
      <div className="border-b border-[#e8ecf2] px-6 py-5">
        <div className="flex items-center gap-2">
          <ListOrdered className="h-5 w-5 text-[#c4a55a]" />
          <h2 className="text-lg font-medium text-[#0f1d33]">Sidebar Order</h2>
        </div>
        <p className="mt-1 text-sm text-[#5a6a82]">Drag a menu, or use the arrows, to rearrange your sidebar. Only you see this order.</p>
      </div>
      <div className="px-6 py-6 space-y-4">
        {msg && (
          <div className={`p-3 rounded-md text-sm ${msg.type === 'success' ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-600'}`}>{msg.text}</div>
        )}
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-[#5a6a82]"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</div>
        ) : (
          <ul className="space-y-2">
            {items.map((item, idx) => (
              <li
                key={item.id}
                draggable
                onDragStart={() => setDragId(item.id)}
                onDragOver={e => e.preventDefault()}
                onDrop={() => { if (dragId) move(items.findIndex(i => i.id === dragId), idx); setDragId(null) }}
                onDragEnd={() => setDragId(null)}
                className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 bg-white ${dragId === item.id ? 'opacity-50 border-[#c4a55a]' : 'border-[#e8ecf2]'}`}
              >
                <GripVertical className="h-4 w-4 text-[#9aa7ba] cursor-grab shrink-0" aria-hidden />
                <item.icon className="h-5 w-5 text-[#1e3a5f] shrink-0" aria-hidden />
                <span className="flex-1 text-sm font-medium text-[#0f1d33]">{item.name}</span>
                <button type="button" onClick={() => move(idx, idx - 1)} disabled={idx === 0 || busy} aria-label={`Move ${item.name} up`}
                  className="rounded p-1.5 text-[#5a6a82] hover:bg-[#f3f5f8] disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
                <button type="button" onClick={() => move(idx, idx + 1)} disabled={idx === items.length - 1 || busy} aria-label={`Move ${item.name} down`}
                  className="rounded p-1.5 text-[#5a6a82] hover:bg-[#f3f5f8] disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-2 pt-2">
          <button type="button" onClick={save} disabled={!dirty || busy || loading}
            className="inline-flex items-center rounded-md bg-[#1e3a5f] px-4 py-2 text-sm font-medium text-white hover:bg-[#0f1d33] disabled:opacity-50">
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save order
          </button>
          <button type="button" onClick={() => { setItems(applySidebarOrder(visible, saved)); setMsg(null) }} disabled={!dirty || busy}
            className="rounded-md border border-[#e8ecf2] px-4 py-2 text-sm font-medium text-[#5a6a82] hover:bg-[#f3f5f8] disabled:opacity-50">Cancel</button>
          <button type="button" onClick={reset} disabled={busy || loading}
            className="rounded-md px-4 py-2 text-sm font-medium text-[#5a6a82] hover:underline disabled:opacity-50">Reset to default</button>
        </div>
      </div>
    </div>
  )
}
