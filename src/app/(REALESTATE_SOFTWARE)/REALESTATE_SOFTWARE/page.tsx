import { redirect } from 'next/navigation';
import { verifyCaller } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/auth';
import { roleHomePath } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/role-home';

/**
 * Front door of the portal, and where the Android app opens. Someone already
 * signed in goes to their own dashboard; everyone else goes to login. A
 * session still owing its MFA code counts as signed out here (see auth.ts).
 */
export default async function RealEstateSoftwarePage() {
  const caller = await verifyCaller();
  redirect(caller ? roleHomePath(caller.role) : '/REALESTATE_SOFTWARE/login');
}
