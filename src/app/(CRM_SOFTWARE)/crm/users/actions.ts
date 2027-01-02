'use server'

import { createClient } from '@supabase/supabase-js'
import { sendUserCredentials, sendPasswordResetLink } from '@/lib/resend'
import { requireCrmAction, type CrmStaff } from '@/lib/auth/permissions'

/**
 * The CRM and the Real Estate software share ONE Supabase auth project, and
 * every action below runs with the service-role key. So each one must only
 * ever touch a CRM account (a `profiles` row) — otherwise a CRM admin could
 * reset the password of, disable, or delete a Real Estate account. Only a
 * Super Admin may act on another Super Admin or hand out that role.
 */
async function assertCrmTarget(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabaseAdmin: any,
  caller: CrmStaff,
  match: { id?: string; email?: string }
): Promise<{ id: string; role: string } | { error: string }> {
  let q = supabaseAdmin.from('profiles').select('id, role')
  if (match.id) q = q.eq('id', match.id)
  else if (match.email) q = q.ilike('email', match.email.trim())
  else return { error: 'Not a CRM user.' }
  const { data } = await q.maybeSingle()
  const target = data as { id: string; role: string } | null
  if (!target) return { error: 'Not a CRM user.' }
  if (target.role === 'Super Admin' && !caller.isSuperAdmin) return { error: 'Only a Super Admin can change a Super Admin.' }
  return target
}

export async function addAdminUser(formData: FormData) {
  const caller = await requireCrmAction('users', 'edit')
  const email = formData.get('email') as string
  const role = formData.get('role') as string || 'Admin'
  const name = formData.get('name') as string || ''

  if (!email) {
    return { error: 'Email is required.' }
  }
  if (role === 'Super Admin' && !caller.isSuperAdmin) {
    return { error: 'Only a Super Admin can create a Super Admin.' }
  }

  // Generate a strong random password to fulfill Supabase requirements
  const password = crypto.randomUUID() + crypto.randomUUID();

  // Use the service role key to bypass RLS and create users without signing in
  const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    }
  )

  // The profiles table only allows: 'Admin', 'Super Admin', 'Telecaller'
  const { data, error } = await supabaseAdmin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { role, full_name: name }
  })

  if (error) {
    return { error: error.message }
  }

  // 3. Write the profiles row. Upsert, not update.
  //
  // This used to UPDATE, assuming the on_auth_user_created trigger in
  // supabase/schema.sql had already inserted the row. That trigger is not live
  // — profiles holds a single row against 1,000+ auth users — so the UPDATE
  // matched nothing and the miss was merely logged, leaving CRM users with an
  // auth account and no profiles row.
  //
  // That was harmless while nothing checked membership. Now that `profiles` is
  // what grants CRM access, a missing row means the account cannot log in, so
  // this has to create the row rather than assume something else did.
  let emailSent = false
  if (data?.user) {
    const { error: updateError } = await supabaseAdmin
      .from('profiles')
      .upsert({ id: data.user.id, email, role: role, name: name }, { onConflict: 'id' })

    if (updateError) {
      // Now fatal: without this row the account exists in auth but has no CRM
      // access, which is a confusing half-created user. Roll the auth user back
      // so the admin can correct the input and retry cleanly.
      console.error('Failed to write profiles row, rolling back auth user:', updateError.message)
      await supabaseAdmin.auth.admin.deleteUser(data.user.id)
      return { error: `Could not grant CRM access: ${updateError.message}` }
    }

    // Generate password recovery link so the user can set their own password
    const setPasswordUrl = `${process.env.NEXT_PUBLIC_BASE_URL || 'https://bhuwanta.com'}/crm/update-password`
    const { data: linkData, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
      type: 'recovery',
      email: email,
      options: {
        redirectTo: setPasswordUrl
      }
    })

    if (linkError || !linkData.properties?.action_link) {
      console.error('Failed to generate invite link:', linkError?.message)
      // The account exists; emailSent stays false so the admin is told
    } else {
      // Send the setup email with the invite link
      try {
        const sent = await sendUserCredentials(email, name, role, linkData.properties.action_link)
        emailSent = !!sent && !sent.error
        if (!emailSent) console.error('Invite email was not sent:', sent?.error?.message || 'email is not set up')
      } catch (e) {
        console.error('Invite email was not sent:', e)
      }
    }
  }

  return { success: true, user: data.user, emailSent }
}

