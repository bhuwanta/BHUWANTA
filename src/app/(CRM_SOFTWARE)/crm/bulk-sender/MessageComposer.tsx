'use client'

import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, ChevronDown, ExternalLink, Loader2, Mail, Send, Smartphone, X } from 'lucide-react'
import { toast } from 'sonner'
import { phoneMatchKey } from '@/lib/lead-phone'
import { PERSONALIZE_HINT, SMS_DISABLED_MESSAGE, isValidEmail, personalize, whatsappChatUrl, type OutreachLead } from '@/lib/outreach'
import { getResendQuota, type ResendQuota } from '../modules/resend-quota'
import { getEmailSenders, getMessagingSetup, getSendableTemplates, type EmailSender, getWhatsAppBotWindow, logOutreach, sendEmailToLeads, sendWhatsAppTemplateToLeads, sendWhatsAppViaBot, type SendableTemplate, type SendSummary } from './actions'
import BackCloses from '@/components/BackCloses'

export type MessageChannel = 'email' | 'sms' | 'whatsapp'

const WhatsAppGlyph = (p: React.SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...p}>
    <path d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.61-.92-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.22 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2-1.41.25-.7.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35M12.05 21.78h-.01a9.87 9.87 0 0 1-5.03-1.38l-.36-.21-3.74.98 1-3.65-.24-.37a9.86 9.86 0 0 1-1.51-5.26c0-5.45 4.44-9.88 9.89-9.88 2.64 0 5.12 1.03 6.99 2.9a9.82 9.82 0 0 1 2.89 6.99c0 5.45-4.44 9.88-9.88 9.88M20.52 3.45A11.82 11.82 0 0 0 12.05 0C5.5 0 .16 5.34.16 11.89c0 2.1.55 4.14 1.59 5.95L.06 24l6.3-1.65a11.88 11.88 0 0 0 5.68 1.45h.01c6.55 0 11.89-5.34 11.89-11.89 0-3.18-1.24-6.17-3.48-8.41" />
  </svg>
)

/**
 * One composer for Email and WhatsApp (SMS is switched off for now), for one lead or many.
 * - Email: custom subject + message, sent automatically (Resend).
 * - WhatsApp: automatic through the bot number (free text inside 24 hours, approved template outside it),
 *   or custom text opened in the staff member's own WhatsApp, one chat at a time.
 * {name} and {project} are filled per lead. Mobile: bottom sheet. Desktop: centered dialog.
 */
