'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, RefreshCw, Smartphone, Trash2 } from 'lucide-react'
import { checkMyPhone, createPairingCode, getMyPhone, removeMyPhone, type MyPhone as Phone } from '@/app/(CRM_SOFTWARE)/crm/leads/call-actions'
import { formatAgo } from '@/lib/calls/shared'
import CallModal from './CallModal'

/** How long a phone that is on and online may take to answer "Check now" */
const CHECK_SECONDS = 25

/** "My phone" chip: is the company phone ready? Opens the pairing popup. */
export default function MyPhone({ open, onOpen, onClose }: { open: boolean; onOpen: () => void; onClose: () => void }) {
  const [phone, setPhone] = useState<Phone | null>(null)
  const [pair, setPair] = useState<{ code: string; qr: string; expiresAt: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [removed, setRemoved] = useState('')
  const [checking, setChecking] = useState(false)
  const [answered, setAnswered] = useState<boolean | null>(null)

  const load = useCallback(() => getMyPhone().then((p) => { setPhone(p); return p }).catch(() => null), [])
  useEffect(() => {
    load()
    const t = setInterval(load, 5 * 60_000)
    return () => clearInterval(t)
  }, [load])

  // While the code is showing, watch for the phone to finish pairing.
  useEffect(() => {
    if (!open || !pair) return
    const before = phone?.lastSeen ?? null
    const t = setInterval(async () => {
      if (Date.now() > new Date(pair.expiresAt).getTime()) { setPair(null); setError('That code expired. Make a new one.'); return }
      const p = await load()
      if (p?.paired && p.lastSeen !== before) setPair(null)
    }, 4000)
    return () => clearInterval(t)
    // `phone` is read once, when the code appears
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pair, load])

  const makeCode = async () => {
    setBusy(true); setError(''); setRemoved('')
    try {
      const r = await createPairingCode()
      if ('error' in r) setError(r.error); else setPair(r)
    } catch { setError('Could not make a code. Please try again.') } finally { setBusy(false) }
  }
  /** Signals the phone and waits for it to report back */
  const check = async () => {
    setChecking(true); setError(''); setAnswered(null)
    try {
      const r = await checkMyPhone()
      if (!r.ok) { setError(r.error); await load(); return }
      for (const until = Date.now() + CHECK_SECONDS * 1000; Date.now() < until;) {
        await new Promise((done) => setTimeout(done, 1500))
        const p = await load()
        if (p && p.lastSeen !== r.lastSeen) { setAnswered(true); return }
      }
      setAnswered(false)
    } catch { setError('Could not check the phone. Please try again.') } finally { setChecking(false) }
  }
  const remove = async () => {
    setBusy(true); setError('')
    try {
      const model = phone?.model || 'The phone'
      const r = await removeMyPhone()
      if (!r.ok) { setError(r.error); return }
      setPhone({ paired: false, connected: false, model: '', lastSeen: null, problems: [], waiting: 0 })
      setConfirming(false); setRemoved(model)
    } catch { setError('Could not remove the phone. Please try again.') } finally { setBusy(false) }
  }
  const close = () => { setPair(null); setError(''); setConfirming(false); setRemoved(''); setAnswered(null); onClose() }

  const ready = phone?.paired && phone.connected && !phone.problems.length
  const label = !phone ? 'My phone' : !phone.paired || phone.movedTo ? 'Pair phone' : !phone.connected ? 'Phone offline' : phone.problems.length ? 'Phone needs attention' : 'Phone connected'
  return (
    <>
      <button type="button" onClick={onOpen} className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#e8ecf2] bg-white px-4 py-2 text-sm font-semibold text-[#0f1d33] transition-colors hover:bg-[#f3f5f8] sm:w-auto">
        <Smartphone className="h-4 w-4" /> {label}
        {phone?.paired && <span className={`h-2 w-2 rounded-full ${ready ? 'bg-emerald-500' : phone.connected ? 'bg-orange-500' : 'bg-red-500'}`} />}
      </button>
      {open && (
        <CallModal icon={<Smartphone className="h-5 w-5 shrink-0 text-[#1e3a5f]" />} title="My phone" onClose={close}>
          <div className="flex flex-col gap-4 text-sm text-[#334155]">
            {phone?.paired && (
              <div className={`rounded-xl border p-3 ${ready ? 'border-emerald-200 bg-emerald-50' : 'border-orange-200 bg-orange-50'}`}>
                <div className="flex items-start justify-between gap-3">
                  <p className="font-semibold text-[#0f1d33]">{phone.model || 'Android phone'}</p>
                  {!phone.movedTo && (
                    <button type="button" onClick={check} disabled={checking || busy} className="inline-flex min-h-[32px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-[#d0d7e2] bg-white px-3 text-xs font-semibold text-[#1e3a5f] hover:bg-[#f3f5f8] disabled:cursor-wait disabled:opacity-70">
                      <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} /> {checking ? 'Checking…' : 'Check now'}
                    </button>
                  )}
                </div>
                {phone.movedTo ? <p className="mt-1 text-xs">This phone is now paired with <b>{phone.movedTo}</b>’s login. A phone works for one login at a time. Pair it again here to use it for yours.</p> : <p className="text-xs">{phone.connected ? 'Connected' : 'Offline'}{phone.lastSeen ? ` · last seen ${formatAgo(phone.lastSeen)}` : ''}</p>}
                <div aria-live="polite">
                  {answered === true && <p className="mt-2 text-xs font-semibold text-emerald-700">The phone answered. It is on and online.</p>}
                  {answered === false && <p className="mt-2 text-xs font-semibold text-orange-800">No answer. Check that the phone is on and has internet, then open the Bhuwanta Caller app on it once.</p>}
                </div>
                {!phone.movedTo && phone.problems.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-4 text-xs font-medium text-orange-800">{phone.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
              </div>
            )}
            {removed && !phone?.paired && !pair && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 font-semibold text-emerald-800">{removed} was removed. You can pair a new phone now.</p>}
            {confirming && phone?.paired ? (
              <div className="flex flex-col gap-3">
                <div>
                  <p className="font-semibold text-[#0f1d33]">Remove this phone?</p>
                  <p className="mt-1">It will stop dialling and recording for your login. Calls and recordings already in the CRM stay.</p>
                  {phone.waiting > 0 && <p className="mt-2 font-semibold text-orange-800">{phone.waiting} recording{phone.waiting === 1 ? ' has' : 's have'} not uploaded from this phone yet and may be lost. Connect it to the internet and wait for the upload first.</p>}
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => { setConfirming(false); setError('') }} disabled={busy} className="min-h-[44px] flex-1 cursor-pointer rounded-lg border border-[#e8ecf2] bg-white px-4 font-semibold text-[#0f1d33] hover:bg-[#f3f5f8] disabled:opacity-60">Keep it</button>
                  <button type="button" onClick={remove} disabled={busy} className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg bg-red-600 px-4 font-semibold text-white hover:bg-red-700 disabled:opacity-60">
                    {busy && <Loader2 className="h-4 w-4 animate-spin" />} Remove
                  </button>
                </div>
              </div>
            ) : pair ? (
              <div className="flex flex-col items-center gap-3 text-center">
                {/* eslint-disable-next-line @next/next/no-img-element -- a data URL made for this one code */}
                <img src={pair.qr} alt="Pairing QR code" width={240} height={240} className="rounded-xl border border-[#e8ecf2]" />
                <p>Open <b>Bhuwanta Caller</b> on the phone, tap <b>Scan QR code</b> and point it here.</p>
                <p className="text-xs text-[#5a6a82]">Or type this code: <b className="font-mono text-sm tracking-widest text-[#0f1d33]">{pair.code.slice(0, 5)} {pair.code.slice(5)}</b><br />It works once, for 5 minutes.</p>
              </div>
            ) : (
              <>
                {!phone?.paired && <p>Pair the company Android phone you call from. After that, the <b>Call</b> button dials on that phone by itself.</p>}
                <button type="button" onClick={makeCode} disabled={busy} className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#0f1d33] px-4 font-semibold text-white hover:bg-[#1e3a5f] disabled:opacity-60">
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />} {phone?.paired ? 'Pair a different phone' : 'Show QR code'}
                </button>
                {phone?.paired && (
                  <>
                    <p className="text-xs text-[#5a6a82]">The new phone replaces this one.</p>
                    <button type="button" onClick={() => { setError(''); setConfirming(true) }} disabled={busy} className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-lg border border-red-200 bg-white px-4 font-semibold text-red-600 hover:bg-red-50 disabled:opacity-60">
                      <Trash2 className="h-4 w-4" /> Remove this phone
                    </button>
                  </>
                )}
              </>
            )}
            {error && <p className="font-semibold text-red-600" role="alert">{error}</p>}
          </div>
        </CallModal>
      )}
    </>
  )
}
