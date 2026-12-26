import { Metadata } from 'next'
import Link from 'next/link'
import { AccountDeletionText } from '@/components/legal/AccountDeletionText'
import { generatePageMetadata } from '@/lib/seo'

export async function generateMetadata(): Promise<Metadata> {
  return generatePageMetadata('account-deletion', 'Request Account Deletion', 'How to ask Bhuwanta Developers to delete your Bhuwanta account and the personal data linked to it.')
}

/** Google Play needs a public link where app users can ask for account deletion. */
export default function AccountDeletionPage() {
  return (
    <main className="min-h-screen bg-brand-paper pt-32 pb-20">
      <div className="max-w-2xl mx-auto px-4">
        <h1 className="text-3xl sm:text-4xl font-bold text-brand-deep mb-4">Delete your Bhuwanta account</h1>
        <p className="text-brand-muted leading-relaxed mb-8">
          This applies to accounts used in the Bhuwanta portal and Android app, run by Bhuwanta Developers.
        </p>

        <section className="bg-white rounded-3xl p-6 sm:p-10 border border-brand-border shadow-sm space-y-8 text-brand-muted leading-relaxed">
          <AccountDeletionText />
        </section>

        <p className="mt-6 text-sm text-brand-muted">
          See also our <Link href="/policies#privacy" className="underline">Privacy Policy</Link>.
        </p>
      </div>
    </main>
  )
}
