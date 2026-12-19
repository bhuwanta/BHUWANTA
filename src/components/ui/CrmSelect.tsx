'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'

export interface CrmSelectOption { value: string; label: string }

/**
 * Dropdown that opens directly under its field at the same width (native <select> popups are drawn by the
 * browser and float wherever it likes). Click-outside / Esc to close, arrow keys + Enter to choose.
 * `name` renders a hidden input so it also works inside plain <form> submissions.
 */
export default function CrmSelect({ value, onChange, options, placeholder = 'Select', name, ariaLabel, disabled, className = '', buttonClassName }: {
  value: string
  onChange: (value: string) => void
  options: CrmSelectOption[]
  placeholder?: string
  name?: string
  ariaLabel?: string
  disabled?: boolean
  className?: string
  /** Replaces the default field look of the button. */
  buttonClassName?: string
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const root = useRef<HTMLDivElement>(null)
  const listId = useId()
  const current = options.find((o) => o.value === value)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const toggle = () => { if (disabled) return; setActive(Math.max(0, options.findIndex((o) => o.value === value))); setOpen((o) => !o) }
  const choose = (v: string) => { onChange(v); setOpen(false) }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return
    if (e.key === 'Escape') { if (open) { e.stopPropagation(); setOpen(false) } return }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) { toggle(); return }
      setActive((a) => Math.min(options.length - 1, Math.max(0, a + (e.key === 'ArrowDown' ? 1 : -1))))
    } else if ((e.key === 'Enter' || e.key === ' ') && open && active >= 0) {
      e.preventDefault(); choose(options[active].value)
    }
  }

  return (
    <div ref={root} className={`relative ${className}`} onKeyDown={onKeyDown}>
      {name && <input type="hidden" name={name} value={value} />}
      <button type="button" onClick={toggle} disabled={disabled} aria-label={ariaLabel} aria-haspopup="listbox" aria-expanded={open} aria-controls={listId}
        className={buttonClassName || 'flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg border border-[#e8ecf2] bg-white px-3 text-left text-sm text-[#0f1d33] outline-none focus:border-[#1e3a5f] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed'}>
        <span className={`truncate ${current ? '' : 'text-[#8a99ad]'}`}>{current?.label ?? placeholder}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-[#5a6a82] transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <ul id={listId} role="listbox" className="absolute left-0 right-0 top-full z-50 mt-1 max-h-60 overflow-y-auto rounded-lg border border-[#e8ecf2] bg-white py-1 shadow-lg">
          {options.map((o, i) => (
            <li key={o.value} role="option" aria-selected={o.value === value}
              onMouseEnter={() => setActive(i)} onClick={() => choose(o.value)}
              className={`flex cursor-pointer items-center gap-2 px-3 py-2 text-sm text-[#0f1d33] ${i === active ? 'bg-[#f3f5f8]' : ''}`}>
              <span className="flex h-4 w-4 shrink-0 items-center justify-center">{o.value === value && <Check className="h-4 w-4 text-[#1e3a5f]" />}</span>
              <span className="truncate">{o.label}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
