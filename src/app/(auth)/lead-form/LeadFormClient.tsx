'use client'

import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, ChevronDown, Loader2 } from 'lucide-react'
import { BrandLogo } from '@/components/branding/BrandLogo'
import { AGENT_LEAD_LIMITS, checkAgentLead, type AgentLeadField } from '@/lib/agent-lead'

const AGENT_KEY = 'bhuwanta-agent-name'
const EMPTY = { name: '', phone: '', email: '', agent: '', project: '', notes: '' }
const ORDER: AgentLeadField[] = ['name', 'phone', 'email', 'agent', 'project', 'notes']

const inputClass = (bad: boolean) =>
  `w-full rounded-lg border bg-white px-3.5 py-3 text-base text-[#12392c] outline-none transition-colors placeholder:text-[#8b978f] focus:border-[#174d39] focus:ring-2 focus:ring-[#174d39]/20 ${bad ? 'border-red-500' : 'border-[#cfd6cf]'}`

export default function LeadFormClient({ agents, projects }: { agents: string[] | null; projects: { value: string; label: string }[] }) {
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState<Partial<Record<AgentLeadField, string>>>({})
  const [failure, setFailure] = useState('')
  const [saving, setSaving] = useState(false)
  const [savedName, setSavedName] = useState('')
  const trap = useRef<HTMLInputElement>(null)
  const savedHeading = useRef<HTMLHeadingElement>(null)

  // The agent chooses their own name once; this phone remembers it for the next lead.
  useEffect(() => {
    try {
      const agent = localStorage.getItem(AGENT_KEY)
      // Must wait for the browser: the server cannot read this phone's storage.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (agent && agents?.includes(agent)) setForm((f) => (f.agent ? f : { ...f, agent }))
    } catch { /* private browsing: they choose it again */ }
  }, [agents])

  useEffect(() => { if (savedName) savedHeading.current?.focus() }, [savedName])

  const set = (field: AgentLeadField, value: string) => {
    setForm((f) => ({ ...f, [field]: value }))
    setErrors((e) => ({ ...e, [field]: undefined }))
  }

  const showErrors = (found: Partial<Record<AgentLeadField, string>>) => {
    setErrors(found)
    const first = ORDER.find((f) => found[f])
    if (first) document.getElementById(`lead-${first}`)?.focus()
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (saving) return
    setFailure('')
    const checked = checkAgentLead(form)
    if (!checked.lead) return showErrors(checked.errors)

    setSaving(true)
    try {
      const response = await fetch('/api/lead-form', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, leaveEmpty: trap.current?.value || '' }),
      })
      const data = await response.json().catch(() => null)
      if (!response.ok || data?.success !== true) {
        if (data?.errors) showErrors(data.errors)
        setFailure(data?.error || 'The lead was not saved. Please try again.')
        return
      }
      const { agent, name } = checked.lead
      try { localStorage.setItem(AGENT_KEY, agent) } catch { /* private browsing */ }
      setForm({ ...EMPTY, agent })
      setErrors({})
      setSavedName(name)
    } catch {
      setFailure('The lead was not saved. Check your internet and try again.')
    } finally {
      setSaving(false)
    }
  }

  const field = (id: AgentLeadField, label: string, props: React.InputHTMLAttributes<HTMLInputElement>, optional = false) => (
    <div>
      <label htmlFor={`lead-${id}`} className="mb-1.5 block text-sm font-semibold text-[#12392c]">
        {label}{optional && <span className="font-normal text-[#5c695f]"> (optional)</span>}
      </label>
      <input
        id={`lead-${id}`}
        value={form[id]}
        onChange={(e) => set(id, e.target.value)}
        maxLength={AGENT_LEAD_LIMITS[id]}
        required={!optional}
        aria-invalid={Boolean(errors[id])}
        aria-describedby={errors[id] ? `lead-${id}-error` : undefined}
        className={inputClass(Boolean(errors[id]))}
        {...props}
      />
      {errors[id] && <p id={`lead-${id}-error`} className="mt-1.5 text-sm text-red-700">{errors[id]}</p>}
    </div>
  )

  const agentHelp = agents === null ? 'The agent names could not be loaded. Refresh the page.'
    : agents.length === 0 ? 'No agent names have been added yet. Ask the Bhuwanta office to add yours.'
    : errors.agent

  return (
    <main className="flex min-h-dvh flex-col items-center bg-[#f7f4eb] px-4 py-8 sm:justify-center sm:py-12">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <BrandLogo size={88} priority />
          <p className="mt-3 text-sm font-semibold text-[#8a5a12]">Bhuwanta Developers</p>
          <h1 className="mt-1 text-2xl font-bold text-[#00291e]">Lead Form</h1>
        </div>

        <div className="rounded-2xl border border-[#dedbcd] bg-[#fcfaf5] p-5 shadow-sm sm:p-7">
          {savedName ? (
            <div className="py-4 text-center">
              <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-600" aria-hidden />
              <h2 ref={savedHeading} tabIndex={-1} className="mt-4 text-xl font-bold text-[#00291e] outline-none">Lead saved</h2>
              <p className="mt-2 break-words text-[#5c695f]">{savedName} has been sent to the Bhuwanta team.</p>
              <button type="button" onClick={() => setSavedName('')} className="mt-6 min-h-12 w-full rounded-lg bg-[#00291e] px-4 py-3 text-base font-semibold text-white transition-colors hover:bg-[#174d39]">
                Add another lead
              </button>
            </div>
          ) : (
            <form onSubmit={submit} noValidate className="space-y-4">
              {field('name', 'Customer name', { type: 'text', autoComplete: 'off', autoCapitalize: 'words' })}
              {field('phone', 'Mobile number', { type: 'tel', inputMode: 'tel', autoComplete: 'off', placeholder: '98765 43210' })}
              {field('email', 'Email', { type: 'email', inputMode: 'email', autoComplete: 'off' }, true)}
              <div>
                <label htmlFor="lead-agent" className="mb-1.5 block text-sm font-semibold text-[#12392c]">Agent name</label>
                <div className="relative">
                  <select
                    id="lead-agent"
                    value={form.agent}
                    onChange={(e) => set('agent', e.target.value)}
                    disabled={!agents?.length}
                    required
                    aria-invalid={Boolean(errors.agent)}
                    aria-describedby={agentHelp ? 'lead-agent-error' : undefined}
                    className={`${inputClass(Boolean(errors.agent))} appearance-none truncate pr-11 disabled:opacity-60 ${form.agent ? '' : 'text-[#5c695f]'}`}
                  >
                    <option value="" disabled>Choose agent name</option>
                    {agents?.map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-[#5c695f]" aria-hidden />
                </div>
                {agentHelp && <p id="lead-agent-error" className="mt-1.5 text-sm text-red-700">{agentHelp}</p>}
              </div>
              {projects.length > 0 && (
                <div>
                  <label htmlFor="lead-project" className="mb-1.5 block text-sm font-semibold text-[#12392c]">
                    Project interested in<span className="font-normal text-[#5c695f]"> (optional)</span>
                  </label>
                  <div className="relative">
                    <select
                      id="lead-project"
                      value={form.project}
                      onChange={(e) => set('project', e.target.value)}
                      aria-invalid={Boolean(errors.project)}
                      aria-describedby={errors.project ? 'lead-project-error' : undefined}
                      className={`${inputClass(Boolean(errors.project))} appearance-none truncate pr-11 ${form.project ? '' : 'text-[#5c695f]'}`}
                    >
                      <option value="">Not decided yet</option>
                      {projects.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-[#5c695f]" aria-hidden />
                  </div>
                  {errors.project && <p id="lead-project-error" className="mt-1.5 text-sm text-red-700">{errors.project}</p>}
                </div>
              )}
              <div>
                <label htmlFor="lead-notes" className="mb-1.5 block text-sm font-semibold text-[#12392c]">
                  Notes<span className="font-normal text-[#5c695f]"> (optional)</span>
                </label>
                <textarea
                  id="lead-notes"
                  rows={4}
                  value={form.notes}
                  onChange={(e) => set('notes', e.target.value)}
                  maxLength={AGENT_LEAD_LIMITS.notes}
                  aria-invalid={Boolean(errors.notes)}
                  aria-describedby={errors.notes ? 'lead-notes-error' : undefined}
                  placeholder="Budget, plot size, best time to call"
                  className={inputClass(Boolean(errors.notes))}
                />
                {errors.notes && <p id="lead-notes-error" className="mt-1.5 text-sm text-red-700">{errors.notes}</p>}
              </div>

              {/* Hidden from people; bots that fill every box are turned away. */}
              <input ref={trap} type="text" name="leave_empty" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />

              {failure && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800">{failure}</p>}

              <button type="submit" disabled={saving || !agents?.length} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#00291e] px-4 py-3 text-base font-semibold text-white transition-colors hover:bg-[#174d39] disabled:opacity-60">
                {saving && <Loader2 className="h-5 w-5 animate-spin" aria-hidden />}
                {saving ? 'Saving...' : 'Save lead'}
              </button>
            </form>
          )}
        </div>
      </div>
    </main>
  )
}
