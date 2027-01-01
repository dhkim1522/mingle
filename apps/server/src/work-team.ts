import type { Schema } from '@mingle/contracts'
import { type Access, audit, type Context, check, emit, fail, page, pageFrom, tag, takeTurns } from './core'
import { type EditorRow, LastEditor } from './last-editor'
import { messageValue } from './work-chat'
import { workCreated, workModified } from './work-history'

type Task = Schema['Task']
type TaskRow = Omit<Task, 'etag' | 'sourceMessageId' | 'updatedBy' | 'updatedAt' | 'doneAt'> & {
  doneAt: Date | null
  sourceMessageId: string | null
  updatedBy: EditorRow['updatedBy']
  updatedAt: EditorRow['updatedAt']
}
type Filters = { projectId?: string | null; assigneeId?: string | null }
type Range = { from: string; to: string }
/** One page of the list: what is left to do first, by due date, then what was finished, the latest first. */
type Listed = { status?: Task['status']; words?: string; limit: number; offset: number }

// How long a finished task stays on the board. The list keeps it.
const onBoard = "interval '14 days'"

export function nonblank(value: string) {
  const result = value.trim()
  if (!result) fail(422, 'INVALID_INPUT')
  return result
}

// The team lock orders changes of its projects, so that two cannot take the same name.
export async function teamAccess(ctx: Context, teamId: string, lockProjects = false) {
  const result = await ctx.db.query(
    `SELECT t.id FROM teams t JOIN team_members tm ON t.tenant_id=tm.tenant_id AND tm.team_id=t.id
      WHERE t.tenant_id=$1 AND t.id=$2 AND tm.member_id=$3
      ${lockProjects ? 'FOR NO KEY UPDATE OF t' : ''} ${ctx.snapshot ? '' : 'FOR SHARE OF tm'}`,
    [ctx.tenant, teamId, ctx.member],
  )
  if (!result.rowCount) fail(404, 'NOT_FOUND')
}

async function validateFilters(
  ctx: Context,
  teamId: string,
  { projectId, assigneeId }: Filters,
  assigning = false,
) {
  if (projectId) {
    // Archiving waits for this, and this for archiving.
    if (assigning)
      await ctx.db.query('SELECT 1 FROM projects WHERE tenant_id=$1 AND id=$2 FOR KEY SHARE', [
        ctx.tenant,
        projectId,
      ])
    const [project] = await projectRows(ctx, teamId, projectId)
    if (!project || (assigning && project.archived)) fail(422, 'INVALID_INPUT')
  }
  if (assigneeId) {
    const result = await ctx.db.query(
      `SELECT 1 FROM team_members tm JOIN members m ON m.tenant_id=tm.tenant_id AND m.id=tm.member_id
        WHERE tm.tenant_id=$1 AND tm.team_id=$2 AND tm.member_id=$3 AND m.status='active'`,
      [ctx.tenant, teamId, assigneeId],
    )
    if (!result.rowCount) fail(422, 'INVALID_INPUT')
  }
}

async function projectRows(ctx: Context, teamId?: string, id?: string, creatorId?: string) {
  // The append-only journal records each rename and archive transition, scoped
  // to this tenant. Keep the project row and task references intact.
  const { rows } = await ctx.db.query<Omit<Schema['Project'], 'etag'>>(
    `SELECT p.id,p.name,p.team_id AS "teamId",coalesce(j.version,1) AS version,coalesce(j.archived,false) AS archived
       FROM projects p
       LEFT JOIN (
         SELECT tenant_id,target_id,(count(*)+1)::int AS version,
           count(*) FILTER(WHERE action='archiveProject') > count(*) FILTER(WHERE action='restoreProject') AS archived
         FROM audit
         WHERE tenant_id=$1 AND target_type='project' AND result='allowed'
           AND action IN ('archiveProject','restoreProject','renameProject')
         GROUP BY tenant_id,target_id
       ) j ON j.tenant_id=p.tenant_id AND j.target_id=p.id
       WHERE p.tenant_id=$1 AND ($2::text IS NULL OR p.team_id=$2) AND ($3::text IS NULL OR p.id=$3)
         AND ($4::text IS NULL OR p.created_by=$4)
       ORDER BY archived,p.name,p.id`,
    [ctx.tenant, teamId, id, creatorId],
  )
  return rows.map((row) => ({ ...row, etag: tag(row.version) }))
}