export async function listAdminUsers() {
  const caller = await requireCrmAction('users', 'view')
  const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    }
  )

  // Driven by `profiles` — the CRM's own membership table — not by
  // auth.admin.listUsers().
  //
  // Both portals share one Supabase auth project, and every BDCP profile is
  // backed by an auth user, so listUsers() returned all ~1,000 BDCP people
  // alongside the handful of real CRM users. Auth is still read, but only to
  // enrich the accounts `profiles` already names.
  const { data: crmProfiles, error: profilesError } = await supabaseAdmin
    .from('profiles')
    .select('id, email, role, name, created_at')
    .order('created_at', { ascending: true })

  if (profilesError) {
    return { error: profilesError.message }
  }

  // Look each CRM account up by id. listUsers() is paginated (50 per page by default) and this auth
  // project also holds ~1,000 BDCP users, so most CRM users fell outside page 1 and showed
  // "Last Sign In: Never" with no created date.
  const authById = new Map<string, any>()
  await Promise.all((crmProfiles || []).map(async (p) => {
    const { data } = await supabaseAdmin.auth.admin.getUserById(p.id)
    if (data?.user) authById.set(p.id, data.user)
  }))

  return {
    success: true,
    me: caller.id,
    users: (crmProfiles || []).map((p) => {
      const u = authById.get(p.id)
      return {
        id: p.id,
        email: p.email || u?.email,
        // profiles.created_at as the fallback: a profiles row whose auth user
        // is missing is a broken account, but it should still be listed so an
        // admin can see and remove it rather than have it silently disappear.
        created_at: u?.created_at ?? p.created_at ?? '',
        last_sign_in_at: u?.last_sign_in_at,
        is_disabled: u?.user_metadata?.is_disabled || false,
        // profiles.role is the CRM's own record; user_metadata is the copy the
        // middleware reads, so fall back to it rather than assuming 'admin'.
        role: p.role || u?.user_metadata?.role || 'admin',
        name: p.name || u?.user_metadata?.full_name || '',
      }
    }),
  }
}

export async function deleteAdminUser(id: string) {
  const caller = await requireCrmAction('users', 'edit')
  const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
  const target = await assertCrmTarget(supabaseAdmin, caller, { id })
  if ('error' in target) return { error: target.error }
  if (id === caller.id) return { error: 'You cannot delete your own account.' }
  const { error } = await supabaseAdmin.auth.admin.deleteUser(id)
  if (error) return { error: error.message }
  return { success: true }
}

/**
 * Deletes several users (Users → select → Delete). Super Admins and your own account are never deleted in bulk,
 * so a "select all" cannot remove the owners. Leads, calls and recordings stay: the database only clears the link to the person.
 */
export async function deleteAdminUsers(ids: string[]): Promise<{ error: string } | { error?: undefined; deleted: string[]; failed: { id: string; error: string }[] }> {
  let caller: CrmStaff
  try { caller = await requireCrmAction('users', 'edit') } catch { return { error: 'You do not have permission to do this.' } }
  const list = [...new Set(Array.isArray(ids) ? ids : [])]
  if (!list.length) return { error: 'Select at least one user.' }
  if (list.length > 200 || !list.every((id) => /^[0-9a-f-]{36}$/i.test(String(id)))) return { error: 'Something was not right with the selection. Refresh the page and try again.' }

  const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
  const deleted: string[] = [], failed: { id: string; error: string }[] = []
  const remove = async (id: string): Promise<string | null> => {
    if (id === caller.id) return 'This is your own account.'
    const target = await assertCrmTarget(supabaseAdmin, caller, { id })
    if ('error' in target) return target.error
    if (target.role === 'Super Admin') return 'A Super Admin is deleted one at a time, with the bin icon.'
    const { error } = await supabaseAdmin.auth.admin.deleteUser(id)
    return error ? error.message : null
  }
  for (let i = 0; i < list.length; i += 5) {
    await Promise.all(list.slice(i, i + 5).map(async (id) => {
      const error = await remove(id).catch(() => 'Could not be deleted. Please try again.')
      if (error) failed.push({ id, error }); else deleted.push(id)
    }))
  }
  return { deleted, failed }
}

