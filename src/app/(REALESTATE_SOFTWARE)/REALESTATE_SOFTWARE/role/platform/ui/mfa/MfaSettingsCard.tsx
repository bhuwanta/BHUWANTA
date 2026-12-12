'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, ShieldOff, Loader2, AlertCircle } from 'lucide-react';
import { getMyMfaStatusAction, disableMyMfaAction } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/mfa-actions';
import MfaEnrollPanel from './MfaEnrollPanel';

type Status = Awaited<ReturnType<typeof getMyMfaStatusAction>>;

/** Settings card: set up or turn off your own
 * authenticator app. Hidden entirely while IT has MFA switched off. */
export default function MfaSettingsCard() {
  const [status, setStatus] = useState<Status | null>(null);
  const [setting, setSetting] = useState(false);
  const [prompt, setPrompt] = useState<'disable' | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => setStatus(await getMyMfaStatusAction()), []);
  useEffect(() => { load(); }, [load]);

  if (!status || !status.success || status.mode === 'off') return null;

  const confirmPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const res = await disableMyMfaAction(code);
    const failure = res.success ? null : res.error;
    setBusy(false);
    if (failure) { setError(failure); return; }
    setCode('');
    setPrompt(null);
    await load();
  };

  return (
    <div className="bg-white border border-[#e8ecf2] shadow-sm rounded-xl p-6 max-w-2xl">
      <h2 className="text-lg font-bold text-[#0f1d33] flex items-center gap-2 mb-1">
        {status.enrolled ? <ShieldCheck className="w-5 h-5 text-green-600" /> : <ShieldOff className="w-5 h-5 text-[#5a6a82]" />}
        Two-step sign-in
      </h2>
      <p className="text-sm text-[#5a6a82] mb-4">
        {status.enrolled
          ? `Turned on. You are asked for a code from your authenticator app each time you sign in. Lost your phone? Contact IT to reset it.`
          : 'Add an extra step when you sign in, using Google Authenticator or Microsoft Authenticator on your phone.'}
      </p>

      {setting ? (
        <MfaEnrollPanel onDone={() => { setSetting(false); load(); }} />
      ) : prompt ? (
        <form onSubmit={confirmPrompt} className="space-y-3">
          <p className="text-sm text-[#0f1d33]">Enter the current 6-digit code from your app to turn two-step sign-in off.</p>
          {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg p-3 flex items-start gap-2"><AlertCircle className="w-5 h-5 shrink-0" />{error}</p>}
          <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="6-digit code" className="w-full text-center tracking-[0.3em] text-lg bg-[#f3f5f8] border border-[#e8ecf2] rounded-lg px-3 py-2 focus:outline-none focus:border-[#c4a55a]" />
          <div className="flex gap-2">
            <button type="submit" disabled={busy || code.length !== 6} className="gradient-gold text-white font-semibold rounded-lg px-4 py-2 text-sm disabled:opacity-50 flex items-center gap-2">{busy && <Loader2 className="w-4 h-4 animate-spin" />}Confirm</button>
            <button type="button" onClick={() => { setPrompt(null); setCode(''); setError(null); }} className="text-sm text-[#5a6a82] px-3">Cancel</button>
          </div>
        </form>
      ) : status.enrolled ? (
        <div className="flex flex-wrap gap-2">
          {status.canDisable ? (
            <button type="button" onClick={() => setPrompt('disable')} className="bg-white border border-red-200 text-red-600 font-semibold rounded-lg px-4 py-2 text-sm hover:bg-red-50">Turn off</button>
          ) : (
            <span className="text-xs text-[#5a6a82] self-center">Required by your organisation, so it cannot be turned off.</span>
          )}
        </div>
      ) : (
        <button type="button" onClick={() => setSetting(true)} className="gradient-gold text-white font-semibold rounded-lg px-4 py-2 text-sm">Set up authenticator app</button>
      )}
    </div>
  );
}
