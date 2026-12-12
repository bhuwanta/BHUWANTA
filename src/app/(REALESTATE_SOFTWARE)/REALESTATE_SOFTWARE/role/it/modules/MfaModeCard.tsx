'use client';

import React, { useEffect, useState } from 'react';
import { ShieldCheck, Loader2, AlertCircle, Check } from 'lucide-react';
import { getMfaAdminOverviewAction, setMfaModeAction } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/it/modules/mfa-admin-actions';

type Mode = 'off' | 'optional' | 'required';

const OPTIONS: { value: Mode; title: string; text: string }[] = [
  { value: 'off', title: 'Off', text: 'Nobody is asked for a code, even people who already set up an authenticator app.' },
  { value: 'optional', title: 'Let users decide', text: 'Users sign in with email and password. Anyone can set up an authenticator app in Settings; those who do are asked for a code at every sign-in.' },
  { value: 'required', title: 'Strictly use MFA', text: 'Every staff member must use an authenticator app. After email and password they scan a QR code (first time) and enter a code. Customers are only asked if they chose to set it up.' },
];

/** IT-only module: choose how multi-factor authentication works. */
export default function MfaModeCard() {
  const [saved, setSaved] = useState<Mode | null>(null);
  const [choice, setChoice] = useState<Mode>('off');
  const [stats, setStats] = useState<{ staffTotal: number; staffEnrolled: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = async () => {
    const res = await getMfaAdminOverviewAction();
    if (res.success) {
      setSaved(res.mode);
      setChoice(res.mode);
      setStats({ staffTotal: res.staffTotal, staffEnrolled: res.staffEnrolled });
    } else {
      setMessage({ ok: false, text: res.error });
    }
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const save = async () => {
    setBusy(true);
    setMessage(null);
    const res = await setMfaModeAction(choice);
    setBusy(false);
    setConfirming(false);
    if (res.success) {
      setSaved(choice);
      setMessage({ ok: true, text: 'Saved. The new setting applies from the next sign-in or page load (within about 30 seconds).' });
    } else {
      setMessage({ ok: false, text: res.error });
    }
  };

  const onSave = () => (choice === 'required' ? setConfirming(true) : save());

  return (
    <div className="bg-white border border-[#e8ecf2] shadow-sm rounded-xl p-6 mb-6">
      <h2 className="text-lg font-bold text-[#0f1d33] flex items-center gap-2 mb-1">
        <ShieldCheck className="w-5 h-5 text-[#c4a55a]" />
        Multi-factor authentication (MFA)
      </h2>
      <p className="text-sm text-[#5a6a82] mb-4">Choose whether people need a code from an authenticator app (Google Authenticator or Microsoft Authenticator) to sign in.</p>

      {loading ? (
        <div className="py-6 text-[#5a6a82]"><Loader2 className="w-5 h-5 animate-spin" /></div>
      ) : (
        <>
          <div className="space-y-2">
            {OPTIONS.map((o) => (
              <label key={o.value} className={`flex items-start gap-3 border rounded-lg p-3 cursor-pointer ${choice === o.value ? 'border-[#c4a55a] bg-[#c4a55a]/5' : 'border-[#e8ecf2]'}`}>
                <input type="radio" name="mfa-mode" value={o.value} checked={choice === o.value} onChange={() => { setChoice(o.value); setConfirming(false); setMessage(null); }} className="mt-1" />
                <span>
                  <span className="block font-semibold text-[#0f1d33] text-sm">{o.title}{saved === o.value && <span className="ml-2 text-xs text-green-700 font-medium">current</span>}</span>
                  <span className="block text-xs text-[#5a6a82] mt-0.5">{o.text}</span>
                </span>
              </label>
            ))}
          </div>

          {stats && <p className="text-xs text-[#5a6a82] mt-3">{stats.staffEnrolled} of {stats.staffTotal} staff have an authenticator app set up.</p>}

          {confirming && stats && (
            <div className="mt-3 border border-amber-200 bg-amber-50 text-amber-900 rounded-lg p-3 text-sm flex items-start gap-2">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <span>
                {stats.staffTotal - stats.staffEnrolled} staff member{stats.staffTotal - stats.staffEnrolled === 1 ? '' : 's'} will be made to set up an app at their next sign-in, including you if you have not yet.
                Set yours up first (Settings) and keep your backup codes, so you cannot lock yourself out.
              </span>
            </div>
          )}

          {message && <p className={`mt-3 text-sm flex items-start gap-2 ${message.ok ? 'text-green-700' : 'text-red-600'}`}>{message.ok ? <Check className="w-4 h-4 mt-0.5" /> : <AlertCircle className="w-4 h-4 mt-0.5" />}{message.text}</p>}

          <div className="mt-4 flex gap-2">
            <button type="button" onClick={confirming ? save : onSave} disabled={busy || choice === saved} className="gradient-gold text-white font-semibold rounded-lg px-4 py-2 text-sm disabled:opacity-50 flex items-center gap-2">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}{confirming ? 'Yes, require MFA for everyone' : 'Save'}
            </button>
            {confirming && <button type="button" onClick={() => setConfirming(false)} className="text-sm text-[#5a6a82] px-3">Cancel</button>}
          </div>
        </>
      )}
    </div>
  );
}