export async function changeAdminPassword(formData: FormData) {
  const caller = await requireCrmAction('users', 'edit')
  const id = formData.get('id') as string
  const password = formData.get('password') as string
  if (!id || !password) return { error: 'ID and new password are required' }

  const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
  if (password.length < 8) return { error: 'Password must be at least 8 characters.' }
  const target = await assertCrmTarget(supabaseAdmin, caller, { id })
  if ('error' in target) return { error: target.error }
  const { error } = await supabaseAdmin.auth.admin.updateUserById(id, { password })
  if (error) return { error: error.message }
  return { success: true }
}

/**
 * One new password for several users (Users → select → Set password). Same rules as changing one, and stricter:
 * Super Admins and your own account are never changed in bulk, so a "select all" cannot lock the owners out.
 */
export async function changeAdminPasswords(ids: string[], password: string): Promise<{ error: string } | { error?: undefined; changed: string[]; failed: { id: string; error: string }[] }> {
  let caller: CrmStaff
  try { caller = await requireCrmAction('users', 'edit') } catch { return { error: 'You do not have permission to do this.' } }
  const list = [...new Set(Array.isArray(ids) ? ids : [])]
  if (!list.length) return { error: 'Select at least one user.' }
  if (list.length > 200 || !list.every((id) => /^[0-9a-f-]{36}$/i.test(String(id)))) return { error: 'Something was not right with the selection. Refresh the page and try again.' }
  if (typeof password !== 'string' || password.length < 8) return { error: 'Password must be at least 8 characters.' }
  if (password.length > 72) return { error: 'Password can be at most 72 characters.' }

  const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
  const changed: string[] = [], failed: { id: string; error: string }[] = []
  const change = async (id: string): Promise<string | null> => {
    if (id === caller.id) return 'This is your own account.'
    const target = await assertCrmTarget(supabaseAdmin, caller, { id })
    if ('error' in target) return target.error
    if (target.role === 'Super Admin') return 'A Super Admin’s password is changed one at a time, with the key icon.'
    const { error } = await supabaseAdmin.auth.admin.updateUserById(id, { password })
    return error ? error.message : null
  }
  for (let i = 0; i < list.length; i += 5) {
    await Promise.all(list.slice(i, i + 5).map(async (id) => {
      const error = await change(id).catch(() => 'Could not be changed. Please try again.')
      if (error) failed.push({ id, error }); else changed.push(id)
    }))
  }
  return { changed, failed }
}

export async function toggleAdminStatus(id: string, disable: boolean) {
  const caller = await requireCrmAction('users', 'edit')
  const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
  const target = await assertCrmTarget(supabaseAdmin, caller, { id })
  if ('error' in target) return { error: target.error }
  if (id === caller.id) return { error: 'You cannot disable your own account.' }
  // The real switch is app_metadata.crm_disabled — the user cannot edit
  // app_metadata, whereas they CAN edit user_metadata, so the old
  // user_metadata.is_disabled flag could be cleared by the disabled user.
  // user_metadata.is_disabled is kept only so the list shows the status.
  const { error } = await supabaseAdmin.auth.admin.updateUserById(id, {
    app_metadata: { crm_disabled: disable },
    user_metadata: { is_disabled: disable }
  })
  if (error) return { error: error.message }
  if (disable) {
    // Sign them out everywhere now, not when their token expires.
    await supabaseAdmin.rpc('s_revoke_user_sessions', { target: id })
  }
  return { success: true }
}

export async function sendPasswordResetEmail(email: string) {
  const caller = await requireCrmAction('users', 'edit')
  if (!email) return { error: 'Email is required' }

  const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )

  const target = await assertCrmTarget(supabaseAdmin, caller, { email })
  if ('error' in target) return { error: target.error }

  const setPasswordUrl = `${process.env.NEXT_PUBLIC_BASE_URL || 'https://bhuwanta.com'}/crm/update-password`
  const { data: linkData, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
    type: 'recovery',
    email: email,
    options: {
      redirectTo: setPasswordUrl
    }
  })

  if (linkError || !linkData?.properties?.action_link) {
    return { error: linkError?.message || 'Failed to generate reset link' }
  }

  const sent = await sendPasswordResetLink(email, linkData.properties.action_link)
  if (!sent || sent.error) return { error: 'The reset email could not be sent. Please try again.' }

  return { success: true }
}

