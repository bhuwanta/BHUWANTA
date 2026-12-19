'use client'

import { useEffect, useState } from 'react'
import { Check, Loader2, Palette } from 'lucide-react'
import { toast } from 'sonner'
import { COLOR_PALETTES, DEFAULT_THEME, THEME_CACHE_KEY, THEME_EVENT, themeVars, type ThemeSettings } from '@/lib/crm-theme'
import { getMyTheme, saveMyTheme } from './theme-actions'

/** Settings → Theme colours: pick a palette or your own colours. Personal to you; previews live. */
export default function ThemeColorsCard() {
  const [theme, setTheme] = useState<ThemeSettings>(DEFAULT_THEME)
  const [saved, setSaved] = useState<ThemeSettings>(DEFAULT_THEME)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)

  useEffect(() => { getMyTheme().then(t => { setTheme(t); setSaved(t) }).finally(() => setLoading(false)) }, [])

  const preview = (t: ThemeSettings) => { setTheme(t); window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: t })) }
  const dirty = JSON.stringify(theme) !== JSON.stringify(saved)
  const vars = themeVars(theme)

  async function save() {
    setBusy(true)
    const r = await saveMyTheme(theme)
    setBusy(false)
    if (!r.success || !r.theme) { toast.error(r.error || 'Could not save'); return }
    setSaved(r.theme); setTheme(r.theme)
    try { localStorage.setItem(THEME_CACHE_KEY, JSON.stringify(r.theme)) } catch {}
    toast.success('Theme saved')
  }
  function cancel() { preview(saved) }
  async function reset() {
    preview(DEFAULT_THEME)
    setBusy(true); const r = await saveMyTheme(DEFAULT_THEME); setBusy(false)
    if (r.success) { setSaved(DEFAULT_THEME); try { localStorage.setItem(THEME_CACHE_KEY, JSON.stringify(DEFAULT_THEME)) } catch {}; toast.success('Theme reset to default') }
  }

  return (
    <div className="rounded-xl border border-[#e8ecf2] bg-white shadow-sm overflow-hidden">
      <div className="border-b border-[#e8ecf2] px-6 py-5">
        <div className="flex items-center gap-2">
          <Palette className="h-5 w-5 text-[#c4a55a]" />
          <h2 className="text-lg font-medium text-[#0f1d33]">Theme Colours</h2>
        </div>
        <p className="mt-1 text-sm text-[#5a6a82]">Choose the colours of your CRM. This changes only your own view.</p>
      </div>
      <div className="px-6 py-6 space-y-5">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {COLOR_PALETTES.map(p => {
            const active = theme.paletteId === p.id && !theme.customAccent && !theme.customPrimary
            return (
              <button key={p.id} type="button" disabled={loading} onClick={() => preview({ paletteId: p.id })}
                className={`relative rounded-lg border p-2 text-left transition-colors ${active ? 'border-[#1e3a5f] ring-1 ring-[#1e3a5f]' : 'border-[#e8ecf2] hover:border-[#c4a55a]'}`}>
                <span className="block h-8 rounded-md" style={{ background: `linear-gradient(90deg, ${p.primary}, ${p.accent})` }} />
                <span className="mt-1.5 block truncate text-xs font-medium text-[#0f1d33]">{p.name}</span>
                {active && <Check className="absolute right-2 top-2 h-4 w-4 text-white" />}
              </button>
            )
          })}
        </div>

        <div className="grid grid-cols-2 gap-4 max-w-sm">
          {([['customPrimary', 'Dark colour', vars['--crm-primary']], ['customAccent', 'Accent colour', vars['--crm-accent']]] as const).map(([key, label, val]) => (
            <label key={key} className="text-xs font-semibold text-[#5a6a82]">{label}
              <span className="mt-1 flex items-center gap-2 rounded-md border border-[#e8ecf2] px-2 py-1.5">
                <input type="color" value={val} onChange={e => preview({ ...theme, [key]: e.target.value })} className="h-7 w-9 cursor-pointer rounded border-0 bg-transparent p-0" />
                <span className="font-mono text-xs text-[#0f1d33]">{val}</span>
              </span>
            </label>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button type="button" onClick={save} disabled={!dirty || busy}
            className="inline-flex items-center rounded-md bg-[#1e3a5f] px-4 py-2 text-sm font-medium text-white hover:bg-[#0f1d33] disabled:opacity-50">
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save theme
          </button>
          <button type="button" onClick={cancel} disabled={!dirty || busy} className="rounded-md border border-[#e8ecf2] px-4 py-2 text-sm font-medium text-[#5a6a82] hover:bg-[#f3f5f8] disabled:opacity-50">Cancel</button>
          <button type="button" onClick={reset} disabled={busy || loading} className="rounded-md px-4 py-2 text-sm font-medium text-[#5a6a82] hover:underline disabled:opacity-50">Reset to default</button>
        </div>
      </div>
    </div>
  )
}
