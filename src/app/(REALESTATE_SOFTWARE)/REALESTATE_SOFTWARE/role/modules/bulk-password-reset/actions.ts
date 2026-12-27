'use server'

// Bulk Change Passwords. IT only, with no on/off switch: one wrong click
// here logs out the whole company. The picker UI lives on the User
// Management page, so modules/user-management imports from here.
//
// The streaming reset route at role/it/modules/bulk-password-reset stays
// where it is — that URL is live.

import { createServiceClient } from '@/lib/supabase/server'
import { verifyCaller } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/auth'

export interface BulkPasswordUser {
  id: string
  full_name: string
  role: string
  bhuwanta_id: string | null
}

/** Only IT may run a bulk password reset, company-wide. Re-derived from
 * the real session on every call — never trusts a client-claimed role.
 * Exported: the streaming reset route (role/it/modules/
 * bulk-password-reset) runs this same check. */
export async function requireBulkPasswordAccess(): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const caller = await verifyCaller()
  if (!caller) return { ok: false, error: 'Not authenticated, or your account is inactive.' }
  if (caller.role !== 'it') return { ok: false, error: 'Only IT can change passwords in bulk.' }
  return { ok: true, id: caller.id }
}

/** Every account a bulk password reset can target, in one list (the
 * main table is paginated 50 at a time; this picker needs the whole
 * roster at once).
 *
 * Paged through in 1000-row batches on purpose: Supabase's hosted
 * PostgREST caps the rows a single query body returns at 1000 no matter
 * what range is asked for, so a plain select would silently stop at the
 * first thousand and quietly leave the rest unresettable — the same cap
 * that once made the IT dashboard report "Total Users: 1000" against a
 * real 1,093.
 *
 * The caller is deliberately excluded from the list: a bulk reset that
 * swept up whoever's running it would change their own password out
 * from under them mid-operation. Resetting their own stays a
 * single-account action on the Edit User modal, where it's deliberate. */
export async function getUsersForBulkPasswordAction(): Promise<{ success: boolean; error?: string; data: BulkPasswordUser[] }> {
  try {
    const verified = await requireBulkPasswordAccess()
    if (!verified.ok) return { success: false, error: verified.error, data: [] }

    const supabaseAdmin = createServiceClient()
    const columns = 'id, full_name, role, bhuwanta_id'
    const all: BulkPasswordUser[] = []
    const PAGE = 1000

    for (let page = 0; ; page++) {
      const { data, error } = await supabaseAdmin
        .from('s_realestate_users')
        .select(columns)
        .neq('id', verified.id)
        .order('full_name', { ascending: true })
        .order('id', { ascending: true })
        .range(page * PAGE, page * PAGE + PAGE - 1)
      if (error) throw error
      const batch = (data || []) as BulkPasswordUser[]
      all.push(...batch)
      if (batch.length < PAGE) break
    }

    return { success: true, data: all }
  } catch (error: any) {
    console.error('Error loading users for bulk password reset:', error)
    return { success: false, error: error.message || 'Failed to load users.', data: [] }
  }
}
