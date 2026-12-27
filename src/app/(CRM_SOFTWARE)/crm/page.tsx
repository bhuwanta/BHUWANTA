import { redirect } from 'next/navigation'
import { getEffectivePermissions } from '@/lib/auth/permissions'
import { homePath } from '@/components/dashboard/nav-items'
import DashboardClient from './DashboardClient'

export const dynamic = 'force-dynamic'

export default async function DashboardPage() {
  // Everyone lands on /crm after login. Without Dashboard access, open the first page they do have.
  const home = homePath(await getEffectivePermissions())
  if (home !== '/crm') redirect(home)
  return <DashboardClient />
}
