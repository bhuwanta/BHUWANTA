'use client'

import { useEffect, useState } from 'react'
import { AtSign, CheckCircle2, ChevronDown, Eye, EyeOff, Edit2, Info, Loader2, Plus, Send, Trash2, X, AlertTriangle } from 'lucide-react'
import { toast } from 'sonner'
import { getSmtpAccounts, saveSmtpAccount, setSmtpActive, deleteSmtpAccount, testSmtpAccount, type SmtpAccount, type SmtpInput } from '../smtp-actions'

/** Same values as SMTP_PRESETS in lib/email/smtp (kept here so the server-only module stays out of the browser bundle). */
const PRESETS = [
  { key: 'google', label: 'Gmail / Google Workspace', host: 'smtp.gmail.com', port: 465, secure: true, limit: 500 },
  { key: 'outlook', label: 'Outlook / Microsoft 365', host: 'smtp.office365.com', port: 587, secure: false, limit: 300 },
  { key: 'zoho', label: 'Zoho Mail (India)', host: 'smtp.zoho.in', port: 465, secure: true, limit: 500 },
  { key: 'custom', label: 'Other', host: '', port: 465, secure: true, limit: 500 },
]

const empty: SmtpInput = { label: '', from_name: 'Bhuwanta Developers', from_email: '', host: 'smtp.gmail.com', port: 465, secure: true, username: '', password: '', daily_limit: 500, is_active: true }

