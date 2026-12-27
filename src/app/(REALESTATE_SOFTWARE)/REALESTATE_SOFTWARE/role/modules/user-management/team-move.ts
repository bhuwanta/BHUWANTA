// Switching someone off when people report to them: who reports to them,
// and who may take each of those people over. Shared by the server action
// that enforces it and the popup that offers the choices.

export interface TeamPerson {
  id: string
  full_name: string
  bhuwanta_id: string | null
  role: string
  /** Position in the sales order, Director first. null outside it. */
  rank: number | null
}

export interface TeamMember extends TeamPerson {
  is_active: boolean
  /** Staff below them, who move along with them. */
  teamSize: number
}

export interface TeamToMove {
  members: TeamMember[]
  /** Every active person who could take somebody over. */
  candidates: TeamPerson[]
  /** Who the person being switched off reports to, offered first. */
  managerId: string | null
}

/** A Director answers to a Governing Council member; everyone else in
 * sales answers to somebody above them in the sales order. Because a
 * manager always outranks their team, moves made under this rule can never
 * form a loop. */
export function canTakeOver(candidate: Pick<TeamPerson, 'role' | 'rank'>, member: Pick<TeamPerson, 'role' | 'rank'>): boolean {
  if (member.role === 'director') return candidate.role === 'governing_council'
  return candidate.rank !== null && member.rank !== null && candidate.rank < member.rank
}