export async function listProjects(ctx: Context, id?: string) {
  await teamAccess(ctx, ctx.params.id)
  return projectRows(ctx, ctx.params.id, id)
}

async function ownProjects(ctx: Context, teamId: string) {
  // Serialize the uniqueness check with the mutation even for two tabs of the same account.
  await teamAccess(ctx, teamId, true)
  if (!ctx.roles.leadTeamIds.includes(teamId)) fail(403, 'FORBIDDEN')
  return projectRows(ctx, teamId)
}

function projectName(name: string, projects: Schema['Project'][], except?: string) {
  const cleanName = nonblank(name)
  const key = (s: string) => s.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase()
  if (projects.some((p) => p.id !== except && !p.archived && key(p.name) === key(cleanName)))
    fail(409, 'DUPLICATE_PROJECT')
  return cleanName
}

export async function createProject(ctx: Context) {
  const teamId = ctx.params.id
  const projects = await ownProjects(ctx, teamId)
  const name = projectName((ctx.body as Schema['ProjectInput']).name, projects)
  const { rows } = await ctx.db.query<{ id: string }>(
    `INSERT INTO projects (tenant_id,team_id,name,created_by) VALUES ($1,$2,$3,$4) RETURNING id`,
    [ctx.tenant, teamId, name, ctx.member],
  )
  const { id } = rows[0]
  await emit(ctx, 'task.changed', id, 1, { teamId })
  return { id, name, teamId, archived: false, version: 1, etag: tag(1) }
}

export async function getProject(ctx: Context, id = ctx.params.id) {
  const [p] = await projectRows(ctx, undefined, id)
  if (!p) fail(404, 'NOT_FOUND')
  await teamAccess(ctx, p.teamId)
  return p
}
export async function updateProject(ctx: Context) {
  const { teamId, id } = await getProject(ctx)
  const projects = await ownProjects(ctx, teamId)
  const current = projects.find((p) => p.id === id) ?? fail(404, 'NOT_FOUND')
  check(ctx, current.version)
  const input = ctx.body as Schema['ProjectPatch']
  if ('name' in input) {
    const name = projectName(input.name, projects, id)
    if (current.name === name) return current
    await ctx.db.query('UPDATE projects SET name=$3 WHERE tenant_id=$1 AND id=$2', [ctx.tenant, id, name])
    await audit(ctx as Access, 'renameProject', 'project', id)
  } else {
    // Nobody is adding a task to it meanwhile.
    await ctx.db.query('SELECT 1 FROM projects WHERE tenant_id=$1 AND id=$2 FOR UPDATE', [ctx.tenant, id])
    if (current.archived === input.archived) return current
    if (!input.archived) projectName(current.name, projects, id)
    await audit(ctx as Access, input.archived ? 'archiveProject' : 'restoreProject', 'project', id)
  }
  await emit(ctx, 'task.changed', id, current.version + 1, { teamId })
  return getProject(ctx)
}

