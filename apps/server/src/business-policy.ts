import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { Schema } from '@mingle/contracts'
import { type Access, audit, clean, fail, notify, ok, tag } from './core'
import { dayAfter, daysOff } from './holidays'

export const kinds = ['work', 'leave', 'approval'] as const
type Kind = (typeof kinds)[number]
type Version = {
  work: Schema['WorkPolicy']
  leave: Schema['LeavePolicy']
  approval: Schema['ApprovalPolicy']
}
type Publication = Schema['WorkPublish'] | Schema['LeavePublish'] | Schema['ApprovalPublish']
type Stored = Omit<Version[Kind], 'etag'> & { kind: Kind }
type Schedule = Schema['Schedule']

export async function today(ctx: Access) {
  const { rows } = await ctx.db.query<{ date: string }>(
    'SELECT (clock_timestamp() AT TIME ZONE time_zone)::date::text AS date FROM tenants WHERE id=$1',
    [ctx.tenant],
  )
  return rows[0].date
}

export async function activeMembers(ctx: Access, ids: string[]) {
  if (!ids.length) return true
  const result = await ctx.db.query(
    `SELECT m.id FROM members m JOIN accounts a ON a.id=m.account_id AND a.company_id=m.tenant_id
        WHERE m.tenant_id=$1 AND m.id=ANY($2::text[]) AND m.status='active'
          AND a.surface='app' AND NOT a.archived AND a.temporary_until IS NULL`,
    [ctx.tenant, ids],
  )
  return result.rowCount === new Set(ids).size
}

// A later release replaces the ones before it from its own start, also those that were still to begin.
async function applicable<K extends Kind>(
  ctx: Access,
  kind: K,
  memberId: string,
  date: string,
): Promise<Version[K] | null> {
  const { rows } = await ctx.db.query<Version[K]>(
    `SELECT version,release_id AS "releaseId",effective_from::text AS "effectiveFrom",rules
       FROM business_policies p WHERE tenant_id=$1 AND kind=$2 AND effective_from<=$3::date
        AND (cardinality(team_ids)=0 OR EXISTS (
          SELECT 1 FROM team_members tm WHERE tm.tenant_id=p.tenant_id AND tm.member_id=$4 AND tm.team_id=ANY(p.team_ids)))
      ORDER BY (cardinality(team_ids)>0) DESC,version DESC LIMIT 1`,
    [ctx.tenant, kind, date, memberId],
  )
  return rows[0] ? { ...rows[0], etag: tag(rows[0].version) } : null
}

export const workRules = (ctx: Access, memberId: string, date: string) =>
  applicable(ctx, 'work', memberId, date)
export const leaveRules = (ctx: Access, memberId: string, date: string) =>
  applicable(ctx, 'leave', memberId, date)
export const approvalRules = async (ctx: Access) => applicable(ctx, 'approval', ctx.member, await today(ctx))

// A default never grants decision rights. Only the final reviewed route will do that.
async function leaveDefault(
  ctx: Access,
  rules: Schema['ApprovalRules'],
): Promise<Schema['LeaveDefaultRoute'] | undefined> {
  const stages = rules.leaveDefaultStages
  if (stages) {
    const ids = stages.flatMap((s) => s.approverIds)
    if (!ids.includes(ctx.member) && (await activeMembers(ctx, ids))) return { source: 'company', stages }
    // A policy that points at the author or an inactive member requires explicit review.
    return undefined
  }
  if (!rules.enabledModes.includes('sequential')) return undefined
  const { rows } = await ctx.db.query<{ id: string; lead: boolean; hr: boolean }>(
    `WITH own AS (SELECT ARRAY(SELECT team_id FROM team_members WHERE tenant_id=$1 AND member_id=$2) AS teams)
     SELECT m.id, (m.roles->'leadTeamIds') ?| own.teams AS lead,
       ((m.roles->>'hrAll'='true' OR (m.roles->'hrTeamIds') ?| own.teams)
         AND (NOT m.roles ? 'hrPermissions' OR (m.roles->'hrPermissions') ? 'leave')) AS hr
     FROM members m JOIN accounts a ON a.id=m.account_id AND a.company_id=m.tenant_id CROSS JOIN own
     WHERE m.tenant_id=$1 AND m.id<>$2 AND m.status='active'
       AND a.surface='app' AND NOT a.archived AND a.temporary_until IS NULL`,
    [ctx.tenant, ctx.member],
  )
  const leads = rows.filter((r) => r.lead)
  const options = leads.length ? leads : rows.filter((r) => r.hr)
  // Do not choose arbitrarily between leads of different teams or multiple HR staff.
  if (options.length !== 1) return undefined
  return {
    source: leads.length ? 'teamLead' : 'hr',
    stages: [{ mode: 'sequential', approverIds: [options[0].id] }],
  }
}

