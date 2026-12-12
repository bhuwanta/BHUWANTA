'use client';

import { useEffect, useState } from 'react';
import { getMyIdentityAction } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/identity-action';

/** Signed-in user's name/email and role, shown just above Sign Out. */
export default function SidebarUserCard({ roleLabel, isCollapsed }: { roleLabel: string; isCollapsed: boolean }) {
  const [identity, setIdentity] = useState<{ fullName: string | null; email: string | null } | null>(null);

  useEffect(() => {
    getMyIdentityAction().then(setIdentity).catch(() => setIdentity(null));
  }, []);

  const primary = identity?.fullName || identity?.email || '';
  const initial = (primary || roleLabel).charAt(0).toUpperCase();
  const tooltip = [identity?.fullName, identity?.email, `Role: ${roleLabel}`].filter(Boolean).join('\n');

  if (isCollapsed) {
    return (
      <div className="flex justify-center py-1" title={tooltip}>
        <span className="w-9 h-9 rounded-full bg-[#1e3a5f] text-white text-sm font-bold flex items-center justify-center">{initial}</span>
      </div>
    );
  }

  return (
    <div className="px-2 py-2 rounded-lg bg-[#f7f8fa] text-center" title={tooltip}>
      {identity?.fullName && <p className="text-sm font-semibold text-[#1e3a5f] break-words">Name : {identity.fullName}</p>}
      {identity?.email && <p className="text-xs text-[#5a6a82] break-all">Email : {identity.email}</p>}
      <p className="text-[10px] text-[#c4a55a] mt-0.5 font-bold uppercase tracking-widest break-words">Role : {roleLabel}</p>
    </div>
  );
}
