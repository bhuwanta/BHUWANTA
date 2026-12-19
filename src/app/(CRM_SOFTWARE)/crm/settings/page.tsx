import { requireAccess, getCrmStaff } from '@/lib/auth/permissions'
import SettingsClient from './SettingsClient'

export default async function SettingsPage() {
  await requireAccess('settings')
  const staff = await getCrmStaff()
  return <SettingsClient isSuperAdmin={!!staff?.isSuperAdmin} />
}
