'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, Mail, Plus, RefreshCw, Smartphone, Trash2, Wallet, X } from 'lucide-react'
import { toast } from 'sonner'
import { SMS_DISABLED_MESSAGE } from '@/lib/outreach'
import { getResendQuota, type ResendQuota } from '../modules/resend-quota'
import { getEmailSenders, type EmailSender } from './actions'
import { addWhatsAppRecharge, getWhatsAppWallet, removeWhatsAppRecharge, setWhatsAppLowBalance, type WhatsAppWalletInfo } from './wallet-actions'
import BackCloses from '@/components/BackCloses'

const n = (v: number) => v.toLocaleString('en-IN')

/** Bulk Sender wallet slot while SMS is switched off. No balance is fetched. */
export function SmsWalletDisabled() {
  return (
    <div className="w-full rounded-xl border border-[#e8ecf2] bg-white px-3 py-2.5 sm:w-72" role="group" aria-label="SMS wallet">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#0f1d33]"><Smartphone className="h-3.5 w-3.5 text-[#5a6a82]" /> SMS wallet</span>
        <span className="rounded-full bg-[#f3f5f8] px-2 py-0.5 text-[11px] font-semibold text-[#5a6a82]">Disabled</span>
      </div>
      <p className="mt-1 text-[10px] text-[#8a99ad]">{SMS_DISABLED_MESSAGE}</p>
    </div>
  )
}

const AllowanceLine = ({ name, left, limit }: { name: string; left: number; limit: number }) => (
  <span className="flex items-baseline justify-between gap-2">
    <span className="min-w-0 truncate">{name}</span>
    <span className="shrink-0"><b className={left === 0 ? 'text-red-600' : 'text-[#0f1d33]'}>{n(left)}</b> of {n(limit)} left</span>
  </span>
)

/** Emails left today over every sender: Resend plus the SMTP accounts that are switched on. Refreshes when `refreshKey` changes. */
export function EmailQuotaCard({ refreshKey = 0 }: { refreshKey?: number }) {
  const [resend, setResend] = useState<ResendQuota | null>(null)
  const [resendError, setResendError] = useState('')
  const [senders, setSenders] = useState<EmailSender[] | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [loading, setLoading] = useState(false)
  const load = useCallback(async () => {
    setLoading(true)
    // One of them failing must not hide the other
    const [quota, list] = await Promise.allSettled([getResendQuota(), getEmailSenders()])
    const q = quota.status === 'fulfilled' ? quota.value : null
    setResend(q?.success && q.data && q.data.dailyLimit > 0 ? q.data : null)
    setResendError(q?.error || '')
    setSenders(list.status === 'fulfilled' ? list.value : null)
    setLoading(false); setLoaded(true)
  }, [])
  useEffect(() => { load() }, [load, refreshKey])

  const smtp = (senders || []).filter((x) => x.kind === 'smtp')
  const month = resend ? Math.max(resend.monthlyLimit - resend.monthlyUsed, 0) : 0
  // Resend stops at whichever runs out first, the day or the month
  const resendLeft = resend ? Math.min(Math.max(resend.dailyLimit - resend.dailyUsed, 0), month) : 0
  const total = resendLeft + smtp.reduce((sum, x) => sum + (x.remaining ?? 0), 0)
  const known = !!resend || smtp.length > 0
  const tone = !known ? 'text-[#5a6a82]' : total === 0 ? 'text-red-600' : total <= 10 ? 'text-amber-600' : 'text-emerald-700'
  return (
    <button type="button" onClick={load} disabled={loading} aria-label="Refresh emails left" title="Tap to refresh"
      className="w-full cursor-pointer rounded-xl border border-[#e8ecf2] bg-white px-3 py-2.5 text-left transition-colors hover:border-[#1e3a5f]/40 sm:w-72">
      <span className="flex items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#0f1d33]"><Mail className="h-3.5 w-3.5 text-[#5a6a82]" /> Email allowance {loading && <RefreshCw className="h-3 w-3 animate-spin text-[#8a99ad]" />}</span>
        <span className={`font-semibold ${tone}`}>{!loaded ? 'Loading...' : known ? `${n(total)} left today` : 'Unavailable'}</span>
      </span>
      {loaded && (
        <span className="mt-2 block space-y-1 border-t border-[#e8ecf2] pt-2 text-[11px] text-[#5a6a82]">
          {resend && <AllowanceLine name="Resend, today" left={Math.max(resend.dailyLimit - resend.dailyUsed, 0)} limit={resend.dailyLimit} />}
          {resend && <AllowanceLine name="Resend, this month" left={month} limit={resend.monthlyLimit} />}
          {!resend && resendError && <span className="block">Resend: not available right now</span>}
          {smtp.map((x) => <AllowanceLine key={x.id} name={`${x.from}, today`} left={x.remaining ?? 0} limit={x.limit ?? 0} />)}
          {!senders && <span className="block">Could not load the other email accounts. Tap to try again.</span>}
        </span>
      )}
    </button>
  )
}

