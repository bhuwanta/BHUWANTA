// Who sits under whom on the org chart, in one place: the chart itself
// (getHierarchyChildrenAction), the "loaded / total" counter and the path
// down to one person must agree, or that person never appears on screen.

export const UNASSIGNED_NODE_ID = 'unassigned'

/** Roles never drawn under their parent_id. Company, Governing Council and
 * Directors are placed by role and assignment instead (a Director's
 * parent_id is only whoever created the account). IT, Operation Manager and
 * customers aren't on the chart at all: a customer can buy through several
 * sellers, so they have no single place in it. */
export const NOT_UNDER_PARENT = ['ceo', 'governing_council', 'director', 'it', 'operation_manager', 'customer']

export interface TreePerson {
  id: string
  role: string
  parent_id: string | null
}

export interface DirectorLink {
  director_id: string
  gc_id: string
}

/** Returns a lookup of the ids drawn directly beneath a person (or beneath
 * the "Unassigned Directors" box). */
export function treeChildren(people: TreePerson[], links: DirectorLink[]): (id: string) => string[] {
  const roleOf = new Map(people.map((p) => [p.id, p.role]))
  const assigned = new Set(links.map((l) => l.director_id))
  const councilIds = people.filter((p) => p.role === 'governing_council').map((p) => p.id)
  const unassignedIds = people.filter((p) => p.role === 'director' && !assigned.has(p.id)).map((p) => p.id)
  const byParent = new Map<string, string[]>()
  for (const p of people) {
    if (!p.parent_id || NOT_UNDER_PARENT.includes(p.role)) continue
    const siblings = byParent.get(p.parent_id)
    if (siblings) siblings.push(p.id)
    else byParent.set(p.parent_id, [p.id])
  }

  return (id) => {
    if (id === UNASSIGNED_NODE_ID) return unassignedIds
    const own = byParent.get(id) || []
    const role = roleOf.get(id)
    if (role === 'ceo') return [...councilIds, ...(unassignedIds.length > 0 ? [UNASSIGNED_NODE_ID] : []), ...own]
    if (role === 'governing_council') return [...links.filter((l) => l.gc_id === id).map((l) => l.director_id), ...own]
    return own
  }
}

/** Counts `startIds` themselves plus everyone the chart shows beneath them. */
export function countTreePeople(people: TreePerson[], links: DirectorLink[], startIds: string[]): number {
  const childrenOf = treeChildren(people, links)
  const known = new Set(people.map((p) => p.id))
  const seen = new Set<string>()
  const stack = startIds.filter((id) => known.has(id))
  while (stack.length > 0) {
    const id = stack.pop()!
    if (seen.has(id)) continue
    seen.add(id)
    stack.push(...childrenOf(id))
  }
  // The box itself isn't a person.
  seen.delete(UNASSIGNED_NODE_ID)
  return seen.size
}

/** Everyone above `self` as the chart draws it, nearest first, and the ids
 * to open from the top down so `self` is on screen.
 *
 * `above` is the plain parent_id chain, nearest first. From the Director up
 * it is replaced by the chart's own levels: the assigned Governing Council
 * member (`council`, null when unassigned), then the Company (`company`).
 * With `viewerId`, the line stops at the viewer, so nobody sees above
 * themselves. Returns null if the chart has no place for this person, or
 * they aren't in the viewer's line. */
export function lineAbove<T extends { id: string; role: string }>(
  self: T,
  above: T[],
  council: T | null,
  company: T | null,
  viewerId: string | null
): { ancestors: T[]; expandPath: string[] } | null {
  if (['it', 'operation_manager', 'customer'].includes(self.role)) return null
  const line = [self, ...above]
  const at = line.findIndex((p) => NOT_UNDER_PARENT.includes(p.role))
  if (at === -1) return null
  const chain = line.slice(0, at + 1)
  let needsBox = false
  if (chain[at].role === 'director') {
    if (council) chain.push(council)
    else needsBox = true
  }
  const top = chain[chain.length - 1].role
  if (top !== 'ceo' && (top === 'governing_council' || top === 'director') && company) chain.push(company)

  if (viewerId) {
    const viewerAt = chain.findIndex((p) => p.id === viewerId)
    if (viewerAt === -1) return null
    chain.splice(viewerAt + 1)
  }

  const ancestors = chain.slice(1)
  const expandPath = ancestors.map((p) => p.id).reverse()
  if (needsBox && ancestors[ancestors.length - 1]?.role === 'ceo') expandPath.splice(1, 0, UNASSIGNED_NODE_ID)
  return { ancestors, expandPath }
}

/** The ids to draw, given what is open. `line` is one person's path from the
 * top down to them (empty for a normal chart): above that person only the
 * line itself is drawn, never the peers or other teams beside it, while
 * everything open below them shows as usual. The one exception is the top:
 * the Company role can be held by several accounts and the line names just
 * one of them, but the next person down reports to all of them equally, so
 * each is drawn. */
export function visibleTreeIds(roots: Iterable<string>, expanded: Set<string>, childrenOf: (id: string) => string[], line: string[]): Set<string> {
  const nextOnLine = new Map(line.slice(0, -1).map((id, i) => [id, line[i + 1]]))
  const rootIds = [...roots]
  const sharesLine = (id: string) => rootIds.includes(line[0]) && line.length > 1 && childrenOf(id).includes(line[1])
  // Each of those roots continues down the same line.
  for (const id of rootIds) if (sharesLine(id)) nextOnLine.set(id, line[1])
  const visible = new Set<string>()
  const stack = rootIds.filter((id) => line.length === 0 || id === line[0] || sharesLine(id))
  while (stack.length > 0) {
    const id = stack.pop()!
    if (visible.has(id)) continue
    visible.add(id)
    if (!expanded.has(id)) continue
    const next = nextOnLine.get(id)
    stack.push(...childrenOf(id).filter((kid) => next === undefined || kid === next))
  }
  return visible
}