export async function effectivePolicies(ctx: Access): Promise<Schema['Policies']> {
  const date = await today(ctx)
  const work = await workRules(ctx, ctx.member, date)
  const leave = await leaveRules(ctx, ctx.member, date)
  const approval = await applicable(ctx, 'approval', ctx.member, date)
  const closed = await daysOff(ctx, dayAfter(date, -1), dayAfter(date, 7))
  return {
    work: work && {
      version: work.version,
      enabledModes: work.rules.enabledModes,
      workdays: work.rules.workdays,
      daysOff: [...new Set(closed.map((holiday) => holiday.date))],
      enabledLocations: work.rules.enabledLocations,
      schedules: work.rules.schedules,
    },
    leave: leave && {
      version: leave.version,
      enabledUnits: leave.rules.enabledUnits,
      leaveTypes: leave.rules.leaveTypes.map(({ code, name, usesBalance, paid, evidence }) => ({
        code,
        name,
        usesBalance,
        paid,
        evidence: evidence ?? 'none',
      })),
    },
    approval: approval && {
      version: approval.version,
      enabledModes: approval.rules.enabledModes,
      leaveDefault: await leaveDefault(ctx, approval.rules),
    },
  }
}

export async function policyVersions(ctx: Access): Promise<Schema['AdminOverview']['policyVersions']> {
  const result: Schema['AdminOverview']['policyVersions'] = { work: null, leave: null, approval: null }
  const { rows } = await ctx.db.query<{ kind: Kind; version: number }>(
    'SELECT kind,max(version) AS version FROM business_policies WHERE tenant_id=$1 GROUP BY kind',
    [ctx.tenant],
  )
  for (const { kind, version } of rows) result[kind] = version
  return result
}

/** The newest policy of a target, or the one that applies on a day. */
async function latest(ctx: Access, kind: Kind, teamId?: string, date?: string) {
  if (
    teamId &&
    !(await ctx.db.query('SELECT 1 FROM teams WHERE tenant_id=$1 AND id=$2', [ctx.tenant, teamId])).rowCount
  )
    fail(404, 'NOT_FOUND')
  const { rows } = await ctx.db.query<Version[Kind]>(
    `SELECT version,release_id AS "releaseId",effective_from::text AS "effectiveFrom",rules
       FROM business_policies WHERE tenant_id=$1 AND kind=$2 AND (cardinality(team_ids)=0 OR $3=ANY(team_ids))
        AND ($4::date IS NULL OR effective_from<=$4)
      ORDER BY (cardinality(team_ids)>0) DESC,version DESC LIMIT 1`,
    [ctx.tenant, kind, teamId, date],
  )
  return rows[0]
    ? { ...rows[0], etag: tag(rows[0].version) }
    : { version: 0, etag: tag(0), effectiveFrom: null, rules: null }
}

// Exceptions have a start date but no expiry. Distinct scopes can therefore also collide in the future.
export async function validateMembership(ctx: Access, memberId?: string) {
  const result = await ctx.db.query(
    `SELECT 1 FROM team_members tm JOIN members m ON m.tenant_id=tm.tenant_id AND m.id=tm.member_id
       JOIN business_policies p ON p.tenant_id=tm.tenant_id AND tm.team_id=ANY(p.team_ids)
      WHERE tm.tenant_id=$1 AND ($2::text IS NULL OR tm.member_id=$2) AND m.status='active'
      GROUP BY tm.member_id,p.kind HAVING count(DISTINCT tm.team_id)>1 LIMIT 1`,
    [ctx.tenant, memberId],
  )
  if (result.rowCount) fail(409, 'POLICY_CONFLICT')
}

