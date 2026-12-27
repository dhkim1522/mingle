import type { Schema } from '@mingle/contracts'
import type { Company } from './core'

export type ReviewPerson = {
  id: string
  name: string
  owner: boolean
  /** Signed in at least once and still working here, so a request can reach them. */
  active: boolean
  roles: Partial<Schema['Roles']>
  /** The main team first. */
  teams: string[]
}
export type ReviewLine = {
  people: Map<string, ReviewPerson>
  teams: Map<string, { name: string; parentId: string | null }>
}
export type Reviewers = { role: Schema['ShiftReviewer']['role']; people: ReviewPerson[] }

export async function loadLine(ctx: Company): Promise<ReviewLine> {
  const people = await ctx.db.query<ReviewPerson>(
    `SELECT m.id,m.display_name AS name,m.is_owner AS owner,m.roles,
      m.status='active' AND a.surface='app' AND NOT a.archived AND a.temporary_until IS NULL AS active,
      ARRAY(SELECT tm.team_id FROM team_members tm WHERE tm.tenant_id=m.tenant_id AND tm.member_id=m.id
        ORDER BY tm.is_primary DESC,tm.team_id) AS teams
    FROM members m JOIN accounts a ON a.id=m.account_id WHERE m.tenant_id=$1 ORDER BY m.display_name,m.id`,
    [ctx.tenant],
  )
  const teams = await ctx.db.query<{ id: string; name: string; parentId: string | null }>(
    'SELECT id,name,parent_id AS "parentId" FROM teams WHERE tenant_id=$1',
    [ctx.tenant],
  )
  return {
    people: new Map(people.rows.map((person) => [person.id, person])),
    teams: new Map(teams.rows.map((team) => [team.id, team])),
  }
}

const overlaps = (a: string[] = [], b: string[]) => a.some((id) => b.includes(id))

/** Whoever settles this member's attendance in HR. Nobody settles their own, so the owner stands in for the last one. */
export function attendanceStaff({ people }: ReviewLine, memberId: string): Reviewers {
  const others = [...people.values()].filter((person) => person.active && person.id !== memberId)
  const teams = people.get(memberId)?.teams ?? []
  const staff = others.filter(
    ({ roles }) =>
      (!roles.hrPermissions || roles.hrPermissions.includes('attendance')) &&
      (roles.hrAll || overlaps(roles.hrTeamIds, teams)),
  )
  return staff.length
    ? { role: 'hr', people: staff }
    : { role: 'owner', people: others.filter((person) => person.owner) }
}

/** The lead of the member's team, else of the nearest team above that has one, else HR. */
export function reviewers(line: ReviewLine, memberId: string): Reviewers {
  const others = [...line.people.values()].filter((person) => person.active && person.id !== memberId)
  let level = line.people.get(memberId)?.teams ?? []
  // Each step goes one level up, so the number of teams bounds the walk.
  for (let step = 0; step <= line.teams.size && level.length; step++) {
    const leads = others.filter(({ roles }) => overlaps(roles.leadTeamIds, level))
    if (leads.length) return { role: 'lead', people: leads }
    level = [...new Set(level.flatMap((id) => line.teams.get(id)?.parentId ?? []))]
  }
  return attendanceStaff(line, memberId)
}

export const includes = ({ people }: Reviewers, memberId: string) =>
  people.some((person) => person.id === memberId)
export const teamName = (line: ReviewLine, memberId: string) =>
  line.teams.get(line.people.get(memberId)?.teams[0] ?? '')?.name
