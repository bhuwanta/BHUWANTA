import { requireAccess } from '@/lib/auth/permissions'
import UsersClient from './UsersClient'

export const dynamic = 'force-dynamic'

export default async function UsersPage() {
  const access = await requireAccess('users')
  return <UsersClient canEdit={access === 'edit'} />
}
