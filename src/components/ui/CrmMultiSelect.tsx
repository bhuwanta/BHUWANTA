'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'

export interface CrmMultiOption { value: string; label: string; hint?: string }

/**
 * Checklist dropdown: same look as CrmSelect, but each option is a tick box and several can be on.
 * The menu stays open while ticking; click outside or Esc closes it.
 */
export default function CrmMultiSelect({ values, onChange, options, placeholder, ariaLabel, className = '' }: {
  values: string[]
  onChange: (values: string[]) => void
  options: CrmMultiOption[]
  placeholder: string
  ariaLabel?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const listId = useId()

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const flip = (v: string) => onChange(values.includes(v) ? values.filter((x) => x !== v) : [...values, v])
  const chosen = options.filter((o) => values.includes(o.value))
  const label = chosen.length === 0 ? placeholder : chosen.length === 1 ? chosen[0].label : `${chosen.map((o) => o.label).join(' + ')}`

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { if (open) { e.stopPropagation(); setOpen(false) } return }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) { setOpen(true); return }
      setActive((a) => Math.min(options.length - 1, Math.max(0, a + (e.key === 'ArrowDown' ? 1 : -1))))
    } else if ((e.key === 'Enter' || e.key === ' ') && open) {
      e.preventDefault(); flip(options[active].value)
    }
  }

  return (
    <div ref={root} className={`relative ${className}`} onKeyDown={onKeyDown}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-label={ariaLabel} aria-haspopup="listbox" aria-expanded={open} aria-controls={listId}
        className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg border bg-white px-3 text-left text-sm outline-none focus:border-[#1e3a5f] cursor-pointer ${chosen.length ? 'border-[#1e3a5f]/40 text-[#0f1d33]' : 'border-[#e8ecf2] text-[#0f1d33]'}`}>
        <span className="truncate">{label}</span>
        <span className="flex shrink-0 items-center gap-1.5">
          {chosen.length > 1 && <span className="rounded-full bg-[#1e3a5f] px-1.5 text-[10px] font-bold text-white">{chosen.length}</span>}
          <ChevronDown className={`h-4 w-4 text-[#5a6a82] transition-transform ${open ? 'rotate-180' : ''}`} />
        </span>
      </button>
      {open && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 min-w-[220px] rounded-lg border border-[#e8ecf2] bg-white py-1 shadow-lg">
          <ul id={listId} role="listbox" aria-multiselectable="true">
            {options.map((o, i) => {
              const on = values.includes(o.value)
              return (
                <li key={o.value} role="option" aria-selected={on} onMouseEnter={() => setActive(i)} onClick={() => flip(o.value)}
                  className={`flex cursor-pointer items-start gap-2.5 px-3 py-2 text-sm text-[#0f1d33] ${i === active ? 'bg-[#f3f5f8]' : ''}`}>
                  <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${on ? 'border-[#1e3a5f] bg-[#1e3a5f]' : 'border-[#cbd5e1] bg-white'}`}>
                    {on && <Check className="h-3 w-3 text-white" strokeWidth={3} />}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate">{o.label}</span>
                    {o.hint && <span className="block text-[11px] text-[#8a99ad]">{o.hint}</span>}
                  </span>
                </li>
              )
            })}
          </ul>
          {values.length > 0 && (
            <button type="button" onClick={() => onChange([])} className="mt-1 w-full border-t border-[#e8ecf2] px-3 py-2 text-left text-xs font-semibold text-[#1e3a5f] hover:bg-[#f3f5f8] cursor-pointer">Clear</button>
          )}
        </div>
      )}
    </div>
  )
}
