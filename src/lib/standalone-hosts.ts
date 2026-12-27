/** Subdomains that open one single page of this app. Each must also be added in Vercel → Settings → Domains. */
export const STANDALONE_HOSTS: Record<string, string> = {
  'leads.bhuwanta.com': '/lead-form',
  'receipt.bhuwanta.com': '/receipt',
}
