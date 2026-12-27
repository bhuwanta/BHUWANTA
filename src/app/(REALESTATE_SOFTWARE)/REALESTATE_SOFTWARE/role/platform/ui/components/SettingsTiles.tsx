'use client';

import React, { useEffect, useState } from 'react';
import { ShieldAlert, ShieldCheck, PanelLeft, KeyRound, X } from 'lucide-react';
import MfaSettingsCard from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/ui/mfa/MfaSettingsCard';
import { SidebarOrderCard } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/ui/sidebar-order/SidebarOrder';
import { AccountLinks } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/ui/components/AccountLinks';
import { getMyMfaStatusAction } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/mfa-actions';

interface SettingsTilesProps {
  subtitle: string;
  /** The password tile is the only part that differs by role: IT, Company
   * and Governing Council reset someone's password, everyone else changes
   * their own. The page passed in owns its popup (`children`). */
  password: { title: string; description: string; action: string; onClick: () => void };
  children?: React.ReactNode;
}

/** The Settings page design, shared by every role: same-size tiles, each
 * opening its controls in a popup so the grid stays even. */
export default function SettingsTiles({ subtitle, password, children }: SettingsTilesProps) {
  const [openPanel, setOpenPanel] = useState<'mfa' | 'sidebar' | null>(null);
  // While IT has two-step sign-in switched off its card is blank, so the
  // tile is hidden rather than opening an empty popup.
  const [mfaAvailable, setMfaAvailable] = useState(false);

  useEffect(() => {
    getMyMfaStatusAction()
      .then((res) => setMfaAvailable(res.success && res.mode !== 'off'))
      .catch(() => {});
  }, []);

  return (
    <div className="p-4 md:p-6 bg-[#f7f8fa] h-full flex flex-col">
      <div className="flex flex-col mb-6 shrink-0">
        <h1 className="text-2xl font-bold text-[#0f1d33] flex items-center gap-2">
          <ShieldAlert className="w-6 h-6 text-[#c4a55a]" />
          Security
        </h1>
        <p className="text-[#5a6a82] text-sm mt-1">{subtitle}</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        <SettingTile icon={<KeyRound className="w-5 h-5 text-[#1e3a5f]" />} {...password} />
        {mfaAvailable && (
          <SettingTile
            icon={<ShieldCheck className="w-5 h-5 text-[#1e3a5f]" />}
            title="Two-step sign-in"
            description="Add an extra step when you sign in, using Google Authenticator or Microsoft Authenticator on your phone."
            action="Manage"
            onClick={() => setOpenPanel('mfa')}
          />
        )}
        <SettingTile
          icon={<PanelLeft className="w-5 h-5 text-[#1e3a5f]" />}
          title="Sidebar Order"
          description="Put your most-used pages first. Saved to your account, so it applies every time you sign in."
          action="Customize"
          onClick={() => setOpenPanel('sidebar')}
        />
      </div>

      <AccountLinks />

      {openPanel && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0f1d33]/40 backdrop-blur-sm"
          onClick={() => setOpenPanel(null)}
        >
          <div
            className="relative w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl animate-in fade-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setOpenPanel(null)}
              aria-label="Close"
              className="absolute top-3 right-3 z-10 text-[#5a6a82] hover:bg-[#f3f5f8] p-1.5 rounded-lg transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
            {openPanel === 'mfa' ? <MfaSettingsCard /> : <SidebarOrderCard />}
          </div>
        </div>
      )}

      {children}
    </div>
  );
}

/** The password popup's frame, the same for both kinds of password tile. */
export function SettingsModal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0f1d33]/40 backdrop-blur-sm">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto animate-in fade-in zoom-in-95 duration-200">
        <div className="flex items-center justify-between p-4 md:p-5 border-b border-[#e8ecf2]">
          <h2 className="text-lg font-bold text-[#0f1d33] flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-[#c4a55a]" />
            {title}
          </h2>
          <button onClick={onClose} aria-label="Close" className="text-[#5a6a82] hover:bg-[#f3f5f8] p-1.5 rounded-lg transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function SettingTile({
  icon,
  title,
  description,
  action,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action: string;
  onClick: () => void;
}) {
  return (
    <div className="bg-white border border-[#e8ecf2] shadow-sm rounded-xl p-6 flex flex-col h-full">
      <div className="bg-[#f7f8fa] p-2.5 rounded-lg border border-[#e8ecf2] mb-4 self-start">{icon}</div>
      <h2 className="text-base font-bold text-[#0f1d33] mb-1">{title}</h2>
      <p className="text-sm text-[#5a6a82] mb-5">{description}</p>
      <button
        onClick={onClick}
        className="mt-auto w-full py-2 bg-white border border-[#e8ecf2] text-[#0f1d33] font-semibold rounded-lg text-sm hover:bg-[#f3f5f8] transition-colors shadow-sm"
      >
        {action}
      </button>
    </div>
  );
}
