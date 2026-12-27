import { redirect } from 'next/navigation';
import { verifyCaller } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/auth';
import { checkHierarchyModuleStatusAction } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/modules/hierarchy/actions';
import HierarchyPageClient from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/modules/hierarchy/HierarchyPageClient';

export default async function HierarchyPage({
  searchParams,
}: {
  // ?focus=<userId> opens the same graph expanded down to one person,
  // linked from User Management's actions column. No new route, so the
  // URL segment middleware.ts pins ('hierarchy') is untouched.
  searchParams: Promise<{ focus?: string }>;
}) {
  const { focus } = await searchParams;
  // Not requireRole/requireAnyRole: this page's audience isn't a fixed
  // role list any more. IT always has it; every other role (the
  // Operation Manager included) is opt-in through the "Visualize Hierarchy" module
  // (S_modules, IT-configurable on the Modules page), so the allowed set
  // is only knowable at request time. The same rule is enforced again
  // inside getHierarchyChildrenAction — this guard just avoids rendering
  // an empty shell to someone who'd be refused on every data call.
  const caller = await verifyCaller();
  if (!caller) redirect('/REALESTATE_SOFTWARE/login');

  if (caller.role !== 'it') {
    const moduleStatus = await checkHierarchyModuleStatusAction(caller.role);
    if (!moduleStatus.isEnabled) redirect('/REALESTATE_SOFTWARE/login');
  }

  // Someone else's row: just who they report to. Your own: your whole team.
  return <HierarchyPageClient focusUserId={focus} lineOnly={Boolean(focus) && focus !== caller.id} />;
}
