import { type Context, fail } from './core'

// SQL fragments bind $1 to the authenticated tenant and e to company_events.
// Resolve all current memberships once per request, including secondary teams.
// UNION also terminates if an old organization tree contains a cycle.
export function eventVisibleTo(viewer: '$3' | '$5' | 'p.member_id') {
  return `(e.created_by=${viewer} OR EXISTS (
    SELECT 1 FROM company_event_audiences a
    WHERE a.tenant_id=$1 AND a.event_id=e.id AND a.team_id=ANY(ARRAY(
      WITH RECURSIVE memberships(id) AS (
        SELECT team_id FROM team_members WHERE tenant_id=$1 AND member_id=${viewer}
        UNION
        SELECT t.parent_id FROM teams t JOIN memberships m ON m.id=t.id
        WHERE t.tenant_id=$1 AND t.parent_id IS NOT NULL
      )
      SELECT id FROM memberships
    ))
  ))`
}

export class EventAudience {
  private constructor(private readonly teamIds: readonly string[]) {}

  static async select(ctx: Context, teamIds: string[]) {
    if (!teamIds.length || teamIds.length > 500) fail(422, 'INVALID_INPUT')
    const teams = await ctx.db.query(
      'SELECT id FROM teams WHERE tenant_id=$1 AND id=ANY($2::text[]) FOR KEY SHARE',
      [ctx.tenant, teamIds],
    )
    if (teams.rowCount !== teamIds.length) fail(422, 'INVALID_INPUT')
    return new EventAudience(teamIds)
  }

  static readonly projection = `ARRAY(
    SELECT a.team_id FROM company_event_audiences a
    WHERE a.tenant_id=e.tenant_id AND a.event_id=e.id ORDER BY a.team_id
  ) AS "audienceTeamIds"`

  // Called under the event lock, inside the same transaction as the version change.
  async save(ctx: Context, eventId: string) {
    await ctx.db.query(
      `WITH removed AS (
         DELETE FROM company_event_audiences
         WHERE tenant_id=$1 AND event_id=$2 AND team_id<>ALL($3::text[])
       )
       INSERT INTO company_event_audiences(tenant_id,event_id,team_id)
       SELECT $1,$2,unnest($3::text[]) ON CONFLICT DO NOTHING`,
      [ctx.tenant, eventId, this.teamIds],
    )
  }
}
