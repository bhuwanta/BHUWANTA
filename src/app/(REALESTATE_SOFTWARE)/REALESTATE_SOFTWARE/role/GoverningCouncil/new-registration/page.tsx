import PageModuleGuard from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/access/PageModuleGuard';
import { requireRole } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/auth';
import NewRegistrationPage from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/modules/new-registration/NewRegistrationPage';

export default async function GoverningCouncilNewRegistrationPage() {
  await requireRole('governing_council');
  return (
    <PageModuleGuard moduleKey="new_registration">
      <NewRegistrationPage />
    </PageModuleGuard>
  );
}
