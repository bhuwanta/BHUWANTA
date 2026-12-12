import PageModuleGuard from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/access/PageModuleGuard';
import { requireRole } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/auth';
import AdminDashboard from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/modules/dashboard/AdminDashboard';

export default async function GoverningCouncilDashboardPage() {
  const { userId, role } = await requireRole('governing_council');
  return (
    <PageModuleGuard moduleKey="dashboard" redirectBase="/REALESTATE_SOFTWARE/role/GoverningCouncil" adminPeer>
      <AdminDashboard currentUserRole={role} currentUserId={userId} />
    </PageModuleGuard>
  );
}
