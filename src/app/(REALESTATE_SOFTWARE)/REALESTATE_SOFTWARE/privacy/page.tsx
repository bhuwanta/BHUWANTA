import { AccountDeletionText } from '@/components/legal/AccountDeletionText';
import { BdcpPrivacyText } from '@/components/legal/BdcpPrivacyText';
import { BackButton } from './BackButton';

/**
 * Privacy and account deletion, inside the portal. The Android app shows BDCP
 * only, so it cannot link to the same text on the public website.
 */
export default function PortalPrivacyPage() {
  return (
    <div className="mx-auto max-w-2xl px-4 py-6 md:py-10">
      <BackButton />
      <section className="mt-4 rounded-xl border border-[#e8ecf2] bg-white p-5 text-sm leading-relaxed text-[#5a6a82] shadow-sm sm:p-8">
        <h1 className="mb-3 text-2xl font-bold text-[#0f1d33]">Privacy</h1>
        <BdcpPrivacyText />
      </section>
      <section className="mt-6 space-y-6 rounded-xl border border-[#e8ecf2] bg-white p-5 text-sm leading-relaxed text-[#5a6a82] shadow-sm sm:p-8">
        <h1 className="text-2xl font-bold text-[#0f1d33]">Delete your account</h1>
        <AccountDeletionText />
      </section>
    </div>
  );
}
