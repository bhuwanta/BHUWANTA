'use client'

import { useCallback, useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { getResendQuota, type ResendQuota } from '../resend-quota'

/** Compact "emails left" strip shown inside the Automated Report Emails module. */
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

  const tone = (used: number, limit: number) => used / limit >= 0.9 ? 'text-red-600' : used / limit >= 0.7 ? 'text-amber-600' : 'text-emerald-700'
  const left = (used: number, limit: number) => Math.max(0, limit - used).toLocaleString('en-IN')

  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-[#e8ecf2] bg-[#f3f5f8] px-3 py-2 text-xs text-[#5a6a82]">
      <span className="font-semibold text-[#1e3a5f]">Emails left</span>
      {err ? <span className="text-red-600">{err}</span> : !q ? <span>Loading…</span> : (
        <>
          <span>Today <strong className={tone(q.dailyUsed, q.dailyLimit)}>{left(q.dailyUsed, q.dailyLimit)}</strong> / {q.dailyLimit.toLocaleString('en-IN')}</span>
          <span>This month <strong className={tone(q.monthlyUsed, q.monthlyLimit)}>{left(q.monthlyUsed, q.monthlyLimit)}</strong> / {q.monthlyLimit.toLocaleString('en-IN')}</span>
        </>
      )}
      <button onClick={load} disabled={loading} aria-label="Refresh email quota" className="crm-tap ml-auto rounded p-1 hover:bg-[#e8ecf2] disabled:opacity-50">
        <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
      </button>
    </div>
  )
}
