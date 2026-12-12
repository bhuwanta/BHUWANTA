import { redirect } from 'next/navigation';
import { BrandLockup } from '@/components/layout/BrandLockup';
import { getMyMfaStatusAction } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/auth/mfa-actions';
import MfaScreen from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/ui/mfa/MfaScreen';

// Second step of signing in. Not under /role/, so the proxy's MFA gate does
// not redirect it back to itself: a password-only session may reach this page.
export default async function MfaPage() {
  const status = await getMyMfaStatusAction();
  if (!status.success) redirect('/REALESTATE_SOFTWARE/login');
  if (status.satisfied) redirect(status.homePath);

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-[#f7f8fa] px-4 py-16">
      <div className="flex justify-center mb-6"><BrandLockup priority /></div>
      <MfaScreen requirement={status.requirement === 'enroll' ? 'enroll' : 'verify'} />
    </div>
  );
}
