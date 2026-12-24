import type { Schema } from '@mingle/contracts'
import { type Access, change, type Context, emit, empty, fail, tag } from './core'

type Team = Schema['Team']

/** Every organization in display order: each parent is followed by its own branch. */
export async function teams(ctx: Context): Promise<Team[]> {
  // Rows without a position have never been arranged and stay in name order.
  const { rows } = await ctx.db.query<Omit<Team, 'etag'>>(
    `SELECT id,name,parent_id AS "parentId",organization_type AS "organizationType",version FROM teams
 WHERE tenant_id=$1 ORDER BY position NULLS LAST,name,id`,
    [ctx.tenant],
  )
  const children = new Map<string | null, Team[]>()
  for (const row of rows) {
    const branch = children.get(row.parentId) ?? []
    branch.push({ ...row, etag: tag(row.version) })
    children.set(row.parentId, branch)
  }
  const ordered: Team[] = []
  const visit = (parent: string | null) => {
    for (const team of children.get(parent) ?? []) {
      ordered.push(team)
      visit(team.id)
    }
  }
  visit(null)
  return ordered
}

/** Main team first, the others in organization order. */
export function sortMemberTeams(teamIds: string[], order: Map<string, number>) {
  const [main, ...rest] = teamIds
  return main === undefined ? [] : [main, ...rest.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0))]
}
export async function teamRanks(ctx: Context) {
  return new Map((await teams(ctx)).map((team, index) => [team.id, index]))
}

const siblings = (list: Team[], parent: string | null) =>
  list.filter((team) => team.parentId === parent).map((team) => team.id)

async function arrange(ctx: Context, ids: string[]) {
  await ctx.db.query(
    `UPDATE teams SET position=o FROM unnest($2::text[]) WITH ORDINALITY AS u(team,o)
 WHERE tenant_id=$1 AND id=team AND position IS DISTINCT FROM o`,
    [ctx.tenant, ids],
  )
}
/** Puts a new or moved organization last. The others keep the order they are shown in. */
export async function placeLast(ctx: Context, list: Team[], parent: string | null, id: string) {
  await arrange(ctx, [...siblings(list, parent).filter((other) => other !== id), id])
}

// Company writes run one at a time (bind locks the tenant row), so the order read here cannot change
// before it is replaced. An order chosen on an outdated list is refused as a whole.
export async function orderTeams(ctx: Access) {
  const { groups } = ctx.body as Schema['TeamOrder']
  const matches = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => id === b[i])
  if (new Set(groups.map((group) => group.parentId)).size !== groups.length) fail(422, 'INVALID_INPUT')
  for (const { previousTeamIds, teamIds } of groups) {
    const known = new Set(previousTeamIds)
    if (teamIds.length !== known.size || new Set(teamIds).size !== known.size) fail(422, 'INVALID_INPUT')
    if (teamIds.some((id) => !known.has(id))) fail(422, 'INVALID_INPUT')
  }
  const list = await teams(ctx)
  for (const { parentId, previousTeamIds } of groups)
    if (!matches(siblings(list, parentId), previousTeamIds)) fail(412, 'VERSION_CONFLICT')
  const changed = groups.filter((group) => !matches(group.previousTeamIds, group.teamIds))
  if (!changed.length) fail(422, 'NO_CHANGES')
  for (const { teamIds } of changed) await arrange(ctx, teamIds)
  await change(ctx, 'organization', 'updated', null)
  await emit(ctx, 'organization.changed', 'directory', 1, { everyone: true })
  return empty
}
