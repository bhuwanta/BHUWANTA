import { redirect } from 'next/navigation'
import { createClient, createServiceClient } from '@/lib/supabase/server'

export type AccessLevel = 'none' | 'view' | 'edit'

const ALL_MODULES = ['dashboard', 'leads', 'users', 'modules', 'whatsapp', 'meta', 'areas', 'brochures', 'layouts', 'projects', 'reports', 'receipts', 'recordings', 'bulk_sender', 'settings']

export interface CrmStaff {
  id: string
  email: string
  role: string
  isSuperAdmin: boolean
  /** Their row in `roles`, for role permissions */
  roleId: string | null
  /** The role is limited to the leads assigned to the person (Users → Add Role, Modules → Access Control) */
  ownLeadsOnly: boolean
}

/** Pages that show or send to every lead. A role limited to its own leads never opens them, whatever is ticked.
 *  Not here: Reports counts only their leads, and Meta shows only the Facebook accounts they connected (src/lib/meta-owner.ts). */
const NOT_FOR_OWN_LEADS_ONLY = ['bulk_sender', 'modules', 'users']

/**
 * The signed-in CRM staff member, or null.
 *
 * Security notes — every one of these was a live hole:
 * - Uses getUser(), which asks Supabase Auth to verify the token. getSession()
 *   only decodes the cookie, so a hand-made cookie passed as "signed in".
 * - The role comes ONLY from `profiles` (read with the service client).
 *   user_metadata is writable by the user themself (auth.updateUser), so it is
 *   never trusted for role or for the disabled flag.
 * - The CRM and the Real Estate software share one auth project: having an
 *   auth account is not CRM membership — a `profiles` row is.
 */
export async function getCrmStaff(): Promise<CrmStaff | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  if (user.app_metadata?.crm_disabled === true) return null

  const admin = createServiceClient()
  const { data: profile } = await admin.from('profiles').select('role, email').eq('id', user.id).maybeSingle()
  if (!profile) return null

  const isSuperAdmin = profile.role === 'Super Admin'
  const { data: role } = isSuperAdmin || !profile.role ? { data: null }
    : await admin.from('roles').select('id, own_leads_only').eq('name', profile.role).maybeSingle()

  return {
    id: user.id,
    email: user.email || profile.email || '',
    role: profile.role || '',
    isSuperAdmin,
    roleId: role?.id ?? null,
    // Unknown means limited, the same as crm_sees_all_leads() in the database
    ownLeadsOnly: !isSuperAdmin && role?.own_leads_only !== false,
  }
}

async function permissionMapFor(staff: CrmStaff): Promise<Record<string, AccessLevel>> {
  const map: Record<string, AccessLevel> = {}
  if (staff.isSuperAdmin) {
    ALL_MODULES.forEach(m => { map[m] = 'edit' })
    return map
  }

  const admin = createServiceClient()
  const { data: userPerms } = await admin
    .from('user_permissions')
    .select('module_name, access_level')
    .eq('user_id', staff.id)

  let rolePerms: { module_name: string; access_level: string }[] = []
  if (staff.roleId) {
    const { data } = await admin
      .from('role_permissions')
      .select('module_name, access_level')
      .eq('role_id', staff.roleId)
    rolePerms = data || []
  }

  ALL_MODULES.forEach(mod => {
    const userOverride = (userPerms || []).find((p: { module_name: string }) => p.module_name === mod)
    const rolePerm = rolePerms.find(p => p.module_name === mod)
    map[mod] = ((userOverride?.access_level ?? rolePerm?.access_level) as AccessLevel) || 'none'
  })
  if (staff.ownLeadsOnly) {
    NOT_FOR_OWN_LEADS_ONLY.forEach(m => { map[m] = 'none' })
    // Edit opens the Recordings page, which lists everyone's calls
    if (map.recordings === 'edit') map.recordings = 'view'
  }
  return map
}

export async function checkAccess(moduleName: string): Promise<AccessLevel> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/crm/login')

  const staff = await getCrmStaff()
  if (!staff) return 'none'
  const map = await permissionMapFor(staff)
  return map[moduleName] || (staff.isSuperAdmin ? 'edit' : 'none')
}

export async function requireAccess(moduleName: string, requiredLevel: 'view' | 'edit' = 'view') {
  const access = await checkAccess(moduleName)

  if (access === 'none') {
    redirect('/crm/unauthorized') // or dashboard
  }

  if (requiredLevel === 'edit' && access !== 'edit') {
    redirect('/crm/unauthorized')
  }

  return access
}

export async function getEffectivePermissions(): Promise<Record<string, AccessLevel>> {
  const staff = await getCrmStaff()
  if (!staff) return {}
  return permissionMapFor(staff)
}

/**
 * Guard for CRM server actions and API routes. Server actions are public HTTP
 * endpoints — anyone who reads the page's JavaScript can call them — so each
 * one must check the caller itself; hiding a button is not a check.
 *
 * - No module: any active CRM staff member.
 * - Module + level: that module's access from user/role permissions.
 * - 'super_admin': Super Admin only.
 *
 * Throws on refusal, so the action stops before touching anything.
 */
export async function requireCrmAction(
  moduleName?: string | 'super_admin',
  level: 'view' | 'edit' = 'view'
): Promise<CrmStaff> {
  const staff = await getCrmStaff()
  if (!staff) throw new Error('Not authorized.')
  if (!moduleName) return staff
  if (moduleName === 'super_admin') {
    if (!staff.isSuperAdmin) throw new Error('Not authorized.')
    return staff
  }
  const access = (await permissionMapFor(staff))[moduleName] || 'none'
  if (access === 'none' || (level === 'edit' && access !== 'edit')) throw new Error('Not authorized.')
  return staff
}
