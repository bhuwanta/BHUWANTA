'use client'

import { useEffect, useRef, useState } from 'react'
import { Loader2, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { deleteAdminUsers } from '../actions'
import BackCloses from '@/components/BackCloses'

const people = (n: number) => `${n} user${n === 1 ? '' : 's'}`

/** Asks once, with every name shown, then deletes the selected users. */
export default function BulkDeleteDialog({ users, onClose, onDone }: {
  users: { id: string; name?: string; email?: string; role?: string }[]
  onClose: () => void
  /** The users that were deleted; the others stay selected */
  onDone: (deleted: string[]) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [failed, setFailed] = useState<{ id: string; error: string }[]>([])
  const busyRef = useRef(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busyRef.current) onClose() }
    window.addEventListener('keydown', onKey)
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = before }
  }, [onClose])

  async function remove() {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true); setError(''); setFailed([])
    try {
      const r = await deleteAdminUsers(users.map((u) => u.id))
      if (r.error !== undefined) { setError(r.error); return }
      if (r.deleted.length) toast.success(`${people(r.deleted.length)} deleted`)
      setFailed(r.failed)
      if (!r.failed.length) onClose()
      onDone(r.deleted)
    } catch {
      setError('Could not finish. Refresh the page to see who was deleted, then try again.')
    } finally { busyRef.current = false; setBusy(false) }
  }

  return (
    <div onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose() }} className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f1d33]/50 p-3 backdrop-blur-sm sm:p-4">
      <BackCloses onBack={() => { if (!busy) onClose() }} />
      <div role="alertdialog" aria-modal="true" aria-labelledby="bulk-delete-title" aria-describedby="bulk-delete-text" className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#e8ecf2] px-5 py-4">
          <h3 id="bulk-delete-title" className="flex items-center gap-2 text-lg font-semibold text-[#0f1d33]"><Trash2 className="h-5 w-5 text-red-600" /> Delete {people(users.length)}?</h3>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="crm-tap rounded-lg p-1.5 text-[#5a6a82] hover:bg-[#f3f5f8] disabled:opacity-50"><X className="h-5 w-5" /></button>
        </div>
        <div className="space-y-4 overflow-y-auto px-5 py-4">
          <ul className="max-h-60 divide-y divide-[#e8ecf2] overflow-y-auto rounded-lg border border-[#e8ecf2]">
            {users.map((u) => {
              const problem = failed.find((f) => f.id === u.id)?.error
              return (
                <li key={u.id} className="px-3 py-2">
                  <span className="block break-words text-sm font-medium text-[#0f1d33]">{u.name || u.email}{u.role && <span className="font-normal text-[#5a6a82]"> · {u.role}</span>}</span>
                  {u.name && <span className="block break-all text-xs text-[#5a6a82]">{u.email}</span>}
                  {problem && <span className="block text-xs font-medium text-red-600">Not deleted: {problem}</span>}
                </li>
              )
            })}
          </ul>
          <p id="bulk-delete-text" className="text-sm text-[#5a6a82]"><b className="text-[#0f1d33]">This cannot be undone.</b> They can no longer sign in, and their paired phone is disconnected. Leads, calls and recordings stay in the CRM.</p>
          {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-[#e8ecf2] px-5 py-3.5">
          <button type="button" onClick={onClose} disabled={busy} autoFocus className="rounded-lg px-4 py-2 text-sm font-medium text-[#5a6a82] hover:bg-[#f3f5f8] disabled:opacity-50 max-lg:min-h-11">Cancel</button>
          <button type="button" onClick={remove} disabled={busy} className="inline-flex items-center justify-center rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50 max-lg:min-h-11">
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{busy ? 'Deleting…' : `Delete ${people(users.length)}`}
          </button>
        </div>
      </div>
    </div>
  )
}