export default function MessageComposer({ leads, initialChannel = 'email', onClose }: { leads: OutreachLead[]; initialChannel?: MessageChannel; onClose: () => void }) {
  const [channel, setChannel] = useState<MessageChannel>(initialChannel)
  const [setup, setSetup] = useState<{ email: boolean; waBot: boolean; waCost: number } | null>(null)
  const [subject, setSubject] = useState('')
  const [emailBody, setEmailBody] = useState('')
  const [customText, setCustomText] = useState('')
  const [opened, setOpened] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [summary, setSummary] = useState<(SendSummary & { outside?: number }) | null>(null)
  const [waMode, setWaMode] = useState<'chat' | 'bot'>('chat')
  const [waWindow, setWaWindow] = useState<{ inWindow: number; outside: number; noPhone: number } | null>(null)
  const [error, setError] = useState('')
  const [quota, setQuota] = useState<ResendQuota | null>(null)
  const [waTemplates, setWaTemplates] = useState<SendableTemplate[]>([])
  const [emailTemplates, setEmailTemplates] = useState<SendableTemplate[]>([])
  const [waTemplateId, setWaTemplateId] = useState('')
  const [senders, setSenders] = useState<EmailSender[]>([])
  const [senderId, setSenderId] = useState('')
  const sender = senders.find((x) => x.id === senderId) || null
  const waTemplate = waTemplates.find((t) => t.id === waTemplateId) || null

  const loadSenders = () => { getEmailSenders().then((list) => { setSenders(list); setSenderId((cur) => list.some((x) => x.id === cur) ? cur : list[0]?.id || '') }).catch(() => {}) }
  const loadQuota = () => { getResendQuota().then((r) => setQuota(r.success && r.data ? r.data : null)).catch(() => {}) }
  useEffect(() => {
    getMessagingSetup().then(setSetup).catch(() => setSetup({ email: false, waBot: false, waCost: 1 }))
    loadQuota()
    loadSenders()
    getSendableTemplates('whatsapp').then(setWaTemplates).catch(() => {})
    getSendableTemplates('email').then(setEmailTemplates).catch(() => {})
  }, [])

  useEffect(() => {
    const orig = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', onKey)
    return () => { document.body.style.overflow = orig; window.removeEventListener('keydown', onKey) }
  }, [onClose, busy])

  const withEmail = useMemo(() => leads.filter((l) => isValidEmail(l.email)), [leads])
  const withPhone = useMemo(() => leads.filter((l) => phoneMatchKey(l.phone)), [leads])
  const dayLeft = quota ? Math.max(quota.dailyLimit - quota.dailyUsed, 0) : 0
  const monthLeft = quota ? Math.max(quota.monthlyLimit - quota.monthlyUsed, 0) : 0
  // More than Resend has left: the server sends them from the SMTP accounts instead, as far as those reach today
  const smtpLeft = senders.reduce((n, s) => n + (s.kind === 'smtp' ? s.remaining ?? 0 : 0), 0)
  const overResend = sender?.kind !== 'smtp' && !!quota && quota.dailyLimit > 0 && withEmail.length > Math.min(dayLeft, monthLeft)
  const overQuota = sender?.kind === 'smtp' ? withEmail.length > (sender.remaining ?? 0) : overResend && withEmail.length > smtpLeft

  const switchTo = (c: MessageChannel) => { setChannel(c); setSummary(null); setError(''); setOpened(new Set()) }
  const ids = leads.map((l) => l.id)
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`

  // Who the bot can message for free (they wrote to it in the last 24 hours)
  useEffect(() => {
    if (channel !== 'whatsapp' || waMode !== 'bot' || summary) return
    let alive = true
    setWaWindow(null)
    getWhatsAppBotWindow(ids).then((r) => { if (alive) setWaWindow(r) }).catch(() => {})
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel, waMode, summary])

  const run = async (fn: () => Promise<(SendSummary & { outside?: number }) | { error: string }>, what: string) => {
    setBusy(true); setError('')
    try {
      const res = await fn()
      if ('error' in res) { setError(res.error); return }
      setSummary(res)
      if (res.sent) toast.success(`${what} sent to ${plural(res.sent, 'lead')}`)
      if (channel === 'email') { loadQuota(); loadSenders() }
    } catch { setError('Could not send. Please try again.') } finally { setBusy(false) }
  }

  const openFor = (lead: OutreachLead) => {
    const text = personalize(customText, lead)
    const url = whatsappChatUrl(lead.phone, text)
    if (!url) return
    window.open(url, '_blank', 'noopener,noreferrer')
    setOpened((prev) => new Set(prev).add(lead.id))
    logOutreach(lead.id, 'whatsapp', text).catch(() => {})
  }
  const nextLead = withPhone.find((l) => !opened.has(l.id))

  const input = 'w-full min-h-[44px] rounded-lg border border-[#e8ecf2] bg-[#f8fafc] px-3 text-sm text-[#0f1d33] focus:outline-none focus:ring-1 focus:ring-[#0f1d33]'
  const tab = (c: MessageChannel, label: string, Icon: React.ElementType, count: number) => (
    <button key={c} type="button" role="tab" aria-selected={channel === c} onClick={() => switchTo(c)}
      className={`flex min-h-[44px] flex-1 items-center justify-center gap-1.5 border-b-2 text-sm font-semibold cursor-pointer ${channel === c ? 'border-[#0f1d33] text-[#0f1d33]' : 'border-transparent text-[#8a99ad] hover:text-[#0f1d33]'}`}>
      <Icon className="h-4 w-4" /> {label}
      {c === 'sms' ? <span className="rounded bg-[#f3f5f8] px-1.5 text-[10px] font-semibold text-[#8a99ad]">Disabled</span> : leads.length > 1 && <span className="text-[11px] font-medium text-[#8a99ad]">{count}</span>}
    </button>
  )
  const sendBtn = 'inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold text-white disabled:opacity-60 cursor-pointer'

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/40 sm:p-4" onClick={() => !busy && onClose()}>
      <BackCloses onBack={() => { if (!busy) onClose() }} />
      <div className="flex w-full sm:max-w-lg max-h-[92vh] flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl bg-white shadow-xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Send message">
        <div className="flex items-center justify-between border-b border-[#e8ecf2] px-4 py-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-base font-bold text-[#0f1d33]"><Send className="h-5 w-5 shrink-0 text-[#1e3a5f]" /> Send message</h2>
            <p className="truncate text-xs text-[#5a6a82]">
              {leads.length === 1 ? `To ${leads[0].name || leads[0].phone || 'this lead'}` : `To ${leads.length} leads: ${leads.slice(0, 3).map((l) => l.name || l.phone).join(', ')}${leads.length > 3 ? '…' : ''}`}
            </p>
          </div>
          <button onClick={onClose} disabled={busy} className="inline-flex h-11 w-11 items-center justify-center rounded-lg hover:bg-[#f3f5f8] cursor-pointer" aria-label="Close"><X className="h-5 w-5 text-[#5a6a82]" /></button>
        </div>

        <div className="flex border-b border-[#e8ecf2] px-2" role="tablist">
          {tab('sms', 'SMS', Smartphone, withPhone.length)}
          {tab('whatsapp', 'WhatsApp', WhatsAppGlyph, withPhone.length)}
          {tab('email', 'Email', Mail, withEmail.length)}
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {!setup ? (
            <p className="flex items-center gap-2 text-sm text-[#5a6a82]"><Loader2 className="h-4 w-4 animate-spin" /> Loading...</p>
          ) : summary ? (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2 text-xs font-semibold">
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" /> {summary.sent} sent</span>
                {summary.failed > 0 && <span className="rounded-full bg-red-50 px-3 py-1 text-red-700">{summary.failed} not sent</span>}
                {summary.skipped > 0 && <span className="rounded-full bg-amber-50 px-3 py-1 text-amber-800">{summary.skipped} skipped ({channel === 'email' ? 'no email' : 'no valid mobile'})</span>}
              </div>
              {summary.errors.length > 0 && <ul className="list-disc space-y-1 pl-5 text-xs text-red-700">{summary.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
              <p className="text-xs text-[#8a99ad]">Each message is saved in the lead&apos;s history.</p>
              <button type="button" onClick={onClose} className="inline-flex min-h-[44px] items-center rounded-lg bg-[#0f1d33] px-4 text-sm font-semibold text-white hover:bg-[#1e3a5f] cursor-pointer">Done</button>
            </div>
          ) : channel === 'sms' ? (
            <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-[#d0d7e2] bg-[#f8fafc] px-4 py-8 text-center" role="status">
              <Smartphone className="h-7 w-7 text-[#8a99ad]" />
              <p className="text-sm font-semibold text-[#0f1d33]">{SMS_DISABLED_MESSAGE}</p>
              <p className="text-xs text-[#5a6a82]">Use Email or WhatsApp for now.</p>
            </div>
          ) : channel === 'email' ? (
            <>
              {!setup.email && <p className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">Email isn&apos;t set up yet: add <code>RESEND_API_KEY</code> to the server settings, or ask the Super Admin to add an SMTP account in Modules.</p>}
              {senders.length > 0 && (
                <label className="block text-xs font-semibold text-[#5a6a82]">Send from
                  <span className="relative mt-1 block"><select value={senderId} onChange={(e) => setSenderId(e.target.value)} className={`${input} appearance-none bg-white pr-9 cursor-pointer`}>
                    {senders.map((x) => <option key={x.id} value={x.id}>{x.kind === 'resend' ? `Resend (${x.from})` : `SMTP: ${x.label === x.from ? x.from : `${x.label} (${x.from})`}`}</option>)}
                  </select>
                  <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5a6a82]" /></span>
                </label>
              )}
              {emailTemplates.length > 0 && (
                <label className="block text-xs font-semibold text-[#5a6a82]">Use a template (optional)
                  <span className="relative mt-1 block"><select value="" onChange={(e) => { const t = emailTemplates.find((x) => x.id === e.target.value); if (t) { setSubject(t.email_subject || ''); setEmailBody(t.body) } }} className={`${input} appearance-none bg-white pr-9 cursor-pointer`}>
                    <option value="">Choose a template...</option>
                    {emailTemplates.map((t) => <option key={t.id} value={t.id}>{t.display_name || t.name}</option>)}
                  </select>
                  <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5a6a82]" /></span>
                </label>
              )}
              <label className="block text-xs font-semibold text-[#5a6a82]">Subject
                <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} placeholder="e.g. Site visit this Sunday, {name}?" className={`${input} mt-1`} />
              </label>
              <label className="block text-xs font-semibold text-[#5a6a82]">Message
                <textarea value={emailBody} onChange={(e) => setEmailBody(e.target.value)} rows={6} maxLength={10000} placeholder={'Hi {name},\n\nThank you for your interest in {project}...'} className={`${input} mt-1 py-2`} />
              </label>
              <p className="text-[11px] text-[#8a99ad]">{PERSONALIZE_HINT} Goes to {plural(withEmail.length, 'lead')} with an email{leads.length > withEmail.length ? `; ${leads.length - withEmail.length} without an email skipped` : ''}.</p>
              {sender?.kind === 'smtp' ? (
                <p className={`rounded-lg border p-2.5 text-xs ${overQuota ? 'border-red-200 bg-red-50 text-red-800' : 'border-[#e8ecf2] bg-[#f8fafc] text-[#0f1d33]'}`}>
                  {sender.from} can send <b>{(sender.remaining ?? 0).toLocaleString('en-IN')}</b> more today.
                  {overQuota && ` You are sending to ${withEmail.length}. Choose fewer leads or another sender.`}
                </p>
              ) : quota && quota.dailyLimit > 0 && (
                <p className={`rounded-lg border p-2.5 text-xs ${overQuota ? 'border-red-200 bg-red-50 text-red-800' : 'border-[#e8ecf2] bg-[#f8fafc] text-[#0f1d33]'}`}>
                  Emails left: <b>{dayLeft.toLocaleString('en-IN')}</b> today · <b>{monthLeft.toLocaleString('en-IN')}</b> this month.
                  {overQuota && ` You are sending to ${withEmail.length}, which is more than your allowance. Choose fewer leads.`}
                  {overResend && !overQuota && ' Resend does not have enough left, so your SMTP account sends the rest.'}
                </p>
              )}
              {error && <p className="text-xs font-semibold text-red-600" role="alert">{error}</p>}
              <button type="button" disabled={busy || overQuota || !setup.email || !senderId || !subject.trim() || !emailBody.trim() || withEmail.length === 0}
                onClick={() => run(() => sendEmailToLeads(ids, subject, emailBody, senderId), 'Email')} className={`${sendBtn} bg-[#0f1d33] hover:bg-[#1e3a5f]`}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send email{withEmail.length > 1 ? ` to ${withEmail.length} leads` : ''}
              </button>
            </>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#f3f5f8] p-1 text-xs font-semibold" role="group" aria-label="WhatsApp type">
                {(['chat', 'bot'] as const).map((m) => (
                  <button key={m} type="button" onClick={() => { setWaMode(m); setError(''); setOpened(new Set()) }}
                    className={`min-h-[40px] rounded-md px-2 cursor-pointer ${waMode === m ? 'bg-white text-[#0f1d33] shadow-xs' : 'text-[#5a6a82]'}`}>
                    {m === 'chat' ? 'Open in WhatsApp (my phone)' : 'Send by bot (automatic)'}
                  </button>
                ))}
              </div>

              {waMode === 'bot' && !setup.waBot ? (
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">The WhatsApp bot isn&apos;t set up yet (WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID).</p>
              ) : (
                <>
                  {waMode === 'bot' && waTemplates.length > 0 && (
                    <label className="block text-xs font-semibold text-[#5a6a82]">Template
                      <span className="relative mt-1 block"><select value={waTemplateId} onChange={(e) => setWaTemplateId(e.target.value)} className={`${input} appearance-none bg-white pr-9 cursor-pointer`}>
                        <option value="">Write my own message</option>
                        {waTemplates.map((t) => <option key={t.id} value={t.id}>{t.display_name || t.name} ({t.category === 'UTILITY' ? 'utility' : 'marketing'})</option>)}
                      </select>
                      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5a6a82]" /></span>
                    </label>
                  )}
                  {waMode === 'bot' && waTemplate ? (
                    <div className="rounded-lg bg-[#e5ddd5] p-3">
                      <div className="rounded-lg rounded-tl-none bg-white p-2.5 text-[13px] text-[#111b21] shadow-sm">
                        {waTemplate.header_type !== 'NONE' && <p className="mb-1 text-[11px] font-semibold text-[#8696a0]">Header: {waTemplate.header_type.toLowerCase()}</p>}
                        <p className="whitespace-pre-line break-words">{personalize(waTemplate.body, leads[0] || {})}</p>
                      </div>
                    </div>
                  ) : (
                  <label className="block text-xs font-semibold text-[#5a6a82]">Message
                    <textarea value={customText} onChange={(e) => setCustomText(e.target.value)} rows={5} maxLength={2000} placeholder={'Hi {name}, we have a new update on {project}...'} className={`${input} mt-1 py-2`} />
                  </label>
                  )}

                  {waMode === 'bot' && waTemplate ? (
                    <>
                      <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950">
                        <b>💰 Paid template message to {plural(withPhone.length, 'lead')}.</b> About ₹{(setup.waCost * withPhone.length).toLocaleString('en-IN', { maximumFractionDigits: 2 })} in total. Sent to everyone with a mobile number, even those who messaged in the last 24 hours, so the header, buttons and wording stay the same for all.
                      </p>
                      <p className="text-[11px] text-[#8a99ad]">Each message is saved in the lead&apos;s WhatsApp activity.</p>
                      {error && <p className="text-xs font-semibold text-red-600" role="alert">{error}</p>}
                      <button type="button" disabled={busy || withPhone.length === 0}
                        onClick={() => run(() => sendWhatsAppTemplateToLeads(ids, waTemplate.id), 'WhatsApp message')} className={`${sendBtn} bg-[#1ea952] hover:bg-[#178a43]`}>
                        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send template{withPhone.length > 1 ? ` to ${withPhone.length} leads` : ''}
                      </button>
                    </>
                  ) : waMode === 'bot' ? (
                    <>
                      <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950">
                        {!waWindow ? (
                          <p className="flex items-center gap-2"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking who can get this message...</p>
                        ) : (
                          <>
                            <div><p className="font-bold">✅ Will be sent (free): {plural(waWindow.inWindow, 'lead')}</p><p className="mt-0.5">They messaged the bot in the last 24 hours.</p></div>
                            <div><p className="font-bold">💰 Will be sent (paid): {plural(waWindow.outside, 'lead')}</p><p className="mt-0.5">No message from them in the last 24 hours, so they get an approved template message. About ₹{setup.waCost.toLocaleString('en-IN', { maximumFractionDigits: 2 })} each.</p></div>
                            {waWindow.noPhone > 0 && <div><p className="font-bold">⚠️ No mobile number: {plural(waWindow.noPhone, 'lead')}</p><p className="mt-0.5">They cannot be messaged on WhatsApp.</p></div>}
                          </>
                        )}
                      </div>
                      <p className="text-[11px] text-[#8a99ad]">{PERSONALIZE_HINT} Each message is saved in the lead&apos;s WhatsApp activity.</p>
                      {error && <p className="text-xs font-semibold text-red-600" role="alert">{error}</p>}
                      <button type="button" disabled={busy || !customText.trim() || !waWindow || waWindow.inWindow + waWindow.outside === 0}
                        onClick={() => run(() => sendWhatsAppViaBot(ids, customText), 'WhatsApp message')} className={`${sendBtn} bg-[#1ea952] hover:bg-[#178a43]`}>
                        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send by bot{waWindow && waWindow.inWindow + waWindow.outside > 1 ? ` to ${waWindow.inWindow + waWindow.outside} leads` : ''}
                      </button>
                    </>
                  ) : (
                    <>
                      <p className="text-[11px] text-[#8a99ad]">{PERSONALIZE_HINT} Opens WhatsApp with the message typed in. You press Send there.</p>
                      {withPhone.length === 0 ? (
                        <p className="text-xs font-semibold text-red-600">No valid mobile number{leads.length > 1 ? 's' : ''}.</p>
                      ) : (
                        <>
                          <button type="button" disabled={!customText.trim() || !nextLead} onClick={() => nextLead && openFor(nextLead)} className={`${sendBtn} bg-[#1ea952] hover:bg-[#178a43]`}>
                            <ExternalLink className="h-4 w-4" />
                            {!nextLead ? 'All opened' : withPhone.length === 1 ? 'Open WhatsApp' : `Open next (${opened.size + 1} of ${withPhone.length}): ${nextLead.name || nextLead.phone}`}
                          </button>
                          {withPhone.length > 1 && (
                            <ul className="max-h-44 divide-y divide-[#eef1f6] overflow-y-auto rounded-lg border border-[#e8ecf2]">
                              {withPhone.map((l) => (
                                <li key={l.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs">
                                  <span className="min-w-0 truncate text-[#0f1d33]">{l.name || l.phone}</span>
                                  {opened.has(l.id)
                                    ? <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" /> Opened</span>
                                    : <button type="button" disabled={!customText.trim()} onClick={() => openFor(l)} className="min-h-[32px] shrink-0 rounded-md px-2 font-semibold text-[#1e3a5f] hover:bg-[#f3f5f8] disabled:opacity-50 cursor-pointer">Open</button>}
                                </li>
                              ))}
                            </ul>
                          )}
                          {leads.length > withPhone.length && <p className="text-[11px] text-amber-800">{plural(leads.length - withPhone.length, 'lead')} without a valid mobile number skipped.</p>}
                        </>
                      )}
                    </>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
