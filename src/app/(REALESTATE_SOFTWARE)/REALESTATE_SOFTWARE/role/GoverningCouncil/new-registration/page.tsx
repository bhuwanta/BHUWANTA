import { requireRole } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/auth';
import NewRegistrationPage from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/modules/new-registration/NewRegistrationPage';

export default async function GoverningCouncilNewRegistrationPage() {
  await requireRole('governing_council');
  return <NewRegistrationPage />;
}