// Recheck the source against the viewer on every projection, including calendar and command replay.
async function taskRows(
  ctx: Context,
  options: {
    teamId?: string
    id?: string
    filters?: Filters
    range?: Range
    owner?: boolean
    /** Without what was finished too long ago for the board. */
    recent?: boolean
    listed?: Listed
  },
) {
  const { teamId, id, filters, range, owner = false, recent = false, listed } = options
  const { rows } = await ctx.db.query<TaskRow>(
    `SELECT t.id,t.version,t.title,t.description,t.team_id AS "teamId",t.created_by AS "createdBy",
            t.project_id AS "projectId",t.assignee_id AS "assigneeId",t.start_on::text AS "startOn",
            t.due_on::text AS "dueOn",t.status,t.done_at AS "doneAt",trim_scale(t.rank)::text AS rank,m.id AS "sourceMessageId",
            ${LastEditor.projection('t')}
       FROM tasks t
       LEFT JOIN task_sources s ON s.tenant_id=t.tenant_id AND s.task_id=t.id
       LEFT JOIN messages m ON m.tenant_id=s.tenant_id AND m.id=s.message_id AND m.deleted_at IS NULL
          AND ($2::boolean OR EXISTS (SELECT 1 FROM room_members rm WHERE rm.tenant_id=m.tenant_id
               AND rm.member_id=$3 AND rm.room_id=m.room_id AND rm.first_seq<=m.seq))
      WHERE t.tenant_id=$1 AND ($2 OR EXISTS (SELECT 1 FROM team_members tm WHERE tm.tenant_id=t.tenant_id
               AND tm.member_id=$3 AND tm.team_id=t.team_id))
        AND ($4::text IS NULL OR t.team_id=$4) AND ($5::text IS NULL OR t.id=$5)
        AND ($6::text IS NULL OR t.project_id=$6) AND ($7::text IS NULL OR t.assignee_id=$7)
        AND ($8::date IS NULL OR (t.due_on >= $8 AND coalesce(t.start_on,t.due_on) < $9::date))
        AND ($10::text IS NULL OR t.created_by=$10 OR t.assignee_id=$10)
        AND (NOT $11::boolean OR t.status<>'done' OR t.done_at>now()-${onBoard})
        AND ($12::text IS NULL OR t.status=$12)
        AND ($13::text IS NULL OR strpos(lower(t.title||' '||t.description),lower($13))>0)
      ORDER BY ${
        listed
          ? "t.status='done',CASE WHEN t.status<>'done' THEN t.due_on END,t.done_at DESC"
          : "CASE t.status WHEN 'todo' THEN 1 WHEN 'doing' THEN 2 ELSE 3 END,t.rank"
      },t.id LIMIT $14 OFFSET $15`,
    [
      ctx.tenant,
      owner,
      owner ? null : ctx.member,
      teamId,
      id,
      filters?.projectId,
      filters?.assigneeId,
      range?.from,
      range?.to,
      owner ? ctx.query.memberId : null,
      recent,
      listed?.status,
      listed?.words,
      listed?.limit,
      listed?.offset ?? 0,
    ],
  )
  return rows.map(({ sourceMessageId, updatedBy, updatedAt, doneAt, rank, ...row }): Task => {
    const [whole, decimal] = rank.split('.')
    return {
      ...row,
      rank: whole.padStart(20, '0') + (decimal ? `.${decimal}` : ''),
      etag: tag(row.version),
      ...(sourceMessageId ? { sourceMessageId } : {}),
      ...(doneAt ? { doneAt: doneAt.toISOString() } : {}),
      ...LastEditor.fields({ updatedBy, updatedAt }),
    }
  })
}

export async function listTasks(ctx: Context, range?: Range) {
  const teamId = ctx.params.id
  await teamAccess(ctx, teamId)
  await validateFilters(ctx, teamId, ctx.query)
  return taskRows(ctx, { teamId, filters: ctx.query, range })
}

/** For the board, for the list, or for an app from before either, which reads every task. */
export async function taskPage(ctx: Context): Promise<Schema['TaskPage']> {
  const { view, status, q } = ctx.query as { view?: 'board' | 'list'; status?: Task['status']; q?: string }
  if (!view) return page(ctx, await listTasks(ctx))
  const teamId = ctx.params.id
  const filters = ctx.query as Filters
  await teamAccess(ctx, teamId)
  await validateFilters(ctx, teamId, filters)
  if (view === 'list') {
    const words = q?.trim() || undefined
    return pageFrom(ctx, (limit, offset) =>
      taskRows(ctx, { teamId, filters, listed: { status, words, limit, offset } }),
    )
  }
  const { rows } = await ctx.db.query<{ total: number; older: boolean }>(
    `SELECT count(*)::int AS total,coalesce(bool_or(status='done' AND done_at<=now()-${onBoard}),false) AS older
       FROM tasks WHERE tenant_id=$1 AND team_id=$2`,
    [ctx.tenant, teamId],
  )
  return { ...page(ctx, await taskRows(ctx, { teamId, filters, recent: true })), ...rows[0] }
}

