import type { Schema } from '@mingle/contracts'
import { eligibleDelegate } from './business-documents'
import { dayEvents } from './company-calendar'
import type { Access } from './core'
import { gapSummary } from './shift-gaps'
import { myReviews } from './staff-hours'

type Home = Schema['Home']

// What the member has to do today, from the records they may already open elsewhere.
// Nothing is cut off here: the screen shows a few rows and the exact number of the rest.
export async function home(ctx: Access): Promise<Home> {
  const day = await ctx.db.query<{ today: string; tomorrow: string; now: Date }>(
    `SELECT day::text AS today,(day+1)::text AS tomorrow,now() AS now
       FROM (SELECT (now() AT TIME ZONE time_zone)::date AS day FROM tenants WHERE id=$1) t`,
    [ctx.tenant],
  )
  const { today, tomorrow, now } = day.rows[0]
  const tasks = await ctx.db.query<Home['tasks'][number]>(
    `SELECT t.id,t.team_id AS "teamId",t.title,p.name AS "projectName",t.due_on::text AS "dueOn"
       FROM tasks t
       JOIN team_members tm ON tm.tenant_id=t.tenant_id AND tm.team_id=t.team_id AND tm.member_id=$2
       LEFT JOIN projects p ON p.tenant_id=t.tenant_id AND p.id=t.project_id
      WHERE t.tenant_id=$1 AND t.assignee_id=$2 AND t.status<>'done' AND t.due_on<=$3::date
      ORDER BY t.due_on,t.rank,t.id`,
    [ctx.tenant, ctx.member, today],
  )
  // The same documents as the approval inbox, longest wait first.
  const approvals = await ctx.db.query<
    Omit<Home['approvals'][number], 'submittedAt' | 'leaveStartsAt' | 'leaveEndsAt'> & {
      submittedAt: Date
      leaveStartsAt: Date | null
      leaveEndsAt: Date | null
    }
  >(
    `SELECT a.id,a.kind,a.title,m.display_name AS "authorName",a.amount_krw AS "amountKrw",
            l.starts_at AS "leaveStartsAt",l.ends_at AS "leaveEndsAt",
            COALESCE(a.submitted_at,a.updated_at) AS "submittedAt"
       FROM approvals a
       JOIN members m ON m.tenant_id=a.tenant_id AND m.id=a.author_id
       LEFT JOIN leave_requests l ON l.tenant_id=a.tenant_id AND l.approval_id=a.id
      WHERE a.tenant_id=$1 AND a.state='pending' AND a.id IN (
        SELECT s.approval_id FROM approval_steps s
         WHERE s.tenant_id=$1 AND s.state='active' AND s.approver_id=$2
        UNION
        SELECT s.approval_id FROM delegations d
          JOIN approval_steps s ON s.tenant_id=d.tenant_id AND s.approver_id=d.grantor_id AND s.state='active'
          JOIN approvals a ON a.tenant_id=s.tenant_id AND a.id=s.approval_id
         WHERE d.tenant_id=$1 AND d.delegate_id=$2 AND ${eligibleDelegate})
      ORDER BY "submittedAt",a.id`,
    [ctx.tenant, ctx.member],
  )
  const gaps = await gapSummary(ctx)
  return {
    today,
    ...(gaps ? { shiftGaps: gaps } : {}),
    shiftReviews: await myReviews(ctx),
    serverTime: now.toISOString(),
    tasks: tasks.rows.map(({ projectName, ...task }) => ({
      ...task,
      ...(projectName ? { projectName } : {}),
    })),
    approvals: approvals.rows.map(({ amountKrw, leaveStartsAt, leaveEndsAt, submittedAt, ...row }) => ({
      ...row,
      ...(amountKrw === null || amountKrw === undefined ? {} : { amountKrw: Number(amountKrw) }),
      ...(leaveStartsAt && leaveEndsAt
        ? { leaveStartsAt: leaveStartsAt.toISOString(), leaveEndsAt: leaveEndsAt.toISOString() }
        : {}),
      submittedAt: submittedAt.toISOString(),
    })),
    events: await dayEvents(ctx, today, tomorrow),
  }
}
