import type { Schema } from '@mingle/contracts'
import type { Pool, PoolClient } from 'pg'
import { byBasis, granting, heldPeriodsSql, ledger, type Period, periodFor } from './business-ledger'
import { inCompany } from './company-work'
import { type Access, gate } from './core'
import { reason } from './failure'

type Due = {
  id: string
  date: string
  joined: string | null
  types: Schema['LeaveType'][]
  granted: string[]
  held: Period[]
}

/**
 * Members whose current period has no automatic grant yet, or whose leave follows another basis than the policy.
 * Nobody is given one before joining or after leaving.
 */
async function ungranted(db: PoolClient, tenant: string) {
  const { rows } = await db.query<Due>(
    `SELECT m.id,t.date::text AS date,r.joined_on::text AS joined,chosen.rules->'leaveTypes' AS types,
      ARRAY(SELECT e.leave_type||':'||e.from_date FROM leave_entries e WHERE e.tenant_id=m.tenant_id AND e.member_id=m.id
        AND e.periodic AND NOT EXISTS (SELECT 1 FROM leave_entries back
          WHERE back.tenant_id=e.tenant_id AND back.reversal_of=e.id)) AS granted,
      coalesce((SELECT jsonb_agg(held) FROM (${heldPeriodsSql('m.tenant_id', 'm.id')}) held),'[]') AS held
    FROM members m JOIN accounts a ON a.id=m.account_id
    JOIN (SELECT id,(now() AT TIME ZONE time_zone)::date AS date FROM tenants WHERE state='active') t ON t.id=m.tenant_id
    LEFT JOIN hr_records r ON r.tenant_id=m.tenant_id AND r.member_id=m.id
    CROSS JOIN LATERAL (SELECT p.rules FROM business_policies p WHERE p.tenant_id=m.tenant_id AND p.kind='leave'
      AND p.effective_from<=t.date AND (cardinality(p.team_ids)=0 OR EXISTS (SELECT 1 FROM team_members tm
        WHERE tm.tenant_id=p.tenant_id AND tm.member_id=m.id AND tm.team_id=ANY(p.team_ids)))
      ORDER BY (cardinality(p.team_ids)>0) DESC,p.version DESC LIMIT 1) chosen
    WHERE m.tenant_id=$1 AND m.status='active' AND a.surface='app' AND NOT a.archived
      AND (r.member_id IS NULL OR (r.joined_on<=t.date AND (r.ended_on IS NULL OR r.ended_on>=t.date)))
    ORDER BY m.id`,
    [tenant],
  )
  return rows.flatMap(({ id, date, joined, types, granted, held }) => {
    const open = types.some((type) => {
      if (byBasis(type, date, joined ?? undefined, held)) return true
      if (!granting(type, date, joined ?? undefined)) return false
      return !granted.includes(`${type.code}:${periodFor(type, date, joined ?? undefined).fromDate}`)
    })
    return open ? [id] : []
  })
}

const late = (error: unknown) => console.error('Leave grants postponed', reason(error))

/**
 * Records the automatic grants of periods that began, so what is left of a period does not depend on whether
 * somebody looked at it in time. Each member is a short save of its own next to everybody else's.
 */
export async function grantLeave(pool: Pool) {
  for (const { id: tenant } of (await pool.query<{ id: string }>('SELECT id FROM tenants')).rows) {
    const members = await inCompany(pool, tenant, (db) => ungranted(db, tenant)).catch(late)
    for (const member of members ?? [])
      await inCompany(pool, tenant, async (db) => {
        // Changes of policies, hire dates and roles take the company alone and are waited for.
        await db.query(`SELECT pg_advisory_xact_lock_shared(${gate('$1')})`, [tenant])
        await db.query('SELECT 1 FROM tenants WHERE id=$1 FOR KEY SHARE', [tenant])
        await ledger({ db, tenant } as Access, member, true)
      }).catch(late)
  }
}