export async function getTask(ctx: Context, id = ctx.params.id) {
  return (await taskRows(ctx, { id, owner: ctx.op === 'modifyTenantData' }))[0] ?? fail(404, 'NOT_FOUND')
}

export async function getTaskMessage(ctx: Context) {
  const { rows } = await ctx.db.query(
    `SELECT m.id,m.room_id,m.seq,m.sender_id,m.body,m.created_at,m.file_ids
       FROM tasks t
       JOIN team_members tm ON tm.tenant_id=t.tenant_id AND tm.team_id=t.team_id AND tm.member_id=$3
       JOIN task_sources s ON s.tenant_id=t.tenant_id AND s.task_id=t.id
       JOIN messages m ON m.tenant_id=s.tenant_id AND m.id=s.message_id AND m.deleted_at IS NULL
       JOIN room_members rm ON rm.tenant_id=m.tenant_id AND rm.room_id=m.room_id
           AND rm.member_id=$3 AND rm.first_seq<=m.seq
      WHERE t.tenant_id=$1 AND t.id=$2`,
    [ctx.tenant, ctx.params.id, ctx.member],
  )
  return messageValue(rows[0] ?? fail(404, 'NOT_FOUND'))
}

function checkDates(startOn?: string | null, dueOn?: string | null) {
  if (startOn && (!dueOn || startOn > dueOn)) fail(422, 'INVALID_INPUT')
}

async function verifySource(ctx: Context, teamId: string, input: Schema['TaskCreate']) {
  if (!input.sourceMessageId && !input.confirmedTeamId) return
  if (!input.sourceMessageId || input.confirmedTeamId !== teamId) fail(422, 'INVALID_INPUT')
  const result = await ctx.db.query(
    `SELECT 1 FROM messages m
       JOIN room_members rm ON rm.tenant_id=m.tenant_id AND rm.room_id=m.room_id
      WHERE m.tenant_id=$1 AND m.id=$2 AND rm.member_id=$3 AND rm.first_seq<=m.seq
        AND m.deleted_at IS NULL AND m.kind='text' FOR SHARE OF rm,m`,
    [ctx.tenant, input.sourceMessageId, ctx.member],
  )
  if (!result.rowCount) fail(404, 'NOT_FOUND')
}

// Two cards dropped into one column at the same time take turns, so they never claim the same rank.
// Numeric multiplication produces an exact midpoint even after repeated insertions in a gap.
async function nextRank(
  ctx: Context,
  teamId: string,
  status: Task['status'],
  beforeId?: string | null,
  excludeId?: string,
) {
  await takeTurns(ctx.db, ctx.tenant, [`board:${teamId}:${status}`])
  if (!beforeId) {
    const { rows } = await ctx.db.query<{ rank: string }>(
      `SELECT (coalesce(max(rank),0)+1)::text AS rank FROM tasks
        WHERE tenant_id=$1 AND team_id=$2 AND status=$3 AND id IS DISTINCT FROM $4`,
      [ctx.tenant, teamId, status, excludeId],
    )
    return rows[0].rank
  }
  if (beforeId === excludeId) fail(422, 'INVALID_INPUT')
  const { rows } = await ctx.db.query<{ rank: string }>(
    `SELECT ((anchor.rank+coalesce((SELECT max(t.rank) FROM tasks t WHERE t.tenant_id=anchor.tenant_id
             AND t.team_id=anchor.team_id AND t.status=anchor.status AND t.rank<anchor.rank
             AND t.id IS DISTINCT FROM $5),0))*0.5)::text AS rank
       FROM tasks anchor WHERE tenant_id=$1 AND team_id=$2 AND status=$3 AND id=$4`,
    [ctx.tenant, teamId, status, beforeId, excludeId],
  )
  return rows[0]?.rank ?? fail(422, 'INVALID_INPUT')
}

