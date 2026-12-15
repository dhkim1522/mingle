import type { Schema } from '@mingle/contracts'
import { type Access, change, check, clean, empty, fail, ok, page, tag } from './core'

// Groups only label people. Unlike teams they never grant roles, calendars,
// task boards or HR scope, so nothing else in the server reads them.
type Group = Schema['MemberGroup']

export async function groups(ctx: Access, visible = false, id?: string): Promise<Group[]> {
  // Admins see every non-departed member; colleagues see only those who can
  // already appear in the address book (active and past the first login).
  const { rows } = await ctx.db.query(
    `SELECT g.id,g.name,g.description,g.version,
       ARRAY(SELECT gm.member_id FROM group_members gm JOIN members m ON m.tenant_id=gm.tenant_id AND m.id=gm.member_id
         JOIN accounts a ON a.id=m.account_id
         WHERE gm.tenant_id=g.tenant_id AND gm.group_id=g.id
           AND (CASE WHEN $3 THEN m.status='active' AND a.temporary_until IS NULL ELSE m.status<>'departed' END)
         ORDER BY m.display_name,m.id) AS "memberIds",
       g.leader_id AS "leaderId"
     FROM member_groups g WHERE g.tenant_id=$1 AND ($2::text IS NULL OR g.id=$2)
     ORDER BY lower(g.name),g.id`,
    [ctx.tenant, id, visible],
  )
  return rows.map(({ leaderId, ...r }) => ({
    ...r,
    leaderId: r.memberIds.includes(leaderId) ? leaderId : null,
    etag: tag(r.version),
  }))
}
async function validMembers(ctx: Access, ids: string[]) {
  const unique = [...new Set(ids)]
  if (unique.length !== ids.length) fail(422, 'INVALID_INPUT')
  const { rows } = await ctx.db.query(
    `SELECT id FROM members WHERE tenant_id=$1 AND id=ANY($2::text[]) AND status<>'departed'`,
    [ctx.tenant, unique],
  )
  if (rows.length !== unique.length) fail(422, 'INVALID_MEMBER')
  return unique
}
async function save(ctx: Access) {
  const old = ctx.params.id
    ? ((await groups(ctx, false, ctx.params.id))[0] ?? fail(404, 'NOT_FOUND'))
    : undefined
  if (old) check(ctx, old.version)
  const input = ctx.body as Schema['EditMemberGroup']
  const name = clean(input.name ?? old?.name ?? '')
  const description =
    input.description === undefined
      ? (old?.description ?? null)
      : input.description === null || !input.description.trim()
        ? null
        : clean(input.description, 200)
  const taken = await ctx.db.query(
    'SELECT 1 FROM member_groups WHERE tenant_id=$1 AND lower(name)=lower($2) AND id<>coalesce($3,$4)',
    [ctx.tenant, name, old?.id, ''],
  )
  if (taken.rowCount) fail(409, 'GROUP_EXISTS')
  const memberIds = await validMembers(ctx, input.memberIds ?? old?.memberIds ?? [])
  const leaderId = input.leaderId === undefined ? (old?.leaderId ?? null) : input.leaderId
  if (input.leaderId && !memberIds.includes(input.leaderId)) fail(422, 'INVALID_MEMBER')
  const leader = leaderId && memberIds.includes(leaderId) ? leaderId : null
  const {
    rows: [{ id, version }],
  } = old
    ? await ctx.db.query(
        'UPDATE member_groups SET name=$3,description=$4,leader_id=$5,version=version+1 WHERE tenant_id=$1 AND id=$2 RETURNING id,version',
        [ctx.tenant, old.id, name, description, leader],
      )
    : await ctx.db.query(
        'INSERT INTO member_groups(tenant_id,name,description,leader_id) VALUES($1,$2,$3,$4) RETURNING id,version',
        [ctx.tenant, name, description, leader],
      )
  // Departed rows stay hidden but are kept out of the replacement as well.
  await ctx.db.query('DELETE FROM group_members WHERE tenant_id=$1 AND group_id=$2', [ctx.tenant, id])
  await ctx.db.query('INSERT INTO group_members SELECT $1,$2,unnest($3::text[])', [ctx.tenant, id, memberIds])
  await change(ctx, 'group', old ? 'updated' : 'created', version, id)
  return ok((await groups(ctx, false, id))[0], old ? 200 : 201)
}
async function remove(ctx: Access) {
  const old = (await groups(ctx, false, ctx.params.id))[0] ?? fail(404, 'NOT_FOUND')
  check(ctx, old.version)
  await ctx.db.query('DELETE FROM member_groups WHERE tenant_id=$1 AND id=$2', [ctx.tenant, old.id])
  await change(ctx, 'group', 'deleted', old.version + 1, old.id)
  return empty
}
export async function memberGroups(ctx: Access) {
  switch (ctx.op) {
    case 'listGroups':
      return ok(
        page(
          ctx,
          (await groups(ctx, true)).map(({ id, name, description, memberIds, leaderId }) => ({
            id,
            name,
            description,
            memberIds,
            leaderId,
          })),
        ),
      )
    case 'listAdminGroups':
      return ok(page(ctx, await groups(ctx)))
    case 'createGroup':
    case 'editGroup':
      return save(ctx)
    case 'deleteGroup':
      return remove(ctx)
    default:
      return fail(404, 'NOT_FOUND')
  }
}
export async function replayGroup(ctx: Access, id: string, status: number) {
  if (status === 204) return empty
  return ok((await groups(ctx, false, id))[0] ?? fail(404, 'NOT_FOUND'), status)
}
