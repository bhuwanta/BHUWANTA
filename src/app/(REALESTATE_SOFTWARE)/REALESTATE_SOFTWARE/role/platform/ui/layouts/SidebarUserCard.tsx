'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getMyIdentityAction } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/identity-action';

/** Signed-in user's name and role, shown just above Sign Out. */
export default function SidebarUserCard({ roleLabel, isCollapsed }: { roleLabel: string; isCollapsed: boolean }) {
  const [identity, setIdentity] = useState<{ fullName: string | null; email: string | null } | null>(null);

  useEffect(() => {
    getMyIdentityAction().then(setIdentity).catch(() => setIdentity(null));
  }, []);

  const primary = identity?.fullName || identity?.email || '';
  const initial = (primary || roleLabel).charAt(0).toUpperCase();
  const tooltip = [identity?.fullName, `Role: ${roleLabel}`].filter(Boolean).join('\n');

  if (isCollapsed) {
    return (
      <div className="flex justify-center py-1" title={tooltip}>
        <span className="w-9 h-9 rounded-full bg-[#1e3a5f] text-white text-sm font-bold flex items-center justify-center">{initial}</span>
      </div>
    );
  }

  // One line per field, labels and colons lined up in their own columns.
  // A value too long for the sidebar shrinks its font to fit — never cut off.
  const rows: { label: string; value: string; valueClass: string }[] = [
    ...(identity?.fullName ? [{ label: 'Name', value: identity.fullName, valueClass: 'font-semibold text-[#1e3a5f]' }] : []),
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

/** One line of text that shrinks its font (from 12px) until it fits
 * the available width. Re-fits when the width changes (sidebar opening) and
 * once web fonts have loaded, since both change how much room the text needs.
 * Always one line: it never wraps and is never cut off. */
function FitText({ text, className }: { text: string; className: string }) {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let active = true;

    const fit = () => {
      if (!active) return;
      el.style.fontSize = '12px';
      // Exact widths: scrollWidth rounds, which hides part-pixel overflow.
      const range = document.createRange();
      range.selectNodeContents(el);
      const needed = range.getBoundingClientRect().width;
      const available = el.getBoundingClientRect().width - 1;
      if (needed <= available || available <= 0) return;
      el.style.fontSize = `${Math.floor(((12 * available) / needed) * 4) / 4}px`;
    };

    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    document.fonts?.ready.then(fit);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [text]);

  return (
    <span ref={ref} className={`block min-w-0 leading-4 whitespace-nowrap ${className}`}>
      {text}
    </span>
  );
}
