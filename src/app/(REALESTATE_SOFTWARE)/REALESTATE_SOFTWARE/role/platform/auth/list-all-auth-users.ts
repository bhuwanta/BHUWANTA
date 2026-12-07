import type { createServiceClient } from '@/lib/supabase/server'

/** Every Supabase login account, not just the first page. listUsers
 * returns at most 1000 per call, so a single call silently drops
 * everyone past the 1000th account (staff + customers) — they'd show
 * with no email on the Users page or be missed by customer search.
 * Same { data: { users }, error } shape as listUsers so call sites
 * swap in directly. */
export async function listAllAuthUsers(supabaseAdmin: ReturnType<typeof createServiceClient>) {
  const PAGE = 1000
  const users: any[] = []
  for (let page = 1; page <= 1000; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: PAGE })
    if (error) return { data: { users }, error }
    const batch = data?.users || []
    users.push(...batch)
    if (batch.length < PAGE) break
  }
  return { data: { users }, error: null }
}
