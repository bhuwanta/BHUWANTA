import Link from 'next/link';

/** Link shown at the bottom of every Settings page. Google Play requires it in the app. */
export function AccountLinks() {
  return (
    <p className="mt-6 text-sm text-[#5a6a82]">
      <Link href="/REALESTATE_SOFTWARE/privacy" className="underline hover:text-[#0f1d33]">Privacy and account deletion</Link>
    </p>
  );
}
