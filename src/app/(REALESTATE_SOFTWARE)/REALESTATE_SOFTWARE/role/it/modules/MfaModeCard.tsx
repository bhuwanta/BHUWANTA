'use client';

import React, { useEffect, useState } from 'react';
import { ShieldCheck, ShieldAlert, CheckCircle2, AlertCircle, X } from 'lucide-react';
import { getMfaAdminOverviewAction, setMfaModeAction } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/it/modules/mfa-admin-actions';

type Mode = 'off' | 'optional' | 'required';

const OPTIONS: { value: Mode; title: string; text: string }[] = [
  { value: 'off', title: 'Off', text: 'Nobody is asked for a code, even people who already set up an authenticator app.' },
  { value: 'optional', title: 'Let users decide', text: 'Anyone can set up an authenticator app in Settings; those who do are asked for a code at every sign-in.' },
  { value: 'required', title: 'Strictly use MFA', text: 'Every staff member must use an authenticator app (QR scan the first time, then a code). Customers are only asked if they chose to set it up.' },
];

const titleOf = (m: Mode) => OPTIONS.find((o) => o.value === m)?.title ?? m;

/** IT-only module: choose how multi-factor authentication works.
 * Laid out like ModuleCard so it sits in the modules grid with the rest. */
export default function MfaModeCard() {
  const [saved, setSaved] = useState<Mode | null>(null);
  const [choice, setChoice] = useState<Mode>('off');
  const [stats, setStats] = useState<{ staffTotal: number; staffEnrolled: number } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    const res = await getMfaAdminOverviewAction();
    if (res.success) {
      setSaved(res.mode);
      setStats({ staffTotal: res.staffTotal, staffEnrolled: res.staffEnrolled });
    } else {
      setLoadError(res.error);
    }
  };
  useEffect(() => { load(); }, []);

  const openModal = () => {
    setChoice(saved ?? 'off');
    setConfirming(false);
    setError(null);
    setIsModalOpen(true);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    const res = await setMfaModeAction(choice);
    setSaving(false);
    if (res.success) {
      setSaved(choice);
      setIsModalOpen(false);
    } else {
      setConfirming(false);
      setError(res.error);
    }
  };

  const onSave = () => {
    if (choice === 'required' && saved !== 'required' && !confirming) setConfirming(true);
    else save();
  };

  const notEnrolled = stats ? stats.staffTotal - stats.staffEnrolled : 0;

  return (
    <>
      <div className="bg-white border border-[#e8ecf2] shadow-sm rounded-xl p-6 flex flex-col">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-lg bg-[#f3f5f8] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-[#1e3a5f]" />
          </div>
          <div>
            <h3 className="font-bold text-[#0f1d33]">Multi-factor Authentication</h3>
            <p className="text-xs text-[#5a6a82]">Key: mfa</p>
          </div>
        </div>
        <p className="text-sm text-[#5a6a82] mb-6 flex-1">
          Require a code from an authenticator app (Google or Microsoft Authenticator) at sign-in.
          {stats && <> {stats.staffEnrolled} of {stats.staffTotal} staff have set one up.</>}
        </p>

        <div className="mb-4">
          <p className="text-xs font-semibold text-[#0f1d33] mb-2 uppercase tracking-wider">Current Mode:</p>
          <div className="flex flex-wrap gap-2">
            {loadError ? (
              <span className="text-xs text-red-600">{loadError}</span>
            ) : saved === null ? (
              <span className="text-xs text-[#a0abbb] italic">Loading...</span>
            ) : saved === 'off' ? (
              <span className="text-xs text-[#a0abbb] italic">Off</span>
            ) : (
              <span className="text-xs bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-1 rounded font-medium flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" /> {titleOf(saved)}
              </span>
            )}
          </div>
        </div>

        <button onClick={openModal} disabled={saved === null} className="w-full py-2.5 rounded-lg border border-[#e8ecf2] text-[#1e3a5f] font-semibold text-sm hover:bg-[#f3f5f8] transition-colors mt-auto disabled:opacity-50">
          Configure Module Access
        </button>
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 bg-[#0f1d33]/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full max-h-[85vh] overflow-hidden flex flex-col">
            <div className="flex items-center justify-between p-4 border-b border-[#e8ecf2] shrink-0">
              <h3 className="font-bold text-[#0f1d33] text-lg">Configure Multi-factor Authentication</h3>
              <button onClick={() => setIsModalOpen(false)} className="text-[#a0abbb] hover:text-[#0f1d33] transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto min-h-0">
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 flex gap-3 items-start mb-6 text-amber-800 text-sm">
                <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
                <p>Choose how sign-in codes work. The change applies from the next sign-in or page load (within about 30 seconds).</p>
              </div>

              <div className="space-y-3">
                {OPTIONS.map((o) => {
                  const isChecked = choice === o.value;
                  return (
                    <label
                      key={o.value}
                      className={`flex items-start justify-between gap-3 p-3 rounded-lg border transition-colors cursor-pointer ${
                        isChecked ? 'bg-emerald-50 border-emerald-200' : 'bg-white border-[#e8ecf2] hover:bg-[#f3f5f8]'
                      }`}
                    >
                      <span>
                        <span className={`block text-sm font-medium ${isChecked ? 'text-emerald-800' : 'text-[#0f1d33]'}`}>
                          {o.title}
                          {saved === o.value && <span className="ml-2 text-[11px] font-normal text-[#5a6a82]">(current)</span>}
                        </span>
                        <span className="block text-xs text-[#5a6a82] mt-0.5">{o.text}</span>
                      </span>
                      <input
                        type="radio"
                        name="mfa-mode"
                        checked={isChecked}
                        onChange={() => { setChoice(o.value); setConfirming(false); setError(null); }}
                        className="mt-1 accent-emerald-500"
                      />
                    </label>
                  );
                })}
              </div>

              {confirming && (
                <div className="mt-4 border border-red-200 bg-red-50 text-red-800 rounded-lg p-3 text-sm flex items-start gap-2">
                  <AlertCircle className="w-5 h-5 shrink-0" />
                  <span>
                    {notEnrolled} staff member{notEnrolled === 1 ? '' : 's'} will have to set up an app at their next sign-in, including you if you have not yet.
                    Set yours up first (Settings) and keep your backup codes. Press Save again to confirm.
                  </span>
                </div>
              )}
              {error && <p className="mt-4 text-sm text-red-600 flex items-start gap-2"><AlertCircle className="w-4 h-4 mt-0.5" />{error}</p>}
            </div>
            <div className="p-4 border-t border-[#e8ecf2] bg-[#f7f8fa] flex justify-end gap-3 shrink-0">
              <button onClick={() => setIsModalOpen(false)} className="px-4 py-2 text-sm font-semibold text-[#5a6a82] hover:bg-[#e8ecf2] rounded-lg transition-colors" disabled={saving}>
                Cancel
              </button>
              <button onClick={onSave} disabled={saving || choice === saved} className="px-4 py-2 text-sm font-semibold text-white bg-[#1e3a5f] rounded-lg shadow hover:bg-[#0f1d33] transition-colors disabled:opacity-50">
                {saving ? 'Saving...' : confirming ? 'Yes, require MFA' : 'Save Configuration'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
