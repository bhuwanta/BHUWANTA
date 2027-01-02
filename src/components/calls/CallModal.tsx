'use client'

import { useEffect } from 'react'
import { X } from 'lucide-react'
import BackCloses from '@/components/BackCloses'

/**
 * Popup frame for the call screens. Mobile: bottom sheet. Desktop: centered. Esc / backdrop closes.
 * `stay`: the backdrop does nothing, so the second half of a double click on Call, or a stray click
 * while typing notes, does not close it.
 */
export default function CallModal({ icon, title, subtitle, onClose, wide, stay, children }: {
  icon: React.ReactNode; title: string; subtitle?: string | null; onClose: () => void; wide?: boolean; stay?: boolean; children: React.ReactNode
}) {
  useEffect(() => {
    const orig = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => { document.body.style.overflow = orig; window.removeEventListener('keydown', onKey) }
  }, [onClose])
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={stay ? undefined : onClose}>
      <BackCloses onBack={onClose} />
      <div className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl sm:rounded-2xl ${wide ? 'sm:max-w-xl' : 'sm:max-w-md'}`}
        onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={title}>
        <div className="flex items-center justify-between border-b border-[#e8ecf2] px-4 pb-2 pt-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-base font-bold text-[#0f1d33]">{icon} {title}</h2>
            {subtitle && <p className="truncate text-xs text-[#5a6a82]">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg hover:bg-[#f3f5f8]" aria-label="Close">
            <X className="h-5 w-5 text-[#5a6a82]" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4">{children}</div>
      </div>
    </div>
  )
}
