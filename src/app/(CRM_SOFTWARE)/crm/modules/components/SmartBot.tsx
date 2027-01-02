'use client'

import React, { useState, useTransition } from 'react'
import { AlertCircle, AlertTriangle, Bot, CheckCircle2, KeyRound, Loader2, RefreshCw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { KeyInfo, KeyInfos } from '@/lib/whatsapp/ai/key'
import { PROVIDERS, type Provider } from '@/lib/whatsapp/ai/providers'
import type { ModelQuota } from '@/lib/whatsapp/ai/quota'
import { refreshSmartBotQuota, removeSmartBotKey, saveSmartBotKey, toggleSmartBot } from '../smart-bot-actions'

const ORDER = Object.keys(PROVIDERS) as Provider[]
const inTime = (minutes: number) => minutes < 60 ? `${minutes} min` : `${Math.round(minutes / 60)} h`
const clock = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

/** Used and left per AI model, in the order the bot tries them. */
function Quota({ quota, setQuota }: { quota: ModelQuota[]; setQuota: (quota: ModelQuota[]) => void }) {
  const [isChecking, startChecking] = useTransition()
  const known = quota.filter(q => q.requests?.limit != null)
  const left = known.reduce((sum, q) => sum + (q.requests!.left ?? 0), 0)
  const limit = known.reduce((sum, q) => sum + q.requests!.limit!, 0)
  const allUsed = quota.length > 0 && quota.every(q => q.requests?.left === 0)
  const last = quota.flatMap(q => q.checkedAt ?? []).sort().at(-1)
  const hasGroq = quota.some(q => q.provider === 'groq'), hasGemini = quota.some(q => q.provider === 'gemini')

  const check = () => startChecking(async () => {
    try {
      const result = await refreshSmartBotQuota()
      setQuota(result.quota)
      if (!result.success) toast.error('Not updated', { description: result.error })
    } catch {
      toast.error('Not updated', { description: 'You may not have permission, or the connection dropped.' })
    }
  })

  return (
    <div className="border-t border-[#e8ecf2] pt-4 mb-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h4 className="text-sm font-semibold text-[#0f1d33]">AI requests</h4>
          <p className="text-xs text-[#5a6a82]">
            {known.length ? `About ${left} of ${limit} left. Each answer usually uses 1.` : 'No numbers yet.'}
          </p>
        </div>
        {hasGroq && (
          <button type="button" onClick={check} disabled={isChecking}
            className="shrink-0 min-h-11 px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#1e3a5f] border border-[#e8ecf2] rounded-lg hover:bg-[#f3f5f8] disabled:opacity-50">
            <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} /> Check now
          </button>
        )}
      </div>

      {allUsed && (
        <p className="mt-3 text-sm bg-amber-50 text-amber-800 border border-amber-200 rounded-lg px-3 py-2">All AI requests are used. The menu bot is answering for now.</p>
      )}

      <ol className="mt-3 space-y-3">
        {quota.map(({ provider, model, requests, fullInMinutes, tokensToday }, i) => {
          const share = !requests ? 0 : requests.left === 0 ? 1 : requests.limit ? requests.used / requests.limit : 0
          const label = `${i + 1}. ${PROVIDERS[provider].name}`
          return (
            <li key={model}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
                <span className="text-[#0f1d33] font-semibold">{label} <span className="font-normal text-[#5a6a82]">{model.split('/').pop()?.replace(/^gemini-/, '')}</span></span>
                <span className="text-[#0f1d33]">
                  {!requests ? 'Not checked yet'
                    : requests.limit === null ? <><b>{requests.used}</b> used today{requests.left === 0 ? ', none left' : ''}</>
                      : <><b>{requests.used}</b> used, <b>{requests.left}</b> left of {requests.limit}</>}
                </span>
              </div>
              <div role="progressbar" aria-label={`${label} ${model} requests used`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}
                className="mt-1 h-2 rounded-full bg-[#e8ecf2] overflow-hidden">
                <div className={`h-full rounded-full ${share >= 1 ? 'bg-red-500' : share >= 0.8 ? 'bg-amber-500' : 'bg-emerald-600'}`} style={{ width: `${share * 100}%` }} />
              </div>
              <p className="mt-1 text-xs text-[#5a6a82]">
                {tokensToday.toLocaleString('en-IN')} tokens used by the bot today
                {requests && (requests.used > 0 || requests.left === 0) ? `. All back in about ${inTime(fullInMinutes)}` : ''}
              </p>
            </li>
          )
        })}
      </ol>
      <div className="mt-3 space-y-1 text-xs text-[#5a6a82]">
        {hasGemini && <p>Gemini: counted by this bot against Google&apos;s free plan. <a href="https://aistudio.google.com/rate-limit" target="_blank" rel="noopener noreferrer" className="text-[#1e3a5f] underline">See Google&apos;s own numbers</a>.</p>}
        {last && <p>Groq: last reported {clock(last)}. Requests come back little by little through the day.</p>}
      </div>
    </div>
  )
}

/** Add, replace or remove one service's key. Only its last four characters ever come back from the server. */
function ApiKey({ provider, info, onChanged }: { provider: Provider; info: KeyInfo; onChanged: (keys: KeyInfos, quota: ModelQuota[]) => void }) {
  const { name, placeholder, keyPage } = PROVIDERS[provider]
  const [isOpen, setIsOpen] = useState(false)
  const [isRemoving, setIsRemoving] = useState(false)
  const [key, setKey] = useState('')
  const [isPending, startTransition] = useTransition()
  const close = () => { setIsOpen(false); setIsRemoving(false); setKey('') }

  const change = (action: () => ReturnType<typeof saveSmartBotKey>, done: string) => startTransition(async () => {
    try {
      const result = await action()
      if ('error' in result) {
        toast.error('Key not changed', { description: result.error })
        return
      }
      close()
      onChanged(result.keys, result.quota)
      toast.success(done)
    } catch {
      toast.error('Key not changed', { description: 'The connection dropped. Please try again.' })
    }
  })
  const small = 'shrink-0 min-h-11 px-3 inline-flex items-center gap-1.5 text-xs font-semibold border rounded-lg disabled:opacity-50'

  return (
    <div className="border-t border-[#e8ecf2] pt-4 mb-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h4 className="text-sm font-semibold text-[#0f1d33]">{name} API key</h4>
          <p className="text-xs text-[#5a6a82]">
            {info.from === 'modules' ? `Saved, ends in ${info.last4}` : info.from === 'server' ? `From server settings, ends in ${info.last4}` : `No key yet, so ${name} is skipped`}
          </p>
        </div>
        <button type="button" onClick={() => isOpen ? close() : setIsOpen(true)} disabled={isPending} aria-label={`${isOpen ? 'Cancel' : info.from ? 'Change' : 'Add'} ${name} key`}
          className={`${small} text-[#1e3a5f] border-[#e8ecf2] hover:bg-[#f3f5f8]`}>
          <KeyRound className="w-3.5 h-3.5" /> {isOpen ? 'Cancel' : info.from ? 'Change key' : 'Add key'}
        </button>
      </div>
      {isOpen && (
        <form onSubmit={e => { e.preventDefault(); change(() => saveSmartBotKey(provider, key), `${name} key saved`) }} className="mt-3">
          <label htmlFor={`${provider}-key`} className="block text-xs font-medium text-[#0f1d33] mb-1">New {name} key</label>
          <div className="flex gap-2">
            <input id={`${provider}-key`} type="password" value={key} onChange={e => setKey(e.target.value)} placeholder={placeholder} autoComplete="off" spellCheck={false} required
              className="min-w-0 flex-1 min-h-11 px-3 text-base sm:text-sm border border-[#d1d5db] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]" />
            <button type="submit" disabled={isPending || !key.trim()}
              className="shrink-0 min-h-11 px-4 inline-flex items-center gap-1.5 text-sm font-semibold text-white bg-[#1e3a5f] rounded-lg hover:bg-[#0f1d33] disabled:opacity-50">
              {isPending && <Loader2 className="w-4 h-4 animate-spin" />} {isPending ? 'Checking' : 'Save'}
            </button>
          </div>
          <p className="mt-1.5 text-xs text-[#5a6a82]">
            Create one on the <a href={keyPage} target="_blank" rel="noopener noreferrer" className="text-[#1e3a5f] underline">{name} keys page</a>. It is checked first and stored encrypted.
          </p>
          {provider === 'gemini' && (
            <p className="mt-2 text-xs bg-amber-50 text-amber-800 border border-amber-200 rounded-lg px-3 py-2">On Google&apos;s free plan, Google&apos;s reviewers may read the chats. Turn on billing for that key before using it with real customers.</p>
          )}
          {info.from === 'modules' && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {isRemoving && <span className="text-xs text-[#0f1d33]">Remove this key? The bot will stop using it.</span>}
              <button type="button" disabled={isPending} onClick={() => isRemoving ? change(() => removeSmartBotKey(provider), `${name} key removed`) : setIsRemoving(true)}
                className={`${small} text-red-700 border-red-200 hover:bg-red-50`}>
                <Trash2 className="w-3.5 h-3.5" /> {isRemoving ? 'Yes, remove' : 'Remove saved key'}
              </button>
            </div>
          )}
        </form>
      )}
    </div>
  )
}

/** WhatsApp Smart Bot on/off. Off = menu bot only. On = AI answers, menu bot when the AI cannot. */
export default function SmartBot({ initialEnabled, keys: initialKeys, quota: initialQuota, canChangeKey }: {
  initialEnabled: boolean; keys: KeyInfos; quota: ModelQuota[]; canChangeKey: boolean
}) {
  const [keys, setKeys] = useState(initialKeys)
  const [quota, setQuota] = useState(initialQuota)
  const ready = ORDER.some(provider => keys[provider].from)
  const [enabled, setEnabled] = useState(initialEnabled)
  const [isPending, startTransition] = useTransition()

  const toggle = () => {
    const next = !enabled
    startTransition(async () => {
      try {
        const result = await toggleSmartBot(next)
        if (!result.success) {
          toast.error('Smart Bot was not changed', { description: result.error })
          return
        }
        setEnabled(next)
        if (next) toast.success('Smart Bot is on', { description: 'AI now answers typed WhatsApp messages.' })
        else toast.success('Smart Bot is off', { description: 'The menu bot now answers everyone.' })
      } catch {
        toast.error('Smart Bot was not changed', { description: 'You may not have permission, or the connection dropped.' })
      }
    })
  }

  return (
    <div className="bg-white border border-[#e8ecf2] shadow-sm rounded-xl p-6">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-lg bg-[#f3f5f8] flex items-center justify-center shrink-0">
            <Bot className="w-5 h-5 text-[#1e3a5f]" />
          </div>
          <div className="min-w-0">
            <h3 className="font-bold text-[#0f1d33]">Smart Bot</h3>
            <p className="text-xs text-[#5a6a82]">AI replies on WhatsApp</p>
          </div>
        </div>
        {enabled ? (
          <span className="shrink-0 text-xs bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-1 rounded font-medium flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3" /> On
          </span>
        ) : (
          <span className="shrink-0 text-xs bg-gray-100 text-gray-600 border border-gray-200 px-2 py-1 rounded font-medium flex items-center gap-1">
            <AlertCircle className="w-3 h-3 text-gray-500" /> Off
          </span>
        )}
      </div>

      <ul className="text-sm text-[#5a6a82] mb-4 space-y-1.5 list-disc pl-5">
        <li><b className="text-[#0f1d33]">On:</b> AI answers questions in English, Telugu and Hindi. It tries the AI models below from top to bottom. When none can answer, the menu bot does. It switches by itself.</li>
        <li><b className="text-[#0f1d33]">Off:</b> only the menu bot answers.</li>
      </ul>

      {!ready && (
        <p className="text-sm bg-amber-50 text-amber-800 border border-amber-200 rounded-lg px-3 py-2 mb-4 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          {canChangeKey ? 'Add a Gemini or Groq key below.' : 'Ask the Super Admin to add a Gemini or Groq key.'} Until then the menu bot answers, even when this is on.
        </p>
      )}

      {ready && <Quota quota={quota} setQuota={setQuota} />}
      {canChangeKey && ORDER.map(provider => (
        <ApiKey key={provider} provider={provider} info={keys[provider]} onChanged={(next, fresh) => { setKeys(next); setQuota(fresh) }} />
      ))}

      <div className="pt-2 border-t border-[#e8ecf2] flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-[#0f1d33]">Module Status</span>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Smart Bot"
          disabled={isPending}
          onClick={toggle}
          className="group min-h-11 min-w-11 flex items-center justify-end cursor-pointer focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
        >
          <span className={`inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 group-focus-visible:ring-2 group-focus-visible:ring-[#1e3a5f] ${enabled ? 'bg-emerald-600' : 'bg-[#d1d5db]'}`}>
            <span className={`h-5 w-5 rounded-full bg-white shadow transition duration-200 flex items-center justify-center ${enabled ? 'translate-x-5' : 'translate-x-0'}`}>
              {isPending && <Loader2 className="h-3 w-3 animate-spin text-[#5a6a82]" />}
            </span>
          </span>
        </button>
      </div>
    </div>
  )
}
