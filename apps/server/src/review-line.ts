import type { Schema } from '@mingle/contracts'
import { type Company, one } from './core'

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

/**
 * One row with everyone a request can go to, the members in question and the teams between them.
 * The rest of the company is left out, so the size of a company does not slow the screens that ask.
 */
export const lineSql = (members: string) => `SELECT
  (SELECT coalesce(json_agg(p ORDER BY p.name,p.id),'[]') FROM (
    SELECT m.id,m.display_name AS name,m.is_owner AS owner,m.roles,
      m.status='active' AND a.surface='app' AND NOT a.archived AND a.temporary_until IS NULL AS active,
      ARRAY(SELECT tm.team_id FROM team_members tm WHERE tm.tenant_id=m.tenant_id AND tm.member_id=m.id
        ORDER BY tm.is_primary DESC,tm.team_id) AS teams
    FROM members m JOIN accounts a ON a.id=m.account_id
    WHERE m.tenant_id=$1 AND (m.id=ANY(${members}) OR m.is_owner OR m.roles->>'hrAll'='true'
      OR m.roles->'hrTeamIds'<>'[]' OR m.roles->'leadTeamIds'<>'[]')) p) AS people,
  (SELECT coalesce(json_agg(json_build_object('id',id,'name',name,'parentId',parent_id)),'[]')
    FROM teams WHERE tenant_id=$1) AS teams`
export type LineRow = {
  people: ReviewPerson[]
  teams: { id: string; name: string; parentId: string | null }[]
}
export const asLine = ({ people, teams }: LineRow): ReviewLine => ({
  people: new Map(people.map((person) => [person.id, person])),
  teams: new Map(teams.map((team) => [team.id, team])),
})
export const loadLine = async (ctx: Company, members: string[]) =>
  asLine(await one<LineRow>(ctx.db, lineSql('$2::text[]'), [ctx.tenant, members]))

const overlaps = (a: string[] = [], b: string[]) => a.some((id) => b.includes(id))

/** Whether these roles include the attendance of someone in these teams. */
export const inCharge = ({ hrAll, hrTeamIds, hrPermissions }: ReviewPerson['roles'], teams: string[] = []) =>
  (!hrPermissions || hrPermissions.includes('attendance')) && (!!hrAll || overlaps(hrTeamIds, teams))

/** Whoever settles this member's attendance in HR. Nobody settles their own, so the owner stands in for the last one. */
export function attendanceStaff({ people }: ReviewLine, memberId: string): Reviewers {
  const others = [...people.values()].filter((person) => person.active && person.id !== memberId)
  const teams = people.get(memberId)?.teams ?? []
  const staff = others.filter(({ roles }) => inCharge(roles, teams))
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

type Reader = Company & { member: string; roles: ReviewPerson['roles'] }
/** Which of these notices about attendance still lead somewhere for this person. */
export async function visibleCorrections(ctx: Reader, targets: string[]) {
  if (!targets.length) return new Set<string>()
  // A notice about a forgotten record leads to the member's own days.
  const { rows } = await ctx.db.query<{ id: string; memberId: string }>(
    `SELECT id,member_id AS "memberId" FROM staff_requests WHERE tenant_id=$1 AND id=ANY($2::text[])
    UNION ALL SELECT id,member_id FROM staff_shifts WHERE tenant_id=$1 AND id=ANY($2::text[]) AND member_id=$3
    UNION ALL SELECT id,member_id FROM staff_missing_days WHERE tenant_id=$1 AND id=ANY($2::text[]) AND member_id=$3`,
    [ctx.tenant, targets, ctx.member],
  )
  const others = rows.filter((row) => row.memberId !== ctx.member).map((row) => row.memberId)
  const line = others.length ? await loadLine(ctx, others) : undefined
  return new Set(
    rows
      .filter(({ memberId }) => memberId === ctx.member || (line && mayReview(ctx, line, memberId)))
      .map(({ id }) => id),
  )
}

/** HR in charge of the member, or whoever the request goes to in the company as it is now. Never the member. */
export const mayReview = (ctx: Reader, line: ReviewLine, memberId: string) =>
  memberId !== ctx.member &&
  (inCharge(ctx.roles, line.people.get(memberId)?.teams) || includes(reviewers(line, memberId), ctx.member))
