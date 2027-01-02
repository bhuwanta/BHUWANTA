const format = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { timeZone: 'Asia/Kolkata', month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** When the customer first and last contacted us, in India time. `last` is null when they have not come back since. */
export function leadInteractions(lead: { created_at: string; last_active_at?: string | null }): { first: string; last: string | null } {
  const first = format(lead.created_at)
  const at = lead.last_active_at
  const last = at && new Date(at) > new Date(lead.created_at) ? format(at) : null
  return { first, last: last === first ? null : last }
}
