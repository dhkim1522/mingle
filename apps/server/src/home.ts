import type { Schema } from '@mingle/contracts'
import { eligibleDelegate } from './business-documents'
import { dayEvents } from './company-calendar'
import type { Access } from './core'
import { anyGap, homeShifts } from './shift-gaps'

type Home = Schema['Home']
type HomeMail = Schema['HomeMail']

// What the member has to do today, from the records they may already open elsewhere.
// Nothing but mail is cut off here: the screen shows a few rows and the exact number of the rest.
export async function home(ctx: Access): Promise<Home> {
  const { leadTeamIds, hrAll, hrTeamIds, hrPermissions } = ctx.roles
  const staff = (hrAll || !!hrTeamIds.length) && (!hrPermissions || hrPermissions.includes('attendance'))
  // The first query also tells whether anyone's attendance is waiting, so nobody else pays for looking.
  // It opens the member's own mailbox too (openMailbox): row security hides mail until then.
  const {
    rows: [{ today, tomorrow, now, ...attendance }],
  } = await ctx.db.query<{
    today: string
    tomorrow: string
    now: Date
    from: string
    through: string
    to: string
    waiting: boolean
    gaps: boolean
  }>(
    `SELECT day::text AS today,(day+1)::text AS tomorrow,now() AS now,set_config('mingle.mailbox',$2,true),
        (monday-7)::text AS from,(monday-1)::text AS through,monday::text AS to,
        CASE WHEN $3 OR $4 OR is_owner THEN EXISTS (SELECT 1 FROM staff_requests r
          WHERE r.tenant_id=$1 AND r.status='pending' AND r.member_id<>$2) ELSE false END AS waiting,
        CASE WHEN $4 OR is_owner THEN ${anyGap('$1', 'monday-7', 'monday')} ELSE false END AS gaps
       FROM (SELECT (now() AT TIME ZONE t.time_zone)::date AS day,
          date_trunc('week',now() AT TIME ZONE t.time_zone)::date AS monday,m.is_owner
        FROM tenants t JOIN members m ON m.tenant_id=t.id AND m.id=$2 WHERE t.id=$1) t`,
    [ctx.tenant, ctx.member, leadTeamIds.length > 0, staff],
  )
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
    Omit<Home['approvals'][number], 'submittedAt' | 'leaveUnit' | 'leaveStartsAt' | 'leaveEndsAt'> & {
      submittedAt: Date
      leaveUnit: Schema['LeaveUnit'] | null
      leaveStartsAt: Date | null
      leaveEndsAt: Date | null
    }
  >(
    `SELECT a.id,a.kind,a.title,m.display_name AS "authorName",a.amount_krw AS "amountKrw",
            l.unit AS "leaveUnit",l.starts_at AS "leaveStartsAt",l.ends_at AS "leaveEndsAt",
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
  // Unread mail in the member's own inbox, opened by the first query: the newest three and how many there are.
  const mail = await ctx.db.query<Omit<HomeMail, 'at'> & { at: Date; unread: number }>(
    `SELECT e.id,m.from_name AS "fromName",m.subject,e.at,e.unread
       FROM (SELECT id,message_id,at,count(*) OVER ()::int AS unread FROM mail_entries
              WHERE tenant_id=$1 AND member_id=$2 AND folder='inbox' AND read_at IS NULL
              ORDER BY at DESC,id DESC LIMIT 3) e
       JOIN mail_messages m ON m.tenant_id=$1 AND m.id=e.message_id
      ORDER BY e.at DESC,e.id DESC`,
    [ctx.tenant, ctx.member],
  )
  return {
    today,
    ...(await homeShifts(ctx, attendance)),
    serverTime: now.toISOString(),
    tasks: tasks.rows.map(({ projectName, ...task }) => ({
      ...task,
      ...(projectName ? { projectName } : {}),
    })),
    approvals: approvals.rows.map(
      ({ amountKrw, leaveUnit, leaveStartsAt, leaveEndsAt, submittedAt, ...row }) => ({
        ...row,
        ...(amountKrw === null || amountKrw === undefined ? {} : { amountKrw: Number(amountKrw) }),
        ...(leaveUnit && leaveStartsAt && leaveEndsAt
          ? { leaveUnit, leaveStartsAt: leaveStartsAt.toISOString(), leaveEndsAt: leaveEndsAt.toISOString() }
          : {}),
        submittedAt: submittedAt.toISOString(),
      }),
    ),
    events: await dayEvents(ctx, today, tomorrow),
    ...(mail.rows.length
      ? {
          mail: {
            unread: mail.rows[0].unread,
            items: mail.rows.map(({ unread, at, ...row }) => ({ ...row, at: at.toISOString() })),
          },
        }
      : {}),
  }
}