const minute = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))

// Break times after midnight are relative to the shift start date, not a second shift.
export function scheduleMinutes(schedule: Schedule) {
  const start = minute(schedule.window.start)
  const end = minute(schedule.window.end) + (schedule.window.endsNextDay ? 1440 : 0)
  if (end <= start || end - start > 1440) fail(422, 'INVALID_SCHEDULE')
  const breaks = schedule.breaks
    .map((interval) => {
      const offset = minute(interval.start) < start ? 1440 : 0
      return {
        start: minute(interval.start) + offset,
        end: minute(interval.end) + offset + (interval.endsNextDay ? 1440 : 0),
      }
    })
    .sort((a, b) => a.start - b.start)
  let last = start
  let duration = end - start
  for (const pause of breaks) {
    if (pause.start < last || pause.end <= pause.start || pause.end > end) fail(422, 'INVALID_SCHEDULE')
    duration -= pause.end - pause.start
    last = pause.end
  }
  if (duration <= 0) fail(422, 'INVALID_SCHEDULE')
  return { start, end, breaks, duration }
}

export const overlap = (a: number, b: number, x: number, y: number) =>
  Math.max(0, Math.min(b, y) - Math.max(a, x))

/** How much of a period is planned work: inside the schedule and without its breaks. Leave is counted by this. */
export function scheduledWithin(shift: ReturnType<typeof scheduleMinutes>, from: number, to: number) {
  let minutes = overlap(from, to, shift.start, shift.end)
  for (const pause of shift.breaks) minutes -= overlap(from, to, pause.start, pause.end)
  return minutes
}

function validateWork(rules: Schema['WorkRules']) {
  if (
    rules.enabledModes.length !== rules.schedules.length ||
    rules.enabledModes.some((mode) => !rules.schedules.some((s) => s.mode === mode))
  )
    fail(422, 'INVALID_SCHEDULE')
  for (const schedule of rules.schedules) {
    if (schedule.window.endsNextDay && !rules.allowOvernight) fail(422, 'INVALID_SCHEDULE')
    if (
      schedule.mode === 'flexible' &&
      (!schedule.flexStartFrom || !schedule.flexStartTo || schedule.flexStartFrom > schedule.flexStartTo)
    )
      fail(422, 'INVALID_SCHEDULE')
    // Hours that end the next day would take a morning clock-in for the coming night's.
    if (schedule.autoClockOut && (schedule.mode !== 'fixed' || schedule.window.endsNextDay))
      fail(422, 'INVALID_SCHEDULE')
    const normalized = scheduleMinutes(schedule)
    if (schedule.mode === 'fixed' && normalized.duration !== rules.dailyMinutes) fail(422, 'INVALID_SCHEDULE')
  }
}

function validateLeave(rules: Schema['LeaveRules']) {
  if (new Set(rules.leaveTypes.map((type) => type.code)).size !== rules.leaveTypes.length)
    fail(422, 'INVALID_INPUT')
  for (const type of rules.leaveTypes) {
    clean(type.name)
    if (
      type.usesBalance === (type.grantMode === 'none') ||
      [type.periodGrantMinutes, type.carryLimitMinutes, type.carryValidDays].some(
        (n) => n !== undefined && (!Number.isSafeInteger(n) || n > 2147483647),
      )
    )
      fail(422, 'INVALID_INPUT')
    if (type.periodBasis === 'fiscalYear') {
      const { fiscalStartDay: day, fiscalStartMonth: month } = type
      if (!day || !month || new Date(Date.UTC(2001, month - 1, day)).getUTCDate() !== day)
        fail(422, 'INVALID_INPUT')
    }
  }
}