export async function createTask(ctx: Context) {
  const teamId = ctx.params.id
  const input = ctx.body as Schema['TaskCreate']
  const title = nonblank(input.title)
  checkDates(input.startOn, input.dueOn)
  await teamAccess(ctx, teamId)
  await validateFilters(ctx, teamId, input, true)
  await verifySource(ctx, teamId, input)
  const status = input.status ?? 'todo'
  const rank = await nextRank(ctx, teamId, status)
  const { rows } = await ctx.db.query<{ id: string }>(
    `INSERT INTO tasks (tenant_id,team_id,created_by,title,description,project_id,assignee_id,start_on,due_on,rank,status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [
      ctx.tenant,
      teamId,
      ctx.member,
      title,
      input.description ?? '',
      input.projectId,
      input.assigneeId,
      input.startOn,
      input.dueOn,
      rank,
      status,
    ],
  )
  const id = rows[0].id
  if (input.sourceMessageId) {
    await ctx.db.query('INSERT INTO task_sources (tenant_id,task_id,message_id) VALUES ($1,$2,$3)', [
      ctx.tenant,
      id,
      input.sourceMessageId,
    ])
  }
  await emit(ctx, 'task.changed', id, 1, { teamId }, input.assigneeId)
  const task = await getTask(ctx, id)
  await audit(ctx as Access, 'created', 'tasks', id, 'allowed', undefined, workCreated('task', task))
  return task
}

export async function updateTask(ctx: Context) {
  const { id } = ctx.params
  const input = ctx.body as Schema['TaskPatch']
  const { teamId } = await getTask(ctx)
  if (ctx.op !== 'modifyTenantData') await teamAccess(ctx, teamId)
  // Only those who change the same task wait for each other.
  await ctx.db.query('SELECT 1 FROM tasks WHERE tenant_id=$1 AND id=$2 FOR NO KEY UPDATE', [ctx.tenant, id])
  const current = await getTask(ctx)
  if (
    ctx.op !== 'modifyTenantData' &&
    current.createdBy !== ctx.member &&
    current.assigneeId !== ctx.member &&
    !ctx.roles.leadTeamIds.includes(teamId)
  )
    fail(403, 'FORBIDDEN')
  check(ctx, current.version)
  const next = { ...current, ...input }
  const title = nonblank(next.title)
  checkDates(next.startOn, next.dueOn)
  await validateFilters(ctx, teamId, input, input.projectId !== current.projectId)
  const rank =
    input.beforeTaskId !== undefined || current.status !== next.status
      ? await nextRank(ctx, teamId, next.status, input.beforeTaskId, id)
      : current.rank
  // Moving a card within its column changes the order only, not the task.
  const edited =
    title !== current.title ||
    (['description', 'projectId', 'assigneeId', 'startOn', 'dueOn', 'status'] as const).some(
      (key) => next[key] !== current[key],
    )
  const change = await ctx.db.query(
    `UPDATE tasks SET title=$3,description=$4,project_id=$5,assignee_id=$6,start_on=$7,due_on=$8,
            status=$9,rank=$10,${edited ? LastEditor.save('$12') : LastEditor.keep} WHERE tenant_id=$1 AND id=$2 AND version=$11`,
    [
      ctx.tenant,
      id,
      title,
      next.description,
      next.projectId,
      next.assigneeId,
      next.startOn,
      next.dueOn,
      next.status,
      rank,
      current.version,
      ...(edited ? [LastEditor.id(ctx)] : []),
    ],
  )
  if (!change.rowCount) fail(412, 'VERSION_CONFLICT')
  await emit(
    ctx,
    'task.changed',
    id,
    current.version + 1,
    { teamId },
    current.assigneeId !== next.assigneeId ? next.assigneeId : null,
  )
  const task = await getTask(ctx, id)
  const detail = workModified('task', current, task)
  // The operator's edit is recorded by the platform route, together with its reason.
  if (detail && ctx.op !== 'modifyTenantData')
    await audit(ctx as Access, 'modified', 'tasks', id, 'allowed', undefined, detail)
  return task
}

export async function ownerTeamRows(ctx: Context, collection: string, id?: string) {
  const teamId = ctx.query.teamId
  if (collection === 'projects') {
    const result = await projectRows(ctx, teamId, id, ctx.query.memberId)
    return result.map((value) => ({ id: value.id, etag: value.etag, value }))
  }
  if (collection !== 'tasks') fail(404, 'NOT_FOUND')
  const result = await taskRows(ctx, { owner: true, id, teamId })
  return result.map((value) => ({ id: value.id, etag: value.etag, value }))
}
