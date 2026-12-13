import type { Access } from './core'
export async function hasHr(ctx: Access, memberId: string) {
  const { rows } = await ctx.db.query(
    `SELECT 1 FROM members m WHERE tenant_id=$1 AND id=$2 AND ($3::boolean OR EXISTS(
      SELECT 1 FROM team_members tm WHERE tm.tenant_id=m.tenant_id AND tm.member_id=m.id AND tm.team_id=ANY($4::text[])
   ))`,
    [
      ctx.tenant,
      memberId,
      ctx.roles.hrAll || (ctx.surface === 'platform' && !!ctx.scope),
      ctx.roles.hrTeamIds,
    ],
  )
  return rows.length > 0
}