async function validateApproval(ctx: Access, rules: Schema['ApprovalRules']) {
  const { enabledModes, amountRoutes } = rules
  if (
    !enabledModes.some((mode) => mode === 'sequential' || mode === 'parallel') ||
    enabledModes.includes('amountRoute') !== !!amountRoutes.length
  )
    fail(422, 'INVALID_ROUTE')
  let boundary: number | null = 0
  const members: string[] = []
  for (const stage of rules.leaveDefaultStages ?? []) {
    if (!enabledModes.includes(stage.mode)) fail(422, 'INVALID_ROUTE')
    members.push(...stage.approverIds)
  }
  for (const route of amountRoutes) {
    if (
      !Number.isSafeInteger(route.minKrw) ||
      route.minKrw !== boundary ||
      (route.maxExclusiveKrw !== null &&
        (!Number.isSafeInteger(route.maxExclusiveKrw) || route.maxExclusiveKrw <= route.minKrw))
    )
      fail(422, 'INVALID_ROUTE')
    boundary = route.maxExclusiveKrw
    for (const stage of route.stages) {
      if (!enabledModes.includes(stage.mode)) fail(422, 'INVALID_ROUTE')
      members.push(...stage.approverIds)
    }
  }
  if ((amountRoutes.length && boundary !== null) || !(await activeMembers(ctx, members)))
    fail(422, 'INVALID_ROUTE')
}

async function publishOne(
  ctx: Access,
  kind: Kind,
  policy: Publication,
  expectedTag: string | undefined,
  releaseId: string,
) {
  const { rules, effectiveFrom } = policy
  const targets = 'targetTeamIds' in rules ? rules.targetTeamIds : []
  const reason = clean(policy.reason, 500)
  if (!expectedTag) fail(428, 'PRECONDITION_REQUIRED')
  const localDate = await today(ctx)
  if (effectiveFrom < localDate) fail(409, 'POLICY_CONFLICT')
  for (const target of targets.length ? targets : [undefined]) {
    const current = await latest(ctx, kind, target)
    if (expectedTag !== current.etag) fail(412, 'VERSION_CONFLICT')
    // The same rules again are a change where they call off a release that is still to begin.
    const then = await latest(ctx, kind, target, effectiveFrom)
    if (then.rules && then.version === current.version && isDeepStrictEqual(then.rules, rules))
      fail(409, 'NO_CHANGES')
  }
  if ('schedules' in rules) validateWork(rules)
  else if ('leaveTypes' in rules) validateLeave(rules)
  else await validateApproval(ctx, rules)
  const actor =
    ctx.surface === 'platform'
      ? { kind: 'owner', displayName: '플랫폼 운영자' }
      : {
          kind: 'member',
          membershipId: ctx.member,
          displayName: (
            await ctx.db.query('SELECT display_name FROM members WHERE tenant_id=$1 AND id=$2', [
              ctx.tenant,
              ctx.member,
            ])
          ).rows[0].display_name,
        }
  const {
    rows: [{ version }],
  } = await ctx.db.query<{ version: number }>(
    `INSERT INTO business_policies (tenant_id,kind,version,release_id,effective_from,team_ids,rules,reason,created_by)
     SELECT $1,$2,coalesce(max(version),0)+1,$3,$4,$5,$6,$7,$8
       FROM business_policies WHERE tenant_id=$1 AND kind=$2 RETURNING version`,
    [ctx.tenant, kind, releaseId, effectiveFrom, targets, rules, reason, ctx.member || ctx.auth.account_id],
  )
  if (targets.length) await validateMembership(ctx)
  await ctx.db.query(
    `INSERT INTO changes (tenant_id,category,actor,action,version,effective_from,release_id)
     VALUES ($1,$2,$3,'published',$4,$5,$6)`,
    [ctx.tenant, `${kind}Policy`, actor, version, effectiveFrom, releaseId],
  )
  await audit(ctx, 'published', `${kind}Policy`, releaseId, 'allowed', reason)
  return { version, etag: tag(version), effectiveFrom, rules, releaseId }
}

