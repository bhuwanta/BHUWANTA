'use client'

import { useEffect, useRef, useState } from 'react'
import { Eye, EyeOff, Key, Loader2, X } from 'lucide-react'
import { toast } from 'sonner'
import { changeAdminPasswords } from '../actions'
import BackCloses from '@/components/BackCloses'

const people = (n: number) => `${n} user${n === 1 ? '' : 's'}`

/** Sets one new password for several users at once. */
export default function BulkPasswordDialog({ users, onClose, onDone }: {
  users: { id: string; name?: string; email?: string }[]
  onClose: () => void
  /** The users whose password was changed; the others stay selected */
  onDone: (changed: string[]) => void
}) {
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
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

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true); setError(''); setFailed([])
    try {
      const r = await changeAdminPasswords(users.map((u) => u.id), password)
      if (r.error !== undefined) { setError(r.error); return }
      if (r.changed.length) toast.success(`Password changed for ${people(r.changed.length)}`)
      setFailed(r.failed)
      onDone(r.changed)
      if (!r.failed.length) onClose()
    } catch {
      setError('Could not change the passwords. Check your internet and try again.')
    } finally { busyRef.current = false; setBusy(false) }
  }

  return (
    <div onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose() }} className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f1d33]/50 p-3 backdrop-blur-sm sm:p-4">
      <BackCloses onBack={() => { if (!busy) onClose() }} />
      <form onSubmit={save} role="dialog" aria-modal="true" aria-labelledby="bulk-password-title" className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#e8ecf2] px-5 py-4">
          <h3 id="bulk-password-title" className="flex items-center gap-2 text-lg font-semibold text-[#0f1d33]"><Key className="h-5 w-5 text-[#c4a55a]" /> Set password for {people(users.length)}</h3>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="rounded-lg p-1.5 text-[#5a6a82] hover:bg-[#f3f5f8] disabled:opacity-50"><X className="h-5 w-5" /></button>
        </div>
        <div className="space-y-4 overflow-y-auto px-5 py-4">
          <ul className="max-h-44 divide-y divide-[#e8ecf2] overflow-y-auto rounded-lg border border-[#e8ecf2]">
            {users.map((u) => {
              const problem = failed.find((f) => f.id === u.id)?.error
              return (
                <li key={u.id} className="px-3 py-2">
                  <span className="block break-words text-sm font-medium text-[#0f1d33]">{u.name || u.email}</span>
                  {u.name && <span className="block break-all text-xs text-[#5a6a82]">{u.email}</span>}
                  {problem && <span className="block text-xs font-medium text-red-600">Not changed: {problem}</span>}
                </li>
              )
            })}
          </ul>
          <div>
            <label htmlFor="bulk_password" className="mb-1 block text-sm font-medium text-[#0f1d33]">New password</label>
            <div className="relative">
              <input id="bulk_password" type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} maxLength={72} autoComplete="new-password" autoFocus
                className="w-full rounded-lg border border-[#e8ecf2] bg-[#f3f5f8] px-3 py-2.5 pr-11 text-sm text-[#0f1d33] outline-none focus:border-[#1e3a5f]" placeholder="At least 8 characters" />
              <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute inset-y-0 right-0 flex items-center px-3 text-[#5a6a82] hover:text-[#0f1d33]">
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <p className="mt-1.5 text-xs text-[#5a6a82]">Everyone in this list gets the same password. Their old one stops working. No email is sent, so tell them yourself.</p>
          </div>
          {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-[#e8ecf2] px-5 py-3.5">
          <button type="button" onClick={onClose} disabled={busy} className="rounded-lg px-4 py-2 text-sm font-medium text-[#5a6a82] hover:bg-[#f3f5f8] disabled:opacity-50">Cancel</button>
          <button type="submit" disabled={busy || password.length < 8} className="inline-flex items-center justify-center rounded-lg bg-[#1e3a5f] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0f1d33] disabled:opacity-50">
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{busy ? 'Saving…' : 'Save password'}
          </button>
        </div>
      </form>
    </div>
  )
}
