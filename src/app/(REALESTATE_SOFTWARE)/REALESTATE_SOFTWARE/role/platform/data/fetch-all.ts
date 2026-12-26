/** Supabase (PostgREST) returns at most 1000 rows per query, whatever
 * the select asks for — a plain list query silently stops at the
 * 1000th row. This pages through with .range() until a short page, so
 * lists, totals and downline walks stay complete as the data grows.
 * `build` must return a fresh query each call (builders are single-use).
 * Ordered by a unique column as a tiebreak so pages never overlap or skip
 * rows. That is `id` on most tables; pass `uniqueColumn` for a table that
 * has none (e.g. s_director_gc), or the query fails and returns nothing. */
export async function fetchAllRows<T = any>(build: () => any, pageSize = 1000, uniqueColumn = 'id'): Promise<{ data: T[]; error: any }> {
  const rows: T[] = []
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await build().order(uniqueColumn, { ascending: true }).range(from, from + pageSize - 1)
    if (error) return { data: rows, error }
    const batch = (data || []) as T[]
    rows.push(...batch)
    if (batch.length < pageSize) break
  }
  return { data: rows, error: null }
}
