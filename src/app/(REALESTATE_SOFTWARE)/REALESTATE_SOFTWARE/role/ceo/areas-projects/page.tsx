import PageModuleGuard from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/access/PageModuleGuard';
import { requireRole } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/auth';
import AreasProjectsPage from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/modules/areas-projects/AreasProjectsPage';

export default async function CEOAreasProjectsPage() {
  await requireRole('ceo');
  return (
    <PageModuleGuard moduleKey="areas_projects">
      <AreasProjectsPage canManage />
    </PageModuleGuard>
  );
}
