/** Subdomains that open one single page of this app. Each must also be added in Vercel → Settings → Domains. */
export const STANDALONE_HOSTS: Record<string, string> = {
  'leads.bhuwanta.com': '/lead-form',
  'receipt.bhuwanta.com': '/receipt',
}

/** Subdomains that only lead to a page on the main website. Logins stay on one address, so nobody signs in twice. */
export const REDIRECT_HOSTS: Record<string, string> = {
  'crm.bhuwanta.com': '/crm/login', // someone already signed in goes on to the CRM from there
}
