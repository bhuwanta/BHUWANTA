'use client';

import React, { useState } from 'react';
import { Info, X } from 'lucide-react';

/** "Lost your phone?" help on the code screens. There are no backup codes
 * by design, so account recovery goes only through IT. */
export default function LostPhoneHelp({ afterReset }: { afterReset: string }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="text-center">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 text-sm text-[#5a6a82] hover:text-[#0f1d33] font-medium"
      >
        <Info className="w-4 h-4" />
        Lost your phone?
      </button>
      {open && (
        <div role="note" className="mt-3 text-left bg-[#f7f8fa] border border-[#e8ecf2] rounded-lg p-3 text-sm text-[#0f1d33] relative">
          <button type="button" onClick={() => setOpen(false)} className="absolute top-2 right-2 text-[#a0abbb] hover:text-[#0f1d33]" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
          <p className="font-semibold mb-1 pr-6">Account recovery</p>
          <p className="text-[#5a6a82]">
            If your phone is lost or you can&apos;t open your authenticator app, contact your <strong className="text-[#0f1d33]">IT Admin</strong> for account recovery.
            They will reset your two-step sign-in. {afterReset}
          </p>
        </div>
      )}
    </div>
  );
}
