import PageModuleGuard from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/access/PageModuleGuard';
import { requireRole } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/auth';
import RegistrationsPage from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/modules/registration-status/RegistrationsPage';

export default async function GoverningCouncilRegistrationsPage() {
  const { userId, role } = await requireRole('governing_council');
  return (
    <PageModuleGuard moduleKey="registration_status">
      <RegistrationsPage currentUserRole={role} currentUserId={userId} />
    </PageModuleGuard>
  );
}
