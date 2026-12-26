const EMAIL = 'info@bhuwanta.com'
const MAILTO = `mailto:${EMAIL}?subject=${encodeURIComponent('Delete my Bhuwanta account')}&body=${encodeURIComponent('Please delete my Bhuwanta account.\n\nFull name:\nRegistered phone number:\n')}`

/** Shown on the public account-deletion page and inside the portal. */
export function AccountDeletionText() {
  return (
    <>
      <div>
        <h2 className="text-xl font-bold text-brand-deep mb-3">How to ask</h2>
        <ol className="list-decimal pl-5 space-y-2">
          <li>Email <a href={MAILTO} className="font-semibold text-brand-accent underline">{EMAIL}</a> from the email address on your account.</li>
          <li>Include your full name and registered phone number.</li>
          <li>We confirm the request is really from you, then delete the account.</li>
        </ol>
      </div>

      <div>
        <h2 className="text-xl font-bold text-brand-deep mb-3">What is deleted</h2>
        <p>Your sign-in and your profile details: name, email address, phone number and role.</p>
      </div>

      <div>
        <h2 className="text-xl font-bold text-brand-deep mb-3">What we may keep</h2>
        <p>Records of plot registrations, payments and commissions, where we need them for legal, tax or accounting reasons or to settle a dispute.</p>
      </div>

      <a href={MAILTO} className="flex min-h-12 items-center justify-center rounded-xl bg-brand-deep px-6 py-3 text-center font-semibold text-white">
        Email a deletion request
      </a>
    </>
  )
}
