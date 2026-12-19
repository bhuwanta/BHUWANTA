'use client'

import { useEffect, useRef, useState } from 'react'
import { Building2, ImageIcon, Loader2, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { BRANDING_EVENT, COMPANY_NAME_MAX } from '@/lib/company-name'
import { getBranding, removeCompanyLogo, saveCompanyName, uploadCompanyLogo } from './branding-actions'

/** Settings → Company branding (Super Admin only): sidebar company name + logo. */
export default function CompanyBrandingCard() {
  const [name, setName] = useState('')
  const [saved, setSaved] = useState('')
  const [logo, setLogo] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<'name' | 'logo' | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    getBranding().then(b => { setName(b.name); setSaved(b.name); setLogo(b.logoUrl) }).finally(() => setLoading(false))
  }, [])

  const announce = () => window.dispatchEvent(new Event(BRANDING_EVENT))

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy('name')
    const r = await saveCompanyName(name)
    setBusy(null)
    if (!r.success) { toast.error(r.error || 'Could not save'); return }
    setSaved(r.name || ''); setName(r.name || ''); announce()
    toast.success(r.name ? 'Company name saved' : 'Company name removed')
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy('logo')
    const fd = new FormData(); fd.append('file', file)
    const r = await uploadCompanyLogo(fd)
    setBusy(null)
    if (!r.success) { toast.error(r.error || 'Upload failed'); return }
    setLogo(r.url || ''); announce(); toast.success('Logo uploaded')
  }

  async function remove() {
    if (!window.confirm('Remove the company logo?')) return
    setBusy('logo')
    const r = await removeCompanyLogo()
    setBusy(null)
    if (!r.success) { toast.error(r.error || 'Could not remove'); return }
    setLogo(''); announce(); toast.success('Logo removed')
  }

  return (
    <div className="rounded-xl border border-[#e8ecf2] bg-white shadow-sm overflow-hidden">
      <div className="border-b border-[#e8ecf2] px-6 py-5">
        <div className="flex items-center gap-2">
          <Building2 className="h-5 w-5 text-[#c4a55a]" />
          <h2 className="text-lg font-medium text-[#0f1d33]">Company Branding</h2>
        </div>
        <p className="mt-1 text-sm text-[#5a6a82]">Your logo and company name appear in the sidebar for everyone.</p>
      </div>
      <div className="px-6 py-6 space-y-6">
        <form onSubmit={save} className="space-y-2">
          <label className="block text-sm font-medium text-[#0f1d33]">Company name</label>
          <div className="flex gap-2">
            <span className="relative flex-1">
              <input value={name} onChange={e => setName(e.target.value.slice(0, COMPANY_NAME_MAX))} maxLength={COMPANY_NAME_MAX} disabled={loading}
                placeholder="e.g. Bhuwanta Group"
                className="w-full rounded-md border border-[#e8ecf2] px-3 py-2 pr-14 text-sm focus:border-[#c4a55a] focus:outline-none focus:ring-1 focus:ring-[#c4a55a]" />
              <span className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs tabular-nums ${name.length >= COMPANY_NAME_MAX ? 'font-bold text-amber-700' : 'text-[#8a99ad]'}`}>{name.length}/{COMPANY_NAME_MAX}</span>
            </span>
            <button type="submit" disabled={busy !== null || loading || name.trim() === saved}
              className="inline-flex items-center rounded-md bg-[#1e3a5f] px-4 py-2 text-sm font-medium text-white hover:bg-[#0f1d33] disabled:opacity-50">
              {busy === 'name' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save
            </button>
          </div>
          <p className="text-xs text-[#8a99ad]">Up to {COMPANY_NAME_MAX} characters, including spaces.</p>
        </form>

        <div className="space-y-2">
          <label className="block text-sm font-medium text-[#0f1d33]">Company logo</label>
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#e8ecf2] bg-[#f8fafc]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {logo ? <img src={logo} alt="Company logo" className="h-full w-full object-contain" /> : <ImageIcon className="h-6 w-6 text-[#9aa7ba]" />}
            </div>
            <div className="flex flex-wrap gap-2">
              <input ref={fileRef} type="file" accept="image/png,image/jpeg" onChange={onFile} className="hidden" />
              {logo ? (
                <button type="button" onClick={remove} disabled={busy !== null}
                  className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-100 disabled:opacity-50">
                  {busy === 'logo' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}Remove
                </button>
              ) : (
                <button type="button" onClick={() => fileRef.current?.click()} disabled={busy !== null || loading}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#e8ecf2] px-3 py-2 text-sm font-medium text-[#1e3a5f] hover:bg-[#f3f5f8] disabled:opacity-50">
                  {busy === 'logo' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}Upload logo
                </button>
              )}
            </div>
          </div>
          <p className="text-xs text-[#8a99ad]">PNG or JPEG, up to 5 MB. Remove the current logo to upload a new one.</p>
        </div>
      </div>
    </div>
  )
}
