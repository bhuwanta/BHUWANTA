'use client'

import { useCallback, useEffect, useState } from 'react'
import { Mail, RefreshCw } from 'lucide-react'
import { getResendQuota, type ResendQuota } from '../resend-quota'

function Meter({ label, used, limit, resets }: { label: string; used: number; limit: number; resets: string }) {
  const left = Math.max(0, limit - used)
  const pct = Math.min(100, Math.round((used / limit) * 100))
  const tone = pct >= 90 ? 'bg-red-500' : pct >= 70 ? 'bg-amber-500' : 'bg-emerald-500'
  return (
    <div className="flex-1 min-w-[220px]">
      <div className="flex items-baseline justify-between">
        <span className="text-sm font-medium text-[#5a6a82]">{label}</span>
        <span className="text-xs text-[#5a6a82]">{used} / {limit} used</span>
      </div>
      <div className="mt-1 text-2xl font-bold text-[#0f1d33]">{left.toLocaleString()} <span className="text-sm font-medium text-[#5a6a82]">left</span></div>
      <div className="mt-2 h-2 rounded-full bg-[#e8ecf2] overflow-hidden"><div className={`h-full ${tone}`} style={{ width: `${pct}%` }} /></div>
      <p className="mt-1 text-[11px] text-[#5a6a82]">Resets {new Date(resets).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>
    </div>
  )
}

export default function ResendQuotaCard() {
  const [q, setQ] = useState<ResendQuota | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true); setErr(null)
    const r = await getResendQuota()
    if (r.success && r.data) setQ(r.data); else setErr(r.error || 'Could not load usage.')
    setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])

  return (
    <div className="rounded-xl border border-[#e8ecf2] bg-white shadow-sm p-5">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Mail className="h-5 w-5 text-[#c4a55a]" />
          <h2 className="text-lg font-medium text-[#0f1d33]">Resend Email Quota</h2>
        </div>
        <button onClick={load} disabled={loading} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-[#5a6a82] hover:bg-[#f3f5f8] disabled:opacity-50" aria-label="Refresh">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>
      {err ? <p className="text-sm text-red-600">{err}</p> : !q ? <p className="text-sm text-[#5a6a82]">Loading…</p> : (
        <div className="flex flex-wrap gap-6">
          <Meter label="Today" used={q.dailyUsed} limit={q.dailyLimit} resets={q.dailyResetsAt} />
          <Meter label="This month" used={q.monthlyUsed} limit={q.monthlyLimit} resets={q.monthlyResetsAt} />
        </div>
      )}
    </div>
  )
}
