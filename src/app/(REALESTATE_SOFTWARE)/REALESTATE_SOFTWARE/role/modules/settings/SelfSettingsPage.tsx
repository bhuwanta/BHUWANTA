'use client';

import SettingsTiles, { SettingsModal } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/ui/components/SettingsTiles';
import React, { useState } from 'react';
import { Eye, EyeOff, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { changeOwnPasswordAction } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/modules/settings/actions';

export default function SelfSettingsPage() {
  const [isPasswordOpen, setIsPasswordOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const hasUpperCase = /[A-Z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSpecialChar = /[!@#$%^&*(),.?":{}|<>]/.test(password);
  const isLengthValid = password.length >= 8 && password.length <= 20;
  const passwordsMatch = password.length > 0 && password === confirmPassword;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);

    if (password !== confirmPassword) {
      setMessage({ type: 'error', text: 'Passwords do not match.' });
      return;
    }

    setLoading(true);
    const res = await changeOwnPasswordAction(password);
    if (res.success) {
      setMessage({ type: 'success', text: res.message! });
      setPassword('');
      setConfirmPassword('');
    } else {
      setMessage({ type: 'error', text: res.error! });
    }
    setLoading(false);
  };

  const closePassword = () => {
    setIsPasswordOpen(false);
    setMessage(null);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
  };

  return (
    <SettingsTiles
      subtitle="Manage your password, sign-in and sidebar."
      password={{
        title: 'Change Password',
        description: 'Set a new password for your own account.',
        action: 'Change Password',
        onClick: () => setIsPasswordOpen(true),
      }}
    >
      {isPasswordOpen && (
        <SettingsModal title="Change Password" onClose={closePassword}>
          <form onSubmit={handleSubmit} className="p-4 md:p-5 space-y-4">
            {message && (
              <div className={`p-3 rounded-lg flex items-start gap-2 ${message.type === 'success' ? 'bg-emerald-50 border border-emerald-100' : 'bg-red-50 border border-red-100'}`}>
                {message.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" /> : <AlertCircle className="w-4 h-4 text-red-600 mt-0.5 shrink-0" />}
                <p className={`text-sm font-medium ${message.type === 'success' ? 'text-emerald-800' : 'text-red-800'}`}>{message.text}</p>
              </div>
            )}

            <div>
              <label className="block text-sm font-semibold text-[#0f1d33] mb-2">New Password</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full bg-[#f3f5f8] border border-[#e8ecf2] rounded-lg px-3 py-2.5 pr-10 text-[#0f1d33] text-sm focus:outline-none focus:border-[#c4a55a] focus:ring-1 focus:ring-[#c4a55a]"
                />
                <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5a6a82] hover:text-[#0f1d33]">
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {password.length > 0 && (
                <div className="space-y-1.5 mt-3 text-xs">
                  {[
                    { ok: isLengthValid, label: '8-20 characters long' },
                    { ok: hasUpperCase, label: 'One uppercase letter' },
                    { ok: hasNumber, label: 'One number' },
                    { ok: hasSpecialChar, label: 'One special character (!@#$...)' },
                  ].map((item) => (
                    <div key={item.label} className={`flex items-center gap-2 ${item.ok ? 'text-emerald-600' : 'text-[#5a6a82]'}`}>
                      {item.ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <div className="w-3.5 h-3.5 rounded-full border border-current opacity-50" />}
                      <span>{item.label}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className="block text-sm font-semibold text-[#0f1d33] mb-2">Confirm Password</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full bg-[#f3f5f8] border border-[#e8ecf2] rounded-lg px-3 py-2.5 pr-10 text-[#0f1d33] text-sm focus:outline-none focus:border-[#c4a55a] focus:ring-1 focus:ring-[#c4a55a]"
                />
                <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5a6a82] hover:text-[#0f1d33]">
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {confirmPassword.length > 0 && !passwordsMatch && <p className="text-xs text-red-600 mt-1.5">Passwords do not match.</p>}
            </div>

            <div className="pt-4 border-t border-[#e8ecf2] flex justify-end gap-3 mt-6">
              <button type="button" onClick={closePassword} className="px-4 py-2 text-sm font-semibold text-[#5a6a82] hover:bg-[#f3f5f8] rounded-lg transition-colors">
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading || !password || !passwordsMatch}
                className="gradient-gold text-white px-4 py-2 rounded-lg text-sm font-semibold shadow-lg shadow-[#c4a55a]/20 hover:opacity-90 transition-opacity disabled:opacity-50 flex items-center justify-center min-w-[130px]"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Update Password'}
              </button>
            </div>
          </form>
        </SettingsModal>
      )}
    </SettingsTiles>
  );
}
