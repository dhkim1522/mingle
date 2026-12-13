import type { Schema } from '@mingle/contracts'
import { type Access, tag } from './core'
export async function invitations(ctx: Access, id?: string): Promise<Schema['Invitation'][]> {
  const { rows } = await ctx.db.query(
    `SELECT id,version,email,team_ids AS "teamIds",roles,expires_at AS "expiresAt",
   CASE WHEN status='pending' AND expires_at<=clock_timestamp() THEN 'expired' ELSE status END AS status
   FROM invitations WHERE tenant_id=$1 AND ($2::text IS NULL OR id=$2) ORDER BY expires_at DESC,id`,
    [ctx.tenant, id],
  )
  return rows.map((row) => ({ ...row, etag: tag(row.version) }))
}