export async function visiblePolicies(ctx: Access, releaseIds: string[]) {
  const { rows } = await ctx.db.query<{ id: string }>(
    `SELECT DISTINCT release_id AS id FROM business_policies p WHERE tenant_id=$1 AND release_id=ANY($2::text[]) AND
      (cardinality(team_ids)=0 OR EXISTS(SELECT 1 FROM team_members tm WHERE tm.tenant_id=p.tenant_id
        AND tm.member_id=$3 AND tm.team_id=ANY(p.team_ids)))`,
    [ctx.tenant, releaseIds, ctx.member],
  )
  return rows.map(({ id }) => id)
}

async function notifyRelease(ctx: Access, releaseId: string) {
  const { rows } = await ctx.db.query<{ id: string }>(
    `SELECT DISTINCT m.id FROM members m JOIN business_policies p ON p.tenant_id=m.tenant_id
      WHERE m.tenant_id=$1 AND p.release_id=$2 AND m.status='active' AND
        (cardinality(p.team_ids)=0 OR EXISTS(SELECT 1 FROM team_members tm WHERE tm.tenant_id=m.tenant_id
          AND tm.member_id=m.id AND tm.team_id=ANY(p.team_ids)))`,
    [ctx.tenant, releaseId],
  )
  await notify(
    ctx,
    'policy',
    releaseId,
    rows.map((row) => row.id),
  )
}

export function policyKind(collection: string): Kind {
  switch (collection) {
    case 'workPolicies':
      return 'work'
    case 'leavePolicies':
      return 'leave'
    case 'approvalPolicies':
      return 'approval'
    default:
      return fail(404, 'NOT_FOUND')
  }
}

export async function publish(ctx: Access) {
  const releaseId = randomUUID()
  if (ctx.op === 'publishPolicies') {
    const batch = ctx.body as Schema['PublishBatch']
    const result: Record<string, unknown> = { releaseId }
    for (const kind of kinds) {
      const entry = batch[kind]
      if (entry) result[kind] = await publishOne(ctx, kind, entry.policy, entry.expectedTag, releaseId)
    }
    await notifyRelease(ctx, releaseId)
    return ok(result, 201)
  }
  const kind = kindForOperation(ctx.op)
  const result = await publishOne(ctx, kind, ctx.body as Publication, ctx.match, releaseId)
  await notifyRelease(ctx, releaseId)
  return ok(result)
}

const kindForOperation = (op: string): Kind =>
  op.includes('Work') ? 'work' : op.includes('Leave') ? 'leave' : 'approval'
export const getPolicy = (ctx: Access) => latest(ctx, kindForOperation(ctx.op), ctx.query.teamId)

async function versions(ctx: Access, id?: string, kind?: Kind) {
  const { rows } = await ctx.db.query<Stored>(
    `SELECT kind,version,effective_from::text AS "effectiveFrom",rules,release_id AS "releaseId"
       FROM business_policies WHERE tenant_id=$1 AND ($2::text IS NULL OR release_id=$2)
       AND ($3::text IS NULL OR kind=$3) AND ($4::text IS NULL OR $4=ANY(team_ids))
       ORDER BY version DESC,kind`,
    [ctx.tenant, id, kind, ctx.query.teamId],
  )
  return rows.map(({ kind, ...value }) => ({ kind, value: { ...value, etag: tag(value.version) } }))
}

export async function policyRows(ctx: Access, collection: string, id?: string) {
  const result = await versions(ctx, id, policyKind(collection))
  return result.map(({ value }) => ({ id: value.releaseId, etag: value.etag, value }))
}

export async function replayPolicy(ctx: Access, id: string) {
  const result = await versions(ctx, id)
  if (!result.length) fail(404, 'NOT_FOUND')
  if (ctx.op === 'publishPolicies')
    return ok({ releaseId: id, ...Object.fromEntries(result.map((r) => [r.kind, r.value])) }, 201)
  return ok(result.find((r) => r.kind === kindForOperation(ctx.op))?.value ?? fail(404, 'NOT_FOUND'))
}
