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

/** For filtering by a list of ids that can grow: the list travels in the
 * request URL, and a few hundred ids make it too long (400 Bad Request).
 * Runs `build` once per slice of ids and joins the rows. */
export async function fetchByIds<T = any>(ids: string[], build: (slice: string[]) => any, uniqueColumn = 'id'): Promise<{ data: T[]; error: any }> {
  const rows: T[] = []
  for (let i = 0; i < ids.length; i += 100) {
    const slice = ids.slice(i, i + 100)
    const { data, error } = await fetchAllRows<T>(() => build(slice), 1000, uniqueColumn)
    if (error) return { data: rows, error }
    rows.push(...data)
  }
  return { data: rows, error: null }
}