export async function editAdminUser(formData: FormData) {
  const caller = await requireCrmAction('users', 'edit')
  const id = formData.get('id') as string
  const role = formData.get('role') as string
  const name = formData.get('name') as string

  if (!id || !role || !name) return { error: 'ID, role and name are required' }

  const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )

  const target = await assertCrmTarget(supabaseAdmin, caller, { id })
  if ('error' in target) return { error: target.error }
  if (role === 'Super Admin' && !caller.isSuperAdmin) return { error: 'Only a Super Admin can give the Super Admin role.' }

  const { error: authError } = await supabaseAdmin.auth.admin.updateUserById(id, {
    user_metadata: { role, full_name: name }
  })
  if (authError) return { error: authError.message }

  const { error: profileError } = await supabaseAdmin
    .from('profiles')
    .update({ role, name })
    .eq('id', id)
    
  if (profileError) return { error: profileError.message }

  return { success: true }
}

export async function getRoles() {
  await requireCrmAction('users', 'view')
  const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
  const { data, error } = await supabaseAdmin
    .from('roles')
    .select('id, name, own_leads_only')
    .order('created_at', { ascending: true })

  if (error) return { error: error.message, data: null }
  return { data, error: null }
}

/** `ownLeadsOnly`: people with this role see only the leads assigned to them (calling and status included, nothing else). */
export async function addRole(name: string, ownLeadsOnly = false) {
  const caller = await requireCrmAction('users', 'edit')
  const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
  const { data, error } = await supabaseAdmin
    .from('roles')
    .insert({ name, own_leads_only: ownLeadsOnly === true })
    .select()
    .single()

  if (error) return { error: error.message }
  // Such a role is only useful with Leads open. Giving access is the Super Admin's job, as in Modules → Access Control.
  if (ownLeadsOnly === true && caller.isSuperAdmin) {
    const { error: permError } = await supabaseAdmin.from('role_permissions').insert({ role_id: data.id, module_name: 'leads', access_level: 'edit' })
    if (permError) return { error: `The role was added, but Leads could not be opened for it: ${permError.message}. Set it in Modules → Access Control.` }
  }
  return { success: true, data }
}

export async function deleteRole(id: string) {
  const caller = await requireCrmAction('users', 'edit')
  const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
  const { data: roleRow } = await supabaseAdmin.from('roles').select('name').eq('id', id).maybeSingle()
  if ((roleRow as { name?: string } | null)?.name === 'Super Admin') return { error: 'The Super Admin role cannot be deleted.' }
  void caller
  const { error } = await supabaseAdmin
    .from('roles')
    .delete()
    .eq('id', id)

  if (error) return { error: error.message }
  return { success: true }
}

export async function deleteAndReassignRole(roleId: string, oldRoleName: string, fallbackRoleName: string | null) {
  const caller = await requireCrmAction('users', 'edit')
  const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )

  const { data: roleRow } = await supabaseAdmin.from('roles').select('name').eq('id', roleId).maybeSingle()
  if ((roleRow as { name?: string } | null)?.name === 'Super Admin' || oldRoleName === 'Super Admin') {
    return { error: 'The Super Admin role cannot be deleted.' }
  }
  if (fallbackRoleName === 'Super Admin' && !caller.isSuperAdmin) {
    return { error: 'Only a Super Admin can give the Super Admin role.' }
  }

  // If there's a fallback role, reassign users first
  if (fallbackRoleName) {
    // 1. Update profiles table
    const { error: profileError } = await supabaseAdmin
      .from('profiles')
      .update({ role: fallbackRoleName })
      .eq('role', oldRoleName)

    if (profileError) return { error: `Failed to reassign in profiles: ${profileError.message}` }

    // 2. Update auth users metadata
    // We need to fetch all users to update their metadata individually
    const { data: { users }, error: listError } = await supabaseAdmin.auth.admin.listUsers()
    if (listError) return { error: `Failed to list auth users: ${listError.message}` }

    const affectedUsers = users.filter(u => u.user_metadata?.role === oldRoleName)
    
    for (const u of affectedUsers) {
      await supabaseAdmin.auth.admin.updateUserById(u.id, {
        user_metadata: { ...u.user_metadata, role: fallbackRoleName }
      })
    }
  }

  // Delete the role
  const { error: deleteError } = await supabaseAdmin
    .from('roles')
    .delete()
    .eq('id', roleId)

  if (deleteError) return { error: `Failed to delete role: ${deleteError.message}` }
  
  return { success: true }
}