/** Super Admin only: SMTP accounts that anyone with Bulk Sender access can send from. */
export default function SmtpAccounts({ adminEmail }: { adminEmail: string }) {
  const [list, setList] = useState<SmtpAccount[] | null>(null)
  const [keyOk, setKeyOk] = useState(true)
  const [loadErr, setLoadErr] = useState('')
  const [form, setForm] = useState<SmtpInput | null>(null)
  const [testTo, setTestTo] = useState(adminEmail)
  const [saving, setSaving] = useState(false)
  const [formErr, setFormErr] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [confirmDel, setConfirmDel] = useState<SmtpAccount | null>(null)
  const [showHelp, setShowHelp] = useState(false)
  const [provider, setProvider] = useState('google')
  const [showPass, setShowPass] = useState(true)
  const preset = PRESETS.find((p) => p.key === provider) || PRESETS[0]
  const locked = provider !== 'custom'

  const load = async () => {
    const r = await getSmtpAccounts()
    if ('error' in r) { setLoadErr(r.error); setList([]); return }
    setList(r.data); setKeyOk(r.keyConfigured)
  }
  useEffect(() => { load() }, [])

  const set = <K extends keyof SmtpInput>(k: K, v: SmtpInput[K]) => setForm((f) => f && { ...f, [k]: v })
  const openNew = () => { setForm({ ...empty }); setProvider('google'); setFormErr('') }
  const openEdit = (a: SmtpAccount) => {
    setForm({ id: a.id, label: a.label, from_name: a.from_name, from_email: a.from_email, host: a.host, port: a.port, secure: a.secure, username: a.username, password: '', daily_limit: a.daily_limit, is_active: a.is_active })
    const match = PRESETS.find((p) => p.key !== 'custom' && p.host === a.host && p.port === a.port && p.secure === a.secure)
    setProvider(match?.key || 'custom')
    setFormErr('')
  }
  const applyPreset = (key: string) => {
    const p = PRESETS.find((x) => x.key === key); if (!p || !form) return
    setProvider(key)
    if (key === 'custom') { setForm({ ...form, host: '', port: 465, secure: true }); return }
    setForm({ ...form, host: p.host, port: p.port, secure: p.secure, daily_limit: form.id ? form.daily_limit : p.limit })
  }

  const save = async () => {
    if (!form || saving) return
    setSaving(true); setFormErr('')
    try {
      const r = await saveSmtpAccount({ ...form, username: form.username || form.from_email }, testTo)
      if ('error' in r) { setFormErr(r.error); return }
      toast.success('SMTP account saved', { description: `A test email was sent to ${testTo}.` })
      setForm(null); load()
    } catch { setFormErr('Could not save. Please try again.') } finally { setSaving(false) }
  }

  const test = async (a: SmtpAccount) => {
    setBusyId(a.id)
    const r = await testSmtpAccount(a.id, testTo).catch(() => ({ error: 'Test failed.' }))
    setBusyId(null)
    if ('error' in r) toast.error('Test failed', { description: r.error }); else toast.success(`Test email sent to ${testTo}`)
    load()
  }
  const toggle = async (a: SmtpAccount) => {
    setBusyId(a.id)
    const r = await setSmtpActive(a.id, !a.is_active).catch(() => ({ error: 'Could not update.' }))
    setBusyId(null)
    if ('error' in r) toast.error(r.error); else load()
  }
  const remove = async (a: SmtpAccount) => {
    setBusyId(a.id); setConfirmDel(null)
    const r = await deleteSmtpAccount(a.id).catch(() => ({ error: 'Could not delete.' }))
    setBusyId(null)
    if ('error' in r) toast.error(r.error); else { toast.success('SMTP account removed'); load() }
  }

  const input = 'w-full min-h-[40px] rounded-lg border border-[#e8ecf2] bg-[#f8fafc] px-3 text-sm text-[#0f1d33] focus:outline-none focus:ring-1 focus:ring-[#0f1d33]'
  const lbl = 'block text-xs font-semibold text-[#5a6a82]'
  const isGoogle = form?.host === 'smtp.gmail.com'

  return (
    <section className="rounded-xl border border-[#e8ecf2] bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-[#0f1d33]"><AtSign className="h-5 w-5 text-[#c4a55a]" /> Email Sending Accounts (SMTP)</h2>
          <p className="mt-1 text-sm text-[#5a6a82]">Send Bulk Sender emails from your own addresses. Only you can set these up; anyone with Bulk Sender access can pick them under &quot;Send from&quot;.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setShowHelp((v) => !v)} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#e8ecf2] px-3 text-sm font-semibold text-[#1e3a5f] hover:bg-[#f3f5f8]"><Info className="h-4 w-4" /> App Password help</button>
          <button onClick={openNew} disabled={!keyOk} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0f1d33] px-3 text-sm font-semibold text-white hover:bg-[#1e3a5f] disabled:opacity-50"><Plus className="h-4 w-4" /> Add account</button>
        </div>
      </div>

      {!keyOk && <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">The server is missing <code>SMTP_ENCRYPTION_KEY</code>, so passwords can&apos;t be stored safely yet. Add it in Vercel and redeploy.</p>}
      {loadErr && <p className="mt-3 text-xs font-semibold text-red-600">{loadErr}</p>}

      {showHelp && (
        <div className="mt-3 rounded-lg border border-[#e8ecf2] bg-[#f8fafc] p-3 text-xs leading-relaxed text-[#0f1d33]">
          <p className="font-semibold">Gmail and Google Workspace need an App Password (your normal password will not work):</p>
          <ol className="mt-1 list-decimal space-y-0.5 pl-5">
            <li>Sign in to the account and open <b>myaccount.google.com → Security</b>.</li>
            <li>Turn on <b>2-Step Verification</b>.</li>
            <li>Search <b>App passwords</b>, create one named &quot;Bhuwanta CRM&quot; and copy the 16 letters.</li>
            <li>Paste it below as the password. Host <code>smtp.gmail.com</code>, port <code>465</code>, SSL on.</li>
          </ol>
          <p className="mt-1.5 text-[#5a6a82]">Workspace (info@, cmd@ …): if App passwords is missing, the admin must allow 2-Step Verification in admin.google.com → Security → Authentication. Daily limits: Workspace about 2,000, Gmail about 500.</p>
        </div>
      )}

      <div className="mt-4 space-y-2">
        {list === null ? <p className="text-sm text-[#5a6a82]">Loading…</p> : list.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[#e8ecf2] p-4 text-center text-sm text-[#5a6a82]">No SMTP accounts yet. Bulk emails go through Resend.</p>
        ) : list.map((a) => (
          <div key={a.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-[#e8ecf2] p-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-[#0f1d33]">{a.label}{a.label !== a.from_email && <span className="font-normal text-[#5a6a82]"> · {a.from_email}</span>}</p>
              <p className="text-xs text-[#5a6a82]">{a.host}:{a.port} · {a.remaining_today.toLocaleString('en-IN')} of {a.daily_limit.toLocaleString('en-IN')} left today</p>
              {a.last_error
                ? <p className="mt-0.5 flex items-center gap-1 text-xs text-red-600"><AlertTriangle className="h-3 w-3" /> {a.last_error}</p>
                : a.verified_at && <p className="mt-0.5 flex items-center gap-1 text-xs text-emerald-700"><CheckCircle2 className="h-3 w-3" /> Working</p>}
            </div>
            <div className="flex items-center gap-2">
              <span className={`text-xs font-semibold ${a.is_active ? 'text-emerald-700' : 'text-[#8a99ad]'}`}>{a.is_active ? 'Active' : 'Off'}</span>
              <button type="button" role="switch" aria-checked={a.is_active} aria-label={`${a.is_active ? 'Turn off' : 'Turn on'} ${a.from_email}`} disabled={busyId === a.id} onClick={() => toggle(a)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#1e3a5f] disabled:cursor-not-allowed disabled:opacity-50 ${a.is_active ? 'bg-emerald-600' : 'bg-[#d1d5db]'}`}>
                <span aria-hidden="true" className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${a.is_active ? 'translate-x-5' : 'translate-x-0'}`} />
              </button>
            </div>
            <button onClick={() => test(a)} disabled={busyId === a.id} title={`Send a test to ${testTo}`} className="rounded-lg p-2 text-[#1e3a5f] hover:bg-[#f3f5f8] disabled:opacity-50" aria-label="Send test email">
              {busyId === a.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </button>
            <button onClick={() => openEdit(a)} className="rounded-lg p-2 text-[#1e3a5f] hover:bg-[#f3f5f8]" aria-label="Edit"><Edit2 className="h-4 w-4" /></button>
            <button onClick={() => setConfirmDel(a)} disabled={busyId === a.id} className="rounded-lg p-2 text-red-600 hover:bg-red-50 disabled:opacity-50" aria-label={`Delete ${a.from_email}`}>
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>

      {list && list.length > 0 && (
        <label className={`${lbl} mt-3 max-w-sm`}>Send test emails to
          <input value={testTo} onChange={(e) => setTestTo(e.target.value)} className={`${input} mt-1`} />
        </label>
      )}

      {confirmDel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setConfirmDel(null)}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="smtp-del-title" className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start gap-3">
              <span className="rounded-full bg-red-50 p-2"><Trash2 className="h-5 w-5 text-red-600" /></span>
              <div>
                <h3 id="smtp-del-title" className="text-base font-bold text-[#0f1d33]">Delete this SMTP account?</h3>
                <p className="mt-1 text-sm text-[#5a6a82]"><b className="text-[#0f1d33]">{confirmDel.from_email}</b> will be removed from the CRM and no one can send from it in the Bulk Sender. The mailbox itself is not touched. To use it again you will need to add it with its App Password.</p>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button autoFocus onClick={() => setConfirmDel(null)} className="min-h-[40px] rounded-lg border border-[#e8ecf2] px-4 text-sm font-semibold text-[#1e3a5f] hover:bg-[#f3f5f8]">Cancel</button>
              <button onClick={() => remove(confirmDel)} className="min-h-[40px] rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700">Delete</button>
            </div>
          </div>
        </div>
      )}

      {form && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => !saving && setForm(null)}>
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-5 shadow-xl lg:max-w-4xl lg:p-6" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0f1d33]">{form.id ? 'Edit SMTP account' : 'Add SMTP account'}</h3>
              <button onClick={() => !saving && setForm(null)} className="rounded p-1 hover:bg-[#f3f5f8]" aria-label="Close"><X className="h-4 w-4" /></button>
            </div>
            <div className="grid gap-x-6 gap-y-3 lg:grid-cols-2">
              {/* Left: who the email comes from */}
              <div className="space-y-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#8a99ad]">Sender</p>
                <label className={lbl}>Email provider
                  <span className="relative mt-1 block">
                    <select onChange={(e) => applyPreset(e.target.value)} value={provider} className={`${input} cursor-pointer appearance-none bg-white pr-9`}>
                      {PRESETS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
                    </select>
                    <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5a6a82]" />
                  </span>
                </label>
                <label className={lbl}>Sender name<input value={form.from_name} onChange={(e) => set('from_name', e.target.value)} className={`${input} mt-1`} /></label>
                <label className={lbl}>From email<input type="email" value={form.from_email} onChange={(e) => { const v = e.target.value; setForm((f) => f && { ...f, from_email: v, username: !f.username || f.username === f.from_email ? v : f.username }) }} placeholder="info@bhuwanta.com" className={`${input} mt-1`} /></label>
                <label className={lbl}>Name in the CRM (optional)<input value={form.label} onChange={(e) => set('label', e.target.value)} placeholder="e.g. Info desk" className={`${input} mt-1`} /></label>
                <label className={lbl}>Daily limit<input type="number" value={form.daily_limit} onChange={(e) => set('daily_limit', Number(e.target.value))} className={`${input} mt-1`} /></label>
                {isGoogle && <p className="text-[11px] text-[#8a99ad]">About 2,000 a day for Workspace (@bhuwanta.com), about 500 for @gmail.com. Keep it a little below Google&apos;s limit.</p>}
              </div>
              {/* Right: how to log in to the mail server */}
              <div className="space-y-3 lg:border-l lg:border-[#e8ecf2] lg:pl-6">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#8a99ad]">Server login</p>
                {locked ? (
                  <div className="rounded-lg border border-[#e8ecf2] bg-[#f3f5f8] px-3 py-2.5 text-xs text-[#5a6a82]">
                    <span className="font-semibold text-[#0f1d33]">{preset.host}</span> · port {preset.port} · {preset.secure ? 'SSL' : 'STARTTLS'}
                    <span className="mt-0.5 block text-[11px] text-[#8a99ad]">Set automatically for {preset.label}. Choose &quot;Other&quot; to enter a different server.</span>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-3 gap-3">
                      <label className={`${lbl} col-span-2`}>SMTP host<input value={form.host} onChange={(e) => set('host', e.target.value)} placeholder="smtp.yourdomain.com" className={`${input} mt-1`} /></label>
                      <label className={lbl}>Port<input type="number" value={form.port} onChange={(e) => { const port = Number(e.target.value); setForm((f) => f && { ...f, port, secure: port === 465 ? true : port === 587 ? false : f.secure }) }} className={`${input} mt-1`} /></label>
                    </div>
                    <label className="flex min-h-[40px] items-center gap-2 text-xs font-semibold text-[#5a6a82]"><input type="checkbox" checked={form.secure} onChange={(e) => set('secure', e.target.checked)} className="h-4 w-4 accent-[#0f1d33]" /> SSL (port 465). Off = STARTTLS (port 587).</label>
                  </>
                )}
                <label className={lbl}>Login username<input value={form.username} onChange={(e) => set('username', e.target.value)} className={`${input} mt-1`} /></label>
                <label className={lbl}>{isGoogle ? 'App Password (16 letters)' : 'Password'}
                  <span className="relative mt-1 block">
                    <input type={showPass ? 'text' : 'password'} autoComplete="new-password" spellCheck={false} value={form.password || ''} onChange={(e) => set('password', e.target.value)} placeholder={form.id ? 'Leave blank to keep the saved one' : isGoogle ? 'abcd efgh ijkl mnop' : ''} className={`${input} pr-10 font-mono tracking-wide`} />
                    <button type="button" onClick={() => setShowPass((v) => !v)} aria-label={showPass ? 'Hide password' : 'Show password'} className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1.5 text-[#5a6a82] hover:bg-[#e8ecf2]">
                      {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </span>
                </label>
                <label className={lbl}>Send test email to<input value={testTo} onChange={(e) => setTestTo(e.target.value)} className={`${input} mt-1`} /></label>
              </div>
            </div>
            <div className="mt-5 flex flex-col gap-2 border-t border-[#e8ecf2] pt-4 lg:flex-row lg:items-center lg:justify-between">
              <p className="text-[11px] text-[#8a99ad] lg:max-w-md">We log in and send a test email first. The account is saved only if that works. The password is stored encrypted.</p>
              <div className="flex flex-col gap-2 lg:items-end">
                {formErr && <p className="text-xs font-semibold text-red-600" role="alert">{formErr}</p>}
                <div className="flex gap-2">
                  <button onClick={() => !saving && setForm(null)} className="hidden min-h-[44px] rounded-lg border border-[#e8ecf2] px-4 text-sm font-semibold text-[#1e3a5f] hover:bg-[#f3f5f8] lg:inline-flex lg:items-center">Cancel</button>
                  <button onClick={save} disabled={saving} className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#0f1d33] px-5 text-sm font-semibold text-white hover:bg-[#1e3a5f] disabled:opacity-60 lg:w-auto">
                    {saving ? <><Loader2 className="h-4 w-4 animate-spin" /> Testing login…</> : 'Test & save'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
