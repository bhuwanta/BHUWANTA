'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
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

  // Name shows at most 15 characters (full name on hover).
  // One line per field, labels and colons lined up in their own columns.
  // A value too long for the sidebar shrinks its font to fit — never cut off.
  const rows: { label: string; value: string; valueClass: string }[] = [
    ...(identity?.fullName ? [{ label: 'Name', value: identity.fullName.length > 15 ? `${identity.fullName.slice(0, 15).trimEnd()}…` : identity.fullName, valueClass: 'font-semibold text-[#1e3a5f]' }] : []),
    ...(identity?.email ? [{ label: 'Email', value: identity.email, valueClass: 'text-[#5a6a82]' }] : []),
    { label: 'Role', value: roleLabel, valueClass: 'font-bold text-[#c4a55a]' },
  ];

  return (
    <div className="px-3 py-2 rounded-lg bg-[#f7f8fa]" title={tooltip}>
      <div className="grid grid-cols-[auto_auto_minmax(0,1fr)] gap-x-1.5 gap-y-1 text-xs items-baseline">
        {rows.map((r) => (
          <React.Fragment key={r.label}>
            <span className="text-[#5a6a82] font-medium whitespace-nowrap">{r.label}</span>
            <span className="text-[#5a6a82]">:</span>
            <FitText className={r.valueClass} text={r.value} />
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

/** One line of text that shrinks its font (12px down to 8px) until it fits
 * the available width, so it is never wrapped or cut off with "…". */
function FitText({ text, className }: { text: string; className: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState(12);

  useLayoutEffect(() => {
    setSize(12);
  }, [text]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (el && el.scrollWidth > el.clientWidth && size > 8) setSize((s) => s - 0.5);
  }, [size, text]);

  return (
    <span ref={ref} className={`block whitespace-nowrap overflow-hidden ${className}`} style={{ fontSize: `${size}px` }}>
      {text}
    </span>
  );
}
