'use client';

import React, { useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { verifyMfaLoginAction, redeemMfaBackupCodeAction } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/mfa-actions';
import MfaEnrollPanel from './MfaEnrollPanel';

async function signOutToLogin() {
  await createClient().auth.signOut();
  window.location.href = '/REALESTATE_SOFTWARE/login';
}

/** Second step of signing in: the authenticator code, or first-time setup. */
export default function MfaScreen({ requirement }: { requirement: 'verify' | 'enroll' }) {
  const [useBackup, setUseBackup] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const res = useBackup ? await redeemMfaBackupCodeAction(code) : await verifyMfaLoginAction(code);
    if (res.success) {
      // Full navigation so the upgraded session cookie is sent on the next request.
      window.location.href = res.redirectPath;
      return;
    }
    setError(res.error);
    setBusy(false);
  };

  return (
    <div className="w-full max-w-md bg-white border border-[#e8ecf2] shadow-sm rounded-xl p-8">
      <div className="text-center mb-6">
        <h1 className="text-2xl font-bold text-[#0f1d33] mb-2">{requirement === 'enroll' ? 'Set up two-step sign-in' : 'Two-step verification'}</h1>
        <p className="text-[#5a6a82] text-sm">
          {requirement === 'enroll'
            ? 'Your organisation requires an authenticator app to sign in.'
            : useBackup
              ? 'Enter one of your backup codes. It removes your current authenticator so you can set up a new one.'
              : 'Enter the 6-digit code from your authenticator app.'}
        </p>
      </div>

      {requirement === 'enroll' ? (
        <MfaEnrollPanel onDone={(home) => { window.location.href = home; }} />
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg p-3 flex items-start gap-2"><AlertCircle className="w-5 h-5 shrink-0" />{error}</p>}
          <input
            autoFocus
            value={code}
            onChange={(e) => setCode(useBackup ? e.target.value : e.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode={useBackup ? 'text' : 'numeric'}
            autoComplete="one-time-code"
            placeholder={useBackup ? 'xxxxx-xxxxx' : '6-digit code'}
            className="w-full text-center tracking-[0.3em] text-lg bg-[#f3f5f8] border border-[#e8ecf2] rounded-lg px-3 py-2.5 focus:outline-none focus:border-[#c4a55a] focus:ring-1 focus:ring-[#c4a55a]"
          />
          <button type="submit" disabled={busy || (useBackup ? code.length < 8 : code.length !== 6)} className="w-full gradient-gold text-white font-semibold rounded-lg py-2.5 disabled:opacity-50 flex items-center justify-center gap-2">
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}Verify
          </button>
          <button type="button" onClick={() => { setUseBackup(!useBackup); setCode(''); setError(null); }} className="w-full text-sm text-[#c4a55a] font-medium">
            {useBackup ? 'Use my authenticator app instead' : 'Lost your phone? Use a backup code'}
          </button>
        </form>
      )}

      <button type="button" onClick={signOutToLogin} className="mt-6 w-full text-xs text-[#5a6a82] hover:text-[#0f1d33]">
        Sign in with a different account
      </button>
    </div>
  );
}