const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`

/**
 * Bulk Sender: WhatsApp balance. The card is the same size as the SMS wallet; clicking it opens a pop-up with the details
 * and the actions. Meta does not share the prepaid balance with this app, so it is worked out as
 * "what you recharged" minus "what Meta says you spent since". Record each recharge in the pop-up.
 */
export function WhatsAppWalletCard({ canManage }: { canManage: boolean }) {
  const [w, setW] = useState<WhatsAppWalletInfo | null>(null)
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [low, setLow] = useState('')
  const [saving, setSaving] = useState<'recharge' | 'low' | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try { setW(await getWhatsAppWallet()) } catch { /* shown as unavailable */ } finally { setLoading(false) }
  }, [])
  useEffect(() => { load() }, [load])
  useEffect(() => {
    const onFocus = () => load()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [load])
  useEffect(() => { if (w) setLow(String(w.lowAt)) }, [w?.lowAt]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !saving) setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey) }
  }, [open, saving])

  if (!w) return <div className="h-[58px] w-full animate-pulse rounded-xl border border-[#e8ecf2] bg-white sm:w-72" aria-hidden="true" />

  const hasRecharge = w.recharged > 0
  const tone = !hasRecharge ? 'text-[#5a6a82]' : w.empty ? 'text-red-600' : w.low ? 'text-amber-600' : 'text-emerald-700'

  const recharge = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving('recharge')
    const res = await addWhatsAppRecharge(Number(amount), note)
    setSaving(null)
    if (!res.success) { toast.error(res.error || 'Could not save'); return }
    toast.success(`Recharge of ${inr(Number(amount))} recorded`)
    setAmount(''); setNote('')
    load()
  }
  const remove = async (id: string) => {
    if (!window.confirm('Remove this recharge?')) return
    const res = await removeWhatsAppRecharge(id)
    if (!res.success) { toast.error(res.error || 'Could not remove'); return }
    load()
  }
  const saveLow = async () => {
    setSaving('low')
    const res = await setWhatsAppLowBalance(Number(low))
    setSaving(null)
    if (!res.success) { toast.error(res.error || 'Could not save'); return }
    toast.success('Low-balance limit saved')
    load()
  }

  const field = 'min-h-[44px] w-full rounded-lg border border-[#e8ecf2] px-3 text-sm text-[#0f1d33] outline-none focus:border-[#1e3a5f]'

  return (
    <>
      {/* Same size as the SMS wallet card */}
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label="Open WhatsApp wallet"
        className="w-full cursor-pointer rounded-xl border border-[#e8ecf2] bg-white px-3 py-2.5 text-left transition-colors hover:border-[#1e3a5f]/40 sm:w-72">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#0f1d33]"><Wallet className="h-3.5 w-3.5 text-[#5a6a82]" /> WhatsApp wallet</span>
          <span className={`font-semibold ${tone}`}>{hasRecharge ? `${inr(w.balance)} left` : 'Not set up'}</span>
        </div>
        <p className="mt-1 text-[10px] text-[#8a99ad]">
          {w.empty ? 'Balance finished · tap to record a recharge' : w.low ? 'Low balance · tap to see details' : `About ${inr(w.costPerMessage)} per template message · tap for details`}
        </p>
      </button>

      {open && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={() => !saving && setOpen(false)}>
          <BackCloses onBack={() => { if (!saving) setOpen(false) }} />
          <div role="dialog" aria-modal="true" aria-labelledby="wa-wallet-title" onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl sm:max-w-md sm:rounded-2xl">
            <div className="flex items-center justify-between border-b border-[#e8ecf2] px-4 py-3">
              <h2 id="wa-wallet-title" className="flex items-center gap-2 text-base font-bold text-[#0f1d33]"><Wallet className="h-5 w-5 text-[#1e3a5f]" /> WhatsApp wallet</h2>
              <div className="flex items-center gap-1">
                <button type="button" onClick={load} disabled={loading} aria-label="Refresh" className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#5a6a82] hover:bg-[#f3f5f8] cursor-pointer">
                  <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                </button>
                <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#5a6a82] hover:bg-[#f3f5f8] cursor-pointer"><X className="h-5 w-5" /></button>
              </div>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-4">
              <div className="rounded-xl border border-[#e8ecf2] bg-[#f8fafc] p-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5a6a82]">Balance left (estimate)</div>
                <div className={`mt-0.5 text-3xl font-bold ${tone}`}>{hasRecharge ? inr(w.balance) : '₹0'}</div>
                <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-[#5a6a82]">
                  <div>Recharged<br /><b className="text-[#0f1d33]">{inr(w.recharged)}</b></div>
                  <div>Spent<br /><b className="text-[#0f1d33]">{w.spend === null ? 'unknown' : inr(w.spend)}</b></div>
                </div>
              </div>

              {(w.empty || w.low) && (
                <p className={`rounded-lg px-3 py-2 text-xs font-semibold ${w.empty ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}>
                  {w.empty ? 'Balance is finished. Recharge in Meta Billing Hub, then record it here.' : `Low balance (under ${inr(w.lowAt)}). Recharge soon.`}
                </p>
              )}
              {w.spendError && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Spend not read from Meta: {w.spendError}</p>}
              {!hasRecharge && <p className="text-xs text-[#5a6a82]">No recharge recorded yet. Enter the amount you added in Meta (for example 100) below.</p>}

              {canManage ? (
                <>
                  <form onSubmit={recharge} className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#1e3a5f]">Record a recharge</h3>
                    <input type="number" inputMode="decimal" min="1" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount recharged (₹)" required aria-label="Recharge amount" className={field} />
                    <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={80} placeholder="Note (optional)" aria-label="Note" className={field} />
                    <button type="submit" disabled={saving !== null || !amount} className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#0f1d33] px-4 text-sm font-semibold text-white hover:bg-[#1e3a5f] disabled:opacity-60 cursor-pointer">
                      {saving === 'recharge' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Record recharge
                    </button>
                  </form>

                  <div className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#1e3a5f]">Low-balance warning</h3>
                    <div className="flex gap-2">
                      <input type="number" inputMode="decimal" min="0" step="any" value={low} onChange={(e) => setLow(e.target.value)} aria-label="Low balance limit" className={field} />
                      <button type="button" onClick={saveLow} disabled={saving !== null || low === ''} className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#e8ecf2] px-4 text-sm font-semibold text-[#0f1d33] hover:bg-[#f3f5f8] disabled:opacity-60 cursor-pointer">
                        {saving === 'low' && <Loader2 className="h-4 w-4 animate-spin" />} Save
                      </button>
                    </div>
                    <p className="text-[11px] text-[#8a99ad]">The card turns amber when the balance falls to this amount.</p>
                  </div>
                </>
              ) : (
                <p className="text-xs text-[#5a6a82]">Only the Super Admin can record recharges.</p>
              )}

              {w.recharges.length > 0 && (
                <div>
                  <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wider text-[#1e3a5f]">Recent recharges</h3>
                  <ul className="divide-y divide-[#eef1f6] rounded-lg border border-[#e8ecf2]">
                    {w.recharges.map((r) => (
                      <li key={r.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-[#0f1d33]">
                        <span className="min-w-0 truncate">
                          {new Date(r.at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })} · <b>{inr(r.amount)}</b>{r.note ? ` · ${r.note}` : ''}
                        </span>
                        {canManage && (
                          <button type="button" onClick={() => remove(r.id)} aria-label="Remove recharge" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded text-[#8a99ad] hover:text-red-600 cursor-pointer"><Trash2 className="h-4 w-4" /></button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <p className="text-[11px] leading-relaxed text-[#8a99ad]">
                About {inr(w.costPerMessage)} per template message. This is an estimate: Meta shares spending about once a day and does not share the balance itself. The exact balance is in Meta Billing Hub → Payment activity → Messaging accounts.
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
