/** India time helpers. YYYY-MM-DD of the given instant (default now) in IST. */
export function getIstCurrentDateString(d: Date = new Date()): string {
  return new Date(d.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10)
}
