'use client';

import React, { useState } from 'react';
import { LogOut, Loader2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

/**
 * Sidebar "Sign Out". Used to be a plain link to the login page, which left
 * the session (cookies) alive — on a shared computer the next person could
 * press Back and be inside the account, MFA code already passed.
 * This ends the session on this device first, then does a full page load
 * to login so no cached page of the signed-in app stays in memory.
 */
export function SignOutButton({ isCollapsed }: { isCollapsed: boolean }) {
  const [busy, setBusy] = useState(false);

  const signOut = async () => {
    if (busy) return;
    setBusy(true);
    try {
      // 'local' = this browser only; the person's other devices stay signed in.
      await createClient().auth.signOut({ scope: 'local' });
    } catch {
      // Even if the network call fails, signOut has already cleared the
      // local session; still leave the app.
    }
    window.location.replace('/REALESTATE_SOFTWARE/login');
  };

  return (
    <button
      type="button"
      onClick={signOut}
      disabled={busy}
      className="w-full flex items-center gap-3 px-3 py-2.5 text-red-600 hover:bg-red-50 rounded-lg text-sm font-semibold transition-colors disabled:opacity-60"
      title="Sign Out"
    >
      {busy ? <Loader2 className="w-5 h-5 shrink-0 animate-spin" /> : <LogOut className="w-5 h-5 shrink-0" />}
      {!isCollapsed && <span>Sign Out</span>}
    </button>
  );
}
