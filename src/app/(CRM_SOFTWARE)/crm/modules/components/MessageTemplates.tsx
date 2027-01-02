'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, FileText, Lock, Loader2, Mail, MessageSquareText, Pencil, Plus, RefreshCw, Trash2, Upload, X } from 'lucide-react'
import { toast } from 'sonner'
import {
  MEDIA_MAX_BYTES, MEDIA_RULES, STATUS_META, SYSTEM_TEMPLATES, applyVariableMapping, numberedVariables, TEMPLATE_LANGUAGES, TEMPLATE_VARIABLES, extractTokens, formatElapsed, slugifyTemplateName,
  type TemplateButton,
} from '@/lib/template-format'
import { deleteMessageTemplate, refreshTemplateStatuses, saveMessageTemplate, type MessageTemplate, type TemplateInput } from '../templates-actions'
import BackCloses from '@/components/BackCloses'

const inputCls = 'w-full rounded-md border border-[#e8ecf2] px-3 py-2 text-sm focus:border-[#c4a55a] focus:outline-none focus:ring-1 focus:ring-[#c4a55a]'
const selectCls = `${inputCls} appearance-none bg-white pr-9 cursor-pointer disabled:cursor-not-allowed disabled:bg-[#f8fafc] disabled:text-[#8a99ad]`

/** Native select with the CRM's own chevron (the browser arrow is hidden so it sits correctly on every OS). */
function Select({ className = '', children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className={`relative ${className}`}>
      <select {...props} className={selectCls}>{children}</select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5a6a82]" />
    </div>
  )
}

const SAMPLE: Record<string, string> = Object.fromEntries(TEMPLATE_VARIABLES.map((v) => [v.token, v.sample]))
const previewText = (t: string) => t.replace(/\{(name|full_name|project)\}/gi, (_, k: string) => SAMPLE[k.toLowerCase()] || '')

const emptyForm = (): TemplateInput => ({
  display_name: '', category: 'MARKETING', language: 'en', body: '', header_type: 'NONE', header_text: '', header_media_url: null,
  footer: '', buttons: [], channels: ['whatsapp'], email_subject: '',
})

