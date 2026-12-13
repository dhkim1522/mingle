import { type Access, fail } from './core'
import { hasHr } from './scope'

export async function requireHr(ctx: Access, memberId: string) {
  if (!(await hasHr(ctx, memberId))) fail(403, 'FORBIDDEN')
}

// A single lookup keeps bulk lists proportional to the number of rows, without
// loading records outside a team-limited HR manager's current assignment.
export async function visibleIds(ctx: Access): Promise<string[] | null> {
  if (ctx.roles.hrAll || (ctx.surface === 'platform' && ctx.scope)) return null
  const { rows } = await ctx.db.query<{ member_id: string }>(
    'SELECT DISTINCT member_id FROM team_members WHERE tenant_id=$1 AND team_id=ANY($2::text[])',
    [ctx.tenant, ctx.roles.hrTeamIds],
  )
  return rows.map((r) => r.member_id)
}

export function actor(ctx: Access) {
  if (ctx.surface === 'platform') {
    if (!ctx.scope || !ctx.auth.account_id) fail(403, 'FORBIDDEN')
    return { type: 'owner', id: ctx.auth.account_id }
  }
  return { type: 'member', id: ctx.member }
}
