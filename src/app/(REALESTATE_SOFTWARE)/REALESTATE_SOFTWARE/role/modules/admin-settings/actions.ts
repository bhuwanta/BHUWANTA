'use server'
import { listAllAuthUsers } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/list-all-auth-users'

import { createServiceClient } from '@/lib/supabase/server'
import { verifyCaller } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/auth'
import { isAdminPeer, canManageRoleDynamic, getSalesRoleOrder, type RealEstateRole } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/access/permissions'
import { getVisibleTreeIds } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/org/downline'
import { validatePassword } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/policies/password-policy'

/**
 * Force-reset a user's password by email. Fixed version of the original
 * `resetPasswordByEmailAction` (HIERARCHY.md §10 item 7 / §7 IT settings
 * row) — the old implementation queried `s_realestate_users.email`, a
 * column that has never existed on that table (email lives only in
 * Supabase `auth.users`), so it always failed. This version looks the
 * user up via the Auth Admin API instead, the same pattern already used
 * successfully by `getExecutivesAction` for displaying emails.
 */
export async function resetPasswordByEmailAction(email: string, newPassword: string) {
  try {
    // This page (SettingsPage.tsx) only renders for it/ceo/governing_council
    // (the middleware role check per URL segment already blocks anyone
    // else from reaching it), but that's the only thing standing in the
    // way today — re-verifying the real caller here too so this action
    // stays safe on its own even if it's ever reused from a page with a
    // different guard.
    const caller = await verifyCaller()
    if (!caller || !isAdminPeer(caller.role)) {
      return { success: false, error: 'Not authorized.' }
    }

    const passwordError = validatePassword(newPassword)
    if (passwordError) return { success: false, error: passwordError }

    const supabaseAdmin = createServiceClient()

    // Supabase's admin listUsers doesn't take an email filter directly in
    // all client versions, so page through and match — bounded by
    // perPage, fine for this system's scale.
    const { data: authUsersData, error: listError } = await listAllAuthUsers(supabaseAdmin)
    if (listError) {
      console.error('Error listing users:', listError)
      return { success: false, error: 'Could not look up users.' }
    }

    const targetEmail = email.trim().toLowerCase()
    const matchedAuthUser = authUsersData.users.find((u: any) => u.email?.toLowerCase() === targetEmail)

    if (!matchedAuthUser) {
      return { success: false, error: 'User with this Email not found. Please check and try again.' }
    }

    const { data: profile } = await supabaseAdmin
      .from('s_realestate_users')
      .select('full_name, role')
      .eq('id', matchedAuthUser.id)
      .maybeSingle()

    // Whoever sets a password can sign in as that person, so this follows
    // the same rules as editing a profile: only accounts the caller may
    // manage, and for Governing Council only people in their own tree.
    // Everyone may reset their own; Company may reset a Company login.
    // No profile means a login that isn't part of this software (Auth is
    // shared with the CRM) - never resettable from here. Every refusal
    // reads like an unknown email, so this can't be used to discover logins.
    const isSelf = matchedAuthUser.id === caller.id
    let allowed = false
    if (profile) {
      const targetRole = profile.role as RealEstateRole
      allowed = isSelf
        || (caller.role === 'ceo' && targetRole === 'ceo')
        || canManageRoleDynamic(caller.role, targetRole, await getSalesRoleOrder(supabaseAdmin))
      if (allowed && !isSelf && caller.role === 'governing_council') {
        allowed = (await getVisibleTreeIds(supabaseAdmin, caller)).includes(matchedAuthUser.id)
      }
    }
    if (!allowed) {
      return { success: false, error: 'User with this Email not found. Please check and try again.' }
    }

    const { error: updateError } = await supabaseAdmin.auth.admin.updateUserById(matchedAuthUser.id, {
      password: newPassword
    })

    if (updateError) {
      console.error('Error updating password:', updateError)
      return { success: false, error: updateError.message }
    }

    // Sign them out everywhere, so whoever knew the old password is out too.
    if (!isSelf) {
      const { error: revokeError } = await supabaseAdmin.rpc('s_revoke_user_sessions', { target: matchedAuthUser.id })
      if (revokeError) console.error('Error revoking sessions after password reset:', revokeError)
    }

    const displayName = profile?.full_name || matchedAuthUser.email
    const displayRole = profile?.role ? String(profile.role).replace('_', ' ') : 'unknown role'

    return {
      success: true,
      message: `Successfully reset password for ${displayName} (${displayRole})`
    }
  } catch (error: any) {
    console.error('Server action error:', error)
    return { success: false, error: error.message || 'An unexpected error occurred' }
  }
}