function StatusBadge({ t, now }: { t: MessageTemplate; now: number }) {
  const emailOnly = !t.channels.includes('whatsapp')
  if (emailOnly) return <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">Email only</span>
  const m = STATUS_META[t.status] || { label: t.status, cls: 'bg-slate-100 text-slate-700', hint: '' }
  return (
    <span title={m.hint} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${m.cls}`}>
      {t.status === 'PENDING' && <Loader2 className="h-3 w-3 animate-spin" />}
      {m.label}
      {t.status === 'PENDING' && t.submitted_at && <span className="font-medium opacity-80">· {formatElapsed(now - new Date(t.submitted_at).getTime())}</span>}
    </span>
  )
}

export default function MessageTemplates({ initialTemplates, configured }: { initialTemplates: MessageTemplate[]; configured: boolean }) {
  const [templates, setTemplates] = useState(initialTemplates)
  const [refreshing, setRefreshing] = useState(false)
  const [editing, setEditing] = useState<TemplateInput | null>(null)
  const [editingMeta, setEditingMeta] = useState<MessageTemplate | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const busyRef = useRef(false)

  const hasPending = templates.some((t) => t.status === 'PENDING' && t.channels.includes('whatsapp'))

  const refresh = useCallback(async (quiet = false) => {
    if (busyRef.current) return
    busyRef.current = true
    if (!quiet) setRefreshing(true)
    const r = await refreshTemplateStatuses()
    if (r.success) {
      setTemplates(r.data)
      if (!quiet) toast.success(r.changed ? `Updated ${r.changed} template(s) from WhatsApp` : 'Already up to date')
    } else if (!quiet) toast.error('Could not refresh', { description: r.error })
    busyRef.current = false
    setRefreshing(false)
  }, [])

  // Pull the latest list from WhatsApp when the page opens, so templates already on the account show up.
  useEffect(() => { if (configured) refresh(true) }, [configured, refresh])

  // Pending timers tick every 30s; while anything is pending, ask WhatsApp for fresh statuses every minute.
  useEffect(() => {
    if (!hasPending) return
    const tick = setInterval(() => setNow(Date.now()), 30_000)
    const poll = setInterval(() => refresh(true), 60_000)
    return () => { clearInterval(tick); clearInterval(poll) }
  }, [hasPending, refresh])

  const openNew = () => { setEditingMeta(null); setEditing(emptyForm()) }
  const openEdit = (t: MessageTemplate) => {
    setEditingMeta(t)
    setEditing({
      id: t.id, display_name: t.display_name || t.name, category: t.category, language: t.language, body: t.body, header_type: t.header_type,
      header_text: t.header_text || '', header_media_url: t.header_media_url, footer: t.footer || '', buttons: t.buttons || [],
      channels: t.channels, email_subject: t.email_subject || '',
    })
  }

  async function remove(t: MessageTemplate) {
    const waNote = t.meta_template_id ? ' It will also be deleted from WhatsApp.' : ''
    if (!window.confirm(`Delete "${t.display_name || t.name}"?${waNote}`)) return
    const r = await deleteMessageTemplate(t.id)
    if (r.success) { setTemplates((p) => p.filter((x) => x.id !== t.id)); toast.success('Template deleted') } else toast.error('Could not delete', { description: r.error })
  }

  return (
    <div className="rounded-xl border border-[#e8ecf2] bg-white shadow-sm overflow-hidden">
      <div className="border-b border-[#e8ecf2] px-6 py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <MessageSquareText className="h-5 w-5 text-[#c4a55a]" />
            <h2 className="text-lg font-medium text-[#0f1d33]">Message Templates</h2>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => refresh()} disabled={refreshing} className="inline-flex items-center rounded-md border border-[#e8ecf2] px-3 py-2 text-sm font-medium text-[#1e3a5f] hover:bg-[#f3f5f8] disabled:opacity-50">
              <RefreshCw className={`mr-1.5 h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} /> Refresh status
            </button>
            <button type="button" onClick={openNew} className="inline-flex items-center rounded-md bg-[#1e3a5f] px-4 py-2 text-sm font-medium text-white hover:bg-[#0f1d33]">
              <Plus className="mr-1 h-4 w-4" /> New template
            </button>
          </div>
        </div>
        <p className="mt-1 text-sm text-[#5a6a82]">
          Create a template once. WhatsApp reviews it (usually minutes, up to 24 hours) and the status updates here by itself. Approved templates can be picked in the Bulk Sender, and the same text can be used for email.
        </p>
      </div>

      <div className="px-6 py-5 space-y-3">
        {!configured && <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">WhatsApp is not connected. Add WHATSAPP_ACCESS_TOKEN and WHATSAPP_BUSINESS_ACCOUNT_ID to the server settings.</p>}
        {templates.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[#d0d7e2] bg-[#f8fafc] p-6 text-center text-sm text-[#5a6a82]">{refreshing || configured ? 'Loading templates from WhatsApp…' : 'No templates yet. Create a new one.'}</p>
        ) : (
          <ul className="max-h-[480px] divide-y divide-[#e8ecf2] overflow-y-auto overscroll-contain rounded-lg border border-[#e8ecf2]">
            {templates.map((t) => (
              <li key={t.id} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <div className="min-w-0 max-sm:basis-full sm:flex-1">
                    <p className="break-words text-sm font-semibold text-[#0f1d33] sm:truncate">{t.display_name || t.name}</p>
                    <p className="break-words text-xs text-[#8a99ad] sm:truncate">{t.name} · {t.category === 'UTILITY' ? 'Utility' : 'Marketing'} · {t.language}{t.is_imported ? ' · made outside the CRM' : ''}</p>
                  </div>
                  <span className="flex items-center gap-1 text-[#8a99ad]" aria-label="Channels">
                    {t.channels.includes('whatsapp') && <MessageSquareText className="h-4 w-4" />}
                    {t.channels.includes('email') && <Mail className="h-4 w-4" />}
                  </span>
                  <StatusBadge t={t} now={now} />
                  <div className="flex max-sm:ml-auto">
                    {SYSTEM_TEMPLATES[t.name]
                      ? <span title={`Used by: ${SYSTEM_TEMPLATES[t.name]}`} className="inline-flex items-center gap-1 px-1.5 text-[11px] text-[#5a6a82]"><Lock className="h-3 w-3" /> Used by CRM</span>
                      : <button type="button" onClick={() => openEdit(t)} aria-label={`Edit ${t.name}`} className="crm-tap rounded p-1.5 text-[#1e3a5f] hover:bg-[#f3f5f8]"><Pencil className="h-4 w-4" /></button>}
                    <button type="button" onClick={() => remove(t)} aria-label={`Delete ${t.name}`} className="crm-tap rounded p-1.5 text-red-600 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button>
                  </div>
                </div>
                <p className="mt-1.5 line-clamp-2 whitespace-pre-line text-xs text-[#5a6a82]">{t.body}</p>
                {t.status === 'REJECTED' && t.channels.includes('whatsapp') && <p className="mt-1.5 rounded bg-red-50 px-2 py-1 text-xs text-red-700">Rejected: {t.rejected_reason || 'No reason given.'} Edit it and save to submit again.</p>}
                {t.status === 'PAUSED' && <p className="mt-1.5 rounded bg-orange-50 px-2 py-1 text-xs text-orange-800">WhatsApp paused this template because people reported or ignored it. It cannot be sent right now.</p>}
                {t.status === 'APPROVED' && t.reviewed_at && t.submitted_at && <p className="mt-1.5 text-[11px] text-[#8a99ad]">Approved in {formatElapsed(new Date(t.reviewed_at).getTime() - new Date(t.submitted_at).getTime())}</p>}
                {t.status === 'PENDING' && <p className="mt-1.5 text-[11px] text-[#8a99ad]">Usually approved in minutes, up to 24 hours. This page checks WhatsApp every minute.</p>}
                {SYSTEM_TEMPLATES[t.name] && <p className="mt-1.5 text-[11px] text-[#8a99ad]">Used by {SYSTEM_TEMPLATES[t.name]}, so it can't be edited or picked here.</p>}
                {!SYSTEM_TEMPLATES[t.name] && t.is_imported && t.has_numbered_variables && <p className="mt-1.5 text-[11px] text-[#8a99ad]">Made outside the CRM. Edit it and choose what each {'{{number}}'} means to use it in the Bulk Sender.</p>}
              </li>
            ))}
          </ul>
        )}
      </div>

      {editing && (
        <TemplateForm
          initial={editing}
          existing={editingMeta}
          onClose={() => setEditing(null)}
          onSaved={(t) => {
            setTemplates((p) => (p.some((x) => x.id === t.id) ? p.map((x) => (x.id === t.id ? t : x)) : [t, ...p]))
            setEditing(null)
            toast.success(t.channels.includes('whatsapp') ? 'Submitted to WhatsApp for review' : 'Template saved')
          }}
        />
      )}
    </div>
  )
}

function TemplateForm({ initial, existing, onClose, onSaved }: { initial: TemplateInput; existing: MessageTemplate | null; onClose: () => void; onSaved: (t: MessageTemplate) => void }) {
  const [f, setF] = useState<TemplateInput>(initial)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const bodyRef = useRef<HTMLTextAreaElement>(null)
  const isEdit = !!existing
  const set = <K extends keyof TemplateInput>(k: K, v: TemplateInput[K]) => setF((p) => ({ ...p, [k]: v }))
  const slug = isEdit ? existing!.name : slugifyTemplateName(f.display_name)
  const wa = f.channels.includes('whatsapp')
  const varCount = useMemo(() => extractTokens(f.body).length, [f.body])
  // Templates made outside the CRM use {{1}}, {{2}}: staff choose what each one means.
  const numbered = useMemo(() => numberedVariables(f.body), [f.body])
  const [varMap, setVarMap] = useState<Record<number, string>>({})
  const unmapped = numbered.filter((n) => !varMap[n])
  const bodyForSave = applyVariableMapping(f.body, varMap)

  useEffect(() => {
    const orig = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = orig }
  }, [])

  const toggleChannel = (c: string) => set('channels', f.channels.includes(c) ? f.channels.filter((x) => x !== c) : [...f.channels, c])
  const insertVar = (token: string) => {
    const el = bodyRef.current
    const at = el ? el.selectionStart : f.body.length
    const end = el ? el.selectionEnd : f.body.length
    const text = `{${token}}`
    set('body', f.body.slice(0, at) + text + f.body.slice(end))
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at + text.length, at + text.length) })
  }
  const setButton = (i: number, patch: Partial<TemplateButton>) => set('buttons', f.buttons.map((b, j) => (j === i ? { ...b, ...patch } : b)))

  async function upload(file: File | undefined) {
    const type = f.header_type as 'IMAGE' | 'VIDEO' | 'DOCUMENT'
    if (!file || !MEDIA_RULES[type]) return
    if (!MEDIA_RULES[type].mimes.includes(file.type)) { setError(`Use a ${MEDIA_RULES[type].label}.`); return }
    if (file.size > MEDIA_MAX_BYTES) { setError(`The file must be under ${MEDIA_MAX_BYTES / 1024 / 1024} MB.`); return }
    setUploading(true); setError('')
    try {
      const fd = new FormData(); fd.append('file', file); fd.append('type', type)
      const res = await fetch('/api/crm/template-media', { method: 'POST', body: fd })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.url) setError(data.error || 'Upload failed.')
      else set('header_media_url', data.url)
    } catch { setError('Upload failed.') } finally { setUploading(false) }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (saving || uploading) return
    setSaving(true); setError('')
    if (unmapped.length) { setSaving(false); setError(`Choose what ${unmapped.map((n) => `{{${n}}}`).join(', ')} means before saving.`); return }
    const r = await saveMessageTemplate({ ...f, body: bodyForSave, id: existing?.id })
    setSaving(false)
    if (r.success && r.template) onSaved(r.template)
    else setError(r.error || 'Could not save.')
  }

  const headerNode = f.header_type === 'TEXT' && f.header_text ? <p className="mb-1 text-sm font-bold text-[#0f1d33]">{f.header_text}</p>
    : ['IMAGE', 'VIDEO', 'DOCUMENT'].includes(f.header_type) ? (
      <div className="mb-1.5 flex h-24 items-center justify-center overflow-hidden rounded bg-[#e3e8ef] text-xs text-[#5a6a82]">
        {f.header_type === 'IMAGE' && f.header_media_url ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={f.header_media_url} alt="Header" className="h-full w-full object-cover" /> : <span className="flex items-center gap-1"><FileText className="h-4 w-4" /> {f.header_type.toLowerCase()} header</span>}
      </div>
    ) : null

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={isEdit ? 'Edit template' : 'New template'}>
      <BackCloses onBack={() => { if (!saving) onClose() }} />
      <form onSubmit={submit} className="flex max-h-[94vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl sm:max-w-4xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-[#e8ecf2] px-5 py-3">
          <h3 className="text-base font-bold text-[#0f1d33]">{isEdit ? 'Edit template' : 'New template'}</h3>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Close" className="rounded-lg p-2 hover:bg-[#f3f5f8]"><X className="h-5 w-5 text-[#5a6a82]" /></button>
        </div>

        <div className="grid flex-1 gap-5 overflow-y-auto p-5 md:grid-cols-[1fr_300px]">
          <div className="space-y-4">
            <label className="block text-xs font-semibold text-[#5a6a82]">Template name
              <input value={f.display_name} onChange={(e) => set('display_name', e.target.value)} maxLength={80} placeholder="e.g. Site visit reminder" className={`${inputCls} mt-1`} required />
              <span className="mt-1 block font-normal text-[#8a99ad]">{slug ? <>WhatsApp name: <code>{slug}</code>{isEdit ? ' (cannot be changed)' : ' — can never be changed after you submit.'}</> : 'The WhatsApp name is made from this.'}</span>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-semibold text-[#5a6a82]">Category
                <Select value={f.category} onChange={(e) => set('category', e.target.value as any)} disabled={isEdit} className="mt-1">
                  <option value="MARKETING">Marketing</option>
                  <option value="UTILITY">Utility</option>
                </Select>
              </label>
              <label className="block text-xs font-semibold text-[#5a6a82]">Language
                <Select value={f.language} onChange={(e) => set('language', e.target.value)} disabled={isEdit} className="mt-1">
                  {TEMPLATE_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
                </Select>
              </label>
            </div>
            <p className="-mt-2 text-[11px] text-[#8a99ad]">Marketing = offers and new launches. Utility = reminders and confirmations. Marketing messages cost more and reach fewer people who never replied. Choosing the wrong category can get the template rejected. WhatsApp may also change it.</p>

            <fieldset className="text-xs font-semibold text-[#5a6a82]">
              <legend className="mb-1">Use this template for</legend>
              <div className="flex gap-4 font-medium text-[#0f1d33]">
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={wa} onChange={() => toggleChannel('whatsapp')} /> WhatsApp (needs approval)</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={f.channels.includes('email')} onChange={() => toggleChannel('email')} /> Email</label>
              </div>
            </fieldset>

            {wa && (
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-[#5a6a82]">Header (optional)
                  <Select value={f.header_type} onChange={(e) => { set('header_type', e.target.value as any); set('header_media_url', null) }} className="mt-1">
                    <option value="NONE">No header</option><option value="TEXT">Text</option><option value="IMAGE">Image</option><option value="VIDEO">Video</option><option value="DOCUMENT">PDF document</option>
                  </Select>
                </label>
                {f.header_type === 'TEXT' && <input value={f.header_text || ''} onChange={(e) => set('header_text', e.target.value)} maxLength={60} placeholder="Header text (max 60 characters, no variables)" className={inputCls} />}
                {['IMAGE', 'VIDEO', 'DOCUMENT'].includes(f.header_type) && (
                  <label className="flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-[#d0d7e2] bg-[#f8fafc] px-3 py-2.5 text-xs text-[#5a6a82]">
                    {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                    <span className="flex-1 truncate">{f.header_media_url ? 'File uploaded. Choose another to replace it.' : `Upload a ${MEDIA_RULES[f.header_type as 'IMAGE'].label} (under ${MEDIA_MAX_BYTES / 1024 / 1024} MB)`}</span>
                    <input type="file" className="sr-only" accept={MEDIA_RULES[f.header_type as 'IMAGE'].accept} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = '' }} />
                  </label>
                )}
              </div>
            )}

            {numbered.length > 0 && (
              <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
                <p className="text-xs font-semibold text-amber-900">This template was made outside the CRM. Choose what each numbered detail means:</p>
                {numbered.map((n) => (
                  <div key={n} className="grid grid-cols-[70px_1fr] items-center gap-2">
                    <code className="text-sm text-[#0f1d33]">{`{{${n}}}`}</code>
                    <Select value={varMap[n] || ''} onChange={(e) => setVarMap((p) => ({ ...p, [n]: e.target.value }))} aria-label={`Meaning of {{${n}}}`}>
                      <option value="">Choose...</option>
                      {TEMPLATE_VARIABLES.map((v) => <option key={v.token} value={v.token}>{v.label}</option>)}
                    </Select>
                  </div>
                ))}
                <p className="text-[11px] text-amber-900">After saving, they become {'{name}'} / {'{project}'} and are filled per lead.</p>
              </div>
            )}

            <div>
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#5a6a82]">Message</span>
                <span className="flex flex-wrap gap-1">
                  {TEMPLATE_VARIABLES.map((v) => <button key={v.token} type="button" onClick={() => insertVar(v.token)} className="rounded-full border border-[#e8ecf2] px-2 py-0.5 text-[11px] font-medium text-[#1e3a5f] hover:bg-[#f3f5f8]">+ {v.label}</button>)}
                </span>
              </div>
              <textarea ref={bodyRef} value={f.body} onChange={(e) => set('body', e.target.value)} rows={6} maxLength={1024} required placeholder={'Hi {name}, thank you for your interest in {project}. Would you like to visit the site this Sunday?'} className={inputCls} />
              <p className="mt-1 text-[11px] text-[#8a99ad]">{f.body.length}/1024 · {varCount ? `${varCount} personal detail${varCount === 1 ? '' : 's'} filled per lead. ` : ''}{wa && 'It cannot start or end with a {variable}.'}</p>
            </div>

            {wa && (
              <>
                <label className="block text-xs font-semibold text-[#5a6a82]">Footer (optional)
                  <input value={f.footer || ''} onChange={(e) => set('footer', e.target.value)} maxLength={60} placeholder="e.g. Bhuwanta Developers" className={`${inputCls} mt-1`} />
                </label>
                <div className="space-y-2">
                  <div className="flex items-center justify-between"><span className="text-xs font-semibold text-[#5a6a82]">Buttons (optional, up to 3)</span>
                    {f.buttons.length < 3 && <button type="button" onClick={() => set('buttons', [...f.buttons, { type: 'QUICK_REPLY', text: '' }])} className="text-xs font-semibold text-[#1e3a5f] hover:underline">+ Add button</button>}
                  </div>
                  {f.buttons.map((b, i) => (
                    <div key={i} className="grid grid-cols-[130px_1fr_auto] items-start gap-2">
                      <Select value={b.type} onChange={(e) => setButton(i, { type: e.target.value as any })}>
                        <option value="QUICK_REPLY">Quick reply</option><option value="URL">Open link</option><option value="PHONE_NUMBER">Call</option>
                      </Select>
                      <div className="space-y-1.5">
                        <input value={b.text} onChange={(e) => setButton(i, { text: e.target.value })} maxLength={25} placeholder="Button label" className={inputCls} />
                        {b.type === 'URL' && <input value={b.url || ''} onChange={(e) => setButton(i, { url: e.target.value })} placeholder="https://bhuwanta.com/..." className={inputCls} />}
                        {b.type === 'PHONE_NUMBER' && <input value={b.phone_number || ''} onChange={(e) => setButton(i, { phone_number: e.target.value })} placeholder="+919876543210" className={inputCls} />}
                      </div>
                      <button type="button" onClick={() => set('buttons', f.buttons.filter((_, j) => j !== i))} aria-label="Remove button" className="rounded p-2 text-red-600 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  ))}
                </div>
              </>
            )}

            {f.channels.includes('email') && (
              <label className="block text-xs font-semibold text-[#5a6a82]">Email subject
                <input value={f.email_subject || ''} onChange={(e) => set('email_subject', e.target.value)} maxLength={200} placeholder="e.g. Site visit this Sunday, {name}?" className={`${inputCls} mt-1`} />
              </label>
            )}
          </div>

          <aside className="md:sticky md:top-0 md:self-start">
            <p className="mb-2 text-xs font-semibold text-[#5a6a82]">Preview (sample details)</p>
            <div className="rounded-xl bg-[#e5ddd5] p-3">
              <div className="rounded-lg rounded-tl-none bg-white p-2.5 shadow-sm">
                {headerNode}
                <p className="whitespace-pre-line break-words text-[13px] text-[#111b21]">{previewText(bodyForSave) || 'Your message appears here.'}</p>
                {f.footer && <p className="mt-1.5 text-[11px] text-[#8696a0]">{f.footer}</p>}
              </div>
              {f.buttons.filter((b) => b.text).map((b, i) => <div key={i} className="mt-1 rounded-lg bg-white py-1.5 text-center text-[13px] font-medium text-[#027eb5] shadow-sm">{b.text}</div>)}
            </div>
            {isEdit && wa && <p className="mt-3 rounded bg-amber-50 p-2 text-[11px] text-amber-900">Changing the content sends it to WhatsApp for review again. WhatsApp allows about 10 edits in 30 days, and an approved template can be edited once every 24 hours.</p>}
          </aside>
        </div>

        <div className="border-t border-[#e8ecf2] px-5 py-3">
          {error && <p className="mb-2 text-xs font-semibold text-red-600" role="alert">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} disabled={saving} className="min-h-[40px] rounded-md border border-[#e8ecf2] px-4 text-sm font-medium text-[#1e3a5f] hover:bg-[#f3f5f8]">Cancel</button>
            <button type="submit" disabled={saving || uploading} className="inline-flex min-h-[40px] items-center rounded-md bg-[#1e3a5f] px-4 text-sm font-medium text-white hover:bg-[#0f1d33] disabled:opacity-50">
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{wa ? (isEdit ? 'Save & resubmit to WhatsApp' : 'Submit to WhatsApp') : 'Save template'}
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}
