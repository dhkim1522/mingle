import { passwordLinksEnabled } from './config'
import type { Schema } from '@mingle/contracts'
import { none } from './auth'
import { attendanceNetwork, editAttendanceNetwork } from './attendance-network'
import { holidays } from './holidays'
import { settleDays } from './missing-days'
import { policyVersions, suspended as revokeApprovals, validateMembership } from './business'
import { CompanyCatalog, type Kind } from './company-catalog'
import {
  type Access,
  change,
  check,
  checkTag,
  clean,
  emit,
  fail,
  ok,
  one,
  page,
  type Reply,
  same,
  seal,
  tag,
  tenant,
} from './core'
import { groupsChanged } from './groups'
import { currentLogo, logoContent, removeLogo, uploadLogo } from './logo'
import {
  AccountTeams,
  domainInfo,
  handover,
  invalidate,
  issueAccounts,
  manageCredentials,
  privileged,
  requireOwner,
  updateDomain,
} from './managed'
import { myPresence, presences, setPresence } from './presence'
import { deletePhoto, photoContent, saveMenuOrder, savePhone, savePhoto } from './member-profile'
import { orderTeams, placeLast, sortMemberTeams, teamRanks, teams } from './team-order'

export function zone(input: string) {
  try {
    new Intl.DateTimeFormat('ko', { timeZone: input })
  } catch {
    fail(422, 'INVALID_TIME_ZONE')
  }
  return input
}
async function editTeam(ctx: Access) {
  const list = await teams(ctx)
  const input = ctx.body as Schema['EditTeam']
  const old = ctx.params.id ? (list.find((t) => t.id === ctx.params.id) ?? fail(404, 'NOT_FOUND')) : undefined
  if (old) check(ctx, old.version)
  const value = clean(input.name ?? old?.name ?? '')
  const organizationType = input.organizationType ?? old?.organizationType ?? 'team'
  const parent = input.parentId === undefined ? (old?.parentId ?? null) : input.parentId
  let ancestor = parent
  while (ancestor) {
    if (ancestor === old?.id) fail(422, 'INVALID_TEAM')
    const team = list.find((t) => t.id === ancestor) ?? fail(422, 'INVALID_TEAM')
    ancestor = team.parentId
  }
  const saved = old
    ? ctx.db.query(
        'UPDATE teams SET name=$2,parent_id=$3,organization_type=$4,version=version+1 WHERE tenant_id=$1 AND id=$5 RETURNING id,version',
        [ctx.tenant, value, parent, organizationType, old.id],
      )
    : ctx.db.query(
        'INSERT INTO teams(tenant_id,name,parent_id,organization_type) VALUES($1,$2,$3,$4) RETURNING id,version',
        [ctx.tenant, value, parent, organizationType],
      )
  const {
    rows: [{ id, version }],
  } = await saved.catch((error: unknown) => {
    const failure = error as { code?: string; constraint?: string }
    if (failure.code === '23505' && failure.constraint === 'team_names') fail(409, 'TEAM_EXISTS')
    throw error
  })
  if (!old || old.parentId !== parent) await placeLast(ctx, list, parent, id)
  await change(ctx, 'organization', old ? 'updated' : 'created', version, id)
  // A move can also revoke access to an open event under the previous parent.
  await emit(ctx, 'organization.changed', 'directory', version, { everyone: true })
  return ok(
    { id, name: value, parentId: parent, organizationType, version, etag: tag(version) },
    old ? 200 : 201,
  )
}

export async function members(ctx: Access, id?: string): Promise<Schema['AdminMember'][]> {
  const { teamId, q } = ctx.query
  const { rows } = await ctx.db.query(
    `SELECT m.id,m.display_name AS "displayName",m.roles,m.status,m.version,m.contact_version AS "contactVersion",a.email,m.contact,p.id AS "photoId",m.is_owner AS owner,a.temporary_until IS NOT NULL AS "firstLogin",${passwordLinksEnabled ? 'a.personal_email IS NOT NULL AND NOT a.personal_email_self' : 'false'} AS "emailDelivery",m.user_type AS "userType",
 COALESCE(a.temporary_until<=statement_timestamp(),false) AS "temporaryExpired",
 ARRAY(SELECT team_id FROM team_members tm WHERE tm.tenant_id=m.tenant_id AND tm.member_id=m.id ORDER BY tm.is_primary DESC,team_id) AS "teamIds"
 FROM members m JOIN accounts a ON a.id=m.account_id
 LEFT JOIN member_photos p ON p.tenant_id=m.tenant_id AND p.member_id=m.id
 WHERE m.tenant_id=$1 AND ($2::text IS NULL OR m.id=$2)
 AND ($3::text IS NULL OR EXISTS (SELECT 1 FROM team_members tm WHERE tm.tenant_id=m.tenant_id AND tm.member_id=m.id AND tm.team_id=$3))
 AND ($4::text IS NULL OR ($5 AND strpos(lower(a.email),lower($4))>0) OR strpos(lower(m.display_name),lower($4))>0 OR EXISTS (
 SELECT 1 FROM team_members tm JOIN teams t ON tm.team_id=t.id AND tm.tenant_id=t.tenant_id
 WHERE tm.tenant_id=m.tenant_id AND tm.member_id=m.id AND strpos(lower(t.name),lower($4))>0))
 ORDER BY m.display_name,m.id`,
    [ctx.tenant, id, teamId, q, ctx.op === 'listAdminMembers'],
  )
  // One or two teams are already in order: the main team, then the other.
  const ranks = rows.some((r) => r.teamIds.length > 2) ? await teamRanks(ctx) : undefined
  return rows.map(({ contactVersion, ...r }) => ({
    ...r,
    photoId: r.photoId ?? undefined,
    teamIds: ranks ? sortMemberTeams(r.teamIds, ranks) : r.teamIds,
    // A number the member changed counts as an edit here, without touching the version sign-ins depend on.
    etag: contactVersion ? `"${r.version}.${contactVersion}"` : tag(r.version),
  }))
}
// Records outlive the people in them. Everyone in the company may read who that was, and nothing else.
async function inactiveMembers(ctx: Access): Promise<Schema['MemberName'][]> {
  const { rows } = await ctx.db.query(
    `SELECT id,display_name AS "displayName" FROM members
     WHERE tenant_id=$1 AND status<>'active' ORDER BY display_name,id`,
    [ctx.tenant],
  )
  return rows
}
// Presence is attached only after the active same-company filter above.
// Only the member learns when their own status ends.
async function withPresence(ctx: Access, people: Schema['PublicMember'][]) {
  const states = await presences(
    ctx,
    people.map((p) => p.id),
  )
  return people.map((person) => {
    const { until, ...shown } = states.get(person.id) ?? {}
    const presence = until && person.id === ctx.member ? { ...shown, until } : shown
    return Object.keys(presence).length ? { ...person, presence } : person
  })
}
export function profile({
  id,
  displayName,
  teamIds,
  contact,
  photoId,
}: Schema['AdminMember']): Schema['PublicMember'] {
  return {
    id,
    displayName,
    teamIds,
    title: contact?.title,
    workEmail: contact?.workEmail,
    workPhone: contact?.workPhone,
    photoId,
  }
}
// The first team in the request is the member's main team (주 소속 팀).
export const primaryFirst = `INSERT INTO team_members(tenant_id,team_id,member_id,is_primary)
 SELECT $1,t,$3,o=1 FROM unnest($2::text[]) WITH ORDINALITY AS u(t,o)`
// The account form always sends the roles, so only a different set of duties counts as a role change.
function duties({ admin, leadTeamIds, hrAll, hrTeamIds, hrPermissions }: Schema['Roles']) {
  const hr =
    hrAll || hrTeamIds.length ? [...(hrPermissions ?? ['records', 'attendance', 'leave'])].sort() : []
  return JSON.stringify([!!admin, [...leadTeamIds].sort(), !!hrAll, [...hrTeamIds].sort(), hr])
}
async function editMember(ctx: Access) {
  const {
    db,
    tenant: org,
    params: { id },
  } = ctx
  const old = (await members(ctx, id))[0] ?? fail(404, 'NOT_FOUND')
  checkTag(ctx, old.etag)
  const patch = ctx.body as Schema['MemberPatch']
  const status = patch.status ?? old.status
  if (old.status === 'departed') fail(409, 'CONFLICT')
  if (old.owner && (status !== 'active' || patch.roles?.admin === false)) fail(409, 'LAST_ADMIN')
  if (ctx.surface === 'app') {
    if (id === ctx.member && !old.owner && (patch.roles || patch.status || patch.teamIds))
      fail(403, 'FORBIDDEN')
    if (id !== ctx.member && (privileged(old.roles) || (patch.roles && privileged(patch.roles))))
      await requireOwner(ctx)
  }
  if (patch.handoverId && status !== 'departed') fail(422, 'INVALID_INPUT')
  if (
    old.status === 'suspended' &&
    status !== 'departed' &&
    (status !== 'active' || !patch.roles || !patch.teamIds)
  )
    fail(422, 'INVALID_INPUT')
  if (status === 'departed') await handover(ctx, id, patch.handoverId)
  const suspended = status !== 'active'
  const roles = suspended ? none : (patch.roles ?? old.roles)
  const teamIds = patch.teamIds ?? old.teamIds
  const catalog = new CompanyCatalog(ctx)
  await catalog.requireChoice('titles', patch.contact?.title, old.contact?.title)
  await catalog.requireChoice('userTypes', patch.userType, old.userType)
  const userType =
    patch.userType === undefined ? old.userType : patch.userType.trim() && clean(patch.userType, 30)
  const display = patch.displayName === undefined ? old.displayName : clean(patch.displayName)
  if (patch.displayName !== undefined)
    await db.query(
      'UPDATE accounts SET display_name=$3 FROM members m WHERE m.tenant_id=$1 AND m.id=$2 AND accounts.id=m.account_id',
      [org, id, display],
    )
  if (patch.teamIds || patch.roles) (await AccountTeams.load(ctx)).validate(teamIds, roles)
  await db.query(
    'UPDATE members SET roles=$3,status=$4,contact=coalesce($5::jsonb,contact),display_name=$6,user_type=$7,version=version+1 WHERE tenant_id=$1 AND id=$2',
    [org, id, roles, status, patch.contact, display, userType],
  )
  if (patch.teamIds) {
    await db.query('DELETE FROM team_members WHERE tenant_id=$1 AND member_id=$2', [org, id])
    await db.query(primaryFirst, [org, teamIds, id])
  }
  // The administrator who issued the account chose this address. Once the account reaches what that person may
  // not see, its reset links must not go there. An address the member registered stays.
  if (privileged(roles) && !privileged(old.roles))
    await db.query(
      `UPDATE accounts a SET personal_email=NULL FROM members m
       WHERE m.tenant_id=$1 AND m.id=$2 AND a.company_id=$1 AND a.id=m.account_id AND NOT a.personal_email_self`,
      [org, id],
    )
  const keepSession = id === ctx.member && !patch.roles && !patch.teamIds
  await invalidate(ctx, id, keepSession)
  if (status === 'departed') {
    await db.query('DELETE FROM member_photos WHERE tenant_id=$1 AND member_id=$2', [org, id])
    // A rollback to OFF must still erase a previously collected recovery address on 013.
    const hasAddress =
      passwordLinksEnabled ||
      (
        await ctx.db.query(
          "SELECT 1 FROM pg_attribute WHERE attrelid='accounts'::regclass AND attname='personal_email' AND NOT attisdropped",
        )
      ).rowCount
    await ctx.db.query(
      `UPDATE accounts a SET ${hasAddress ? 'personal_email=NULL,' : ''}password_hash='!departed',temporary_until=NULL,totp_secret=NULL,totp_last=NULL FROM members m WHERE m.tenant_id=$1 AND m.id=$2 AND a.id=m.account_id`,
      [org, id],
    )
    for (const table of ['recovery_requests', 'account_mails'])
      await db.query(
        `DELETE FROM ${table} WHERE company_id=$1 AND account_id=(SELECT account_id FROM members WHERE tenant_id=$1 AND id=$2)`,
        [org, id],
      )
  }
  if (suspended) await revokeApprovals(ctx, id)
  else await validateMembership(ctx, id)
  if (keepSession)
    await db.query('UPDATE sessions SET permission_version=$2 WHERE digest=$1', [ctx.sid, old.version + 1])
  const action =
    status === 'departed'
      ? 'departed'
      : suspended
        ? 'suspended'
        : old.status === 'suspended'
          ? 'reactivated'
          : 'updated'
  const reassigned = action === 'updated' && duties(roles) !== duties(old.roles)
  await change(ctx, reassigned ? 'role' : 'membership', action, old.version + 1, id)
  if (status !== old.status) await groupsChanged(ctx)
  return ok((await members(ctx, id))[0])
}
async function publicMember(ctx: Access, id: string) {
  const found = profile(
    (await members(ctx, id)).find((m) => m.status === 'active' && !m.firstLogin) ?? fail(404, 'NOT_FOUND'),
  )
  return ok((await withPresence(ctx, [found]))[0])
}
// Admins may take a photo down, never put one up. The same people whose account needs the owner need them here.
async function removeMemberPhoto(ctx: Access) {
  const { id } = ctx.params
  const old = (await members(ctx, id))[0] ?? fail(404, 'NOT_FOUND')
  if (id !== ctx.member && privileged(old.roles)) await requireOwner(ctx)
  await deletePhoto(ctx, id)
  return ok((await members(ctx, id))[0])
}
export async function catalog(ctx: Access): Promise<Schema['Catalog']> {
  const row = await new CompanyCatalog(ctx).choices()
  return { ...row, ...(ctx.roles.admin ? { usage: await usage(ctx) } : {}), etag: tag(row.version) }
}
// Counts only: admins see how many people use an entry, not their HR records.
async function usage(ctx: Access): Promise<NonNullable<Schema['Catalog']['usage']>> {
  const { rows } = await ctx.db.query<{ kind: Kind; value: string; n: number }>(
    `SELECT 'titles' AS kind,contact->>'title' AS value,count(*)::int AS n FROM members
 WHERE tenant_id=$1 AND status<>'departed' AND coalesce(contact->>'title','')<>'' GROUP BY 2
 UNION ALL SELECT 'userTypes',user_type,count(*)::int FROM members
 WHERE tenant_id=$1 AND status<>'departed' AND user_type<>'' GROUP BY 2
 UNION ALL SELECT 'ranks',r.position,count(*)::int FROM hr_records r JOIN members m ON m.tenant_id=r.tenant_id AND m.id=r.member_id
 WHERE r.tenant_id=$1 AND m.status<>'departed' AND r.ended_on IS NULL AND r.position<>'' GROUP BY 2`,
    [ctx.tenant],
  )
  const result: Record<Kind, Record<string, number>> = {
    titles: Object.create(null),
    ranks: Object.create(null),
    userTypes: Object.create(null),
  }
  for (const row of rows) result[row.kind][row.value] = row.n
  return result
}
function entries(input: string[] | undefined, old: string[]) {
  if (!input) return old
  const list = input.map((item) => clean(item, 30))
  if (new Set(list).size !== list.length) fail(422, 'DUPLICATE_ENTRY')
  return list
}
async function editCatalog(ctx: Access) {
  const old = await new CompanyCatalog(ctx).choices()
  check(ctx, old.version)
  const patch = ctx.body as Schema['CatalogPatch']
  const titles = entries(patch.titles, old.titles)
  const ranks = entries(patch.ranks, old.ranks)
  const userTypes = entries(patch.userTypes, old.userTypes)
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i])
  if (same(titles, old.titles) && same(ranks, old.ranks) && same(userTypes, old.userTypes))
    fail(422, 'NO_CHANGES')
  await ctx.db.query(
    'UPDATE tenants SET titles=$2,ranks=$3,user_types=$4,catalog_version=catalog_version+1 WHERE id=$1',
    [ctx.tenant, titles, ranks, userTypes],
  )
  await change(ctx, 'titles', 'updated', old.version + 1)
  return ok(await catalog(ctx))
}
export async function settings(ctx: Access) {
  const { name, theme, timeZone, version, etag } = await tenant(ctx)
  const logo = await currentLogo(ctx)
  return { name, theme, timeZone, ...(logo ? { logo } : {}), version, etag }
}
export async function editSettings(ctx: Access) {
  const old = await tenant(ctx)
  check(ctx, old.version)
  const { name = old.name, theme = old.theme, timeZone = old.timeZone } = ctx.body as Schema['SettingsPatch']
  // Operators rename through editTenant, which already confirmed their password.
  if (ctx.op === 'applySettings' && name !== old.name) await requireOwner(ctx)
  zone(timeZone)
  if (!(await ctx.db.query('SELECT 1 FROM pg_timezone_names WHERE name=$1', [timeZone])).rowCount)
    fail(422, 'INVALID_TIME_ZONE')
  await ctx.db.query('UPDATE tenants SET theme=$2,time_zone=$3,name=$4,version=version+1 WHERE id=$1', [
    ctx.tenant,
    theme,
    timeZone,
    clean(name),
  ])
  if (clean(name) !== old.name) await change(ctx, 'name', 'updated', old.version + 1)
  if (theme !== old.theme) await change(ctx, 'theme', 'updated', old.version + 1)
  if (timeZone !== old.timeZone) await change(ctx, 'timeZone', 'updated', old.version + 1)
  return ok(await settings(ctx))
}
export async function directory(ctx: Access): Promise<Reply> {
  switch (ctx.op) {
    case 'listTeams':
    case 'listAdminTeams':
      return ok(page(ctx, await teams(ctx)))
    case 'createTeam':
    case 'editTeam':
      return editTeam(ctx)
    case 'orderTeams':
      return orderTeams(ctx)
    case 'listMembers': {
      const listed = page(
        ctx,
        (await members(ctx)).filter((m) => m.status === 'active' && !m.firstLogin).map(profile),
      )
      return ok({ ...listed, items: await withPresence(ctx, listed.items) })
    }
    case 'listInactiveMembers':
      return ok(page(ctx, await inactiveMembers(ctx)))
    case 'getMember':
      return publicMember(ctx, ctx.params.id)
    case 'setMyPhoto':
      await savePhoto(ctx)
      return publicMember(ctx, ctx.member)
    case 'removeMyPhoto':
      await deletePhoto(ctx, ctx.member)
      return publicMember(ctx, ctx.member)
    case 'setMyPhone':
      await savePhone(ctx)
      return publicMember(ctx, ctx.member)
    case 'setMyMenuOrder':
      return saveMenuOrder(ctx)
    case 'getMemberPhoto':
      return photoContent(ctx)
    case 'removeMemberPhoto':
      return removeMemberPhoto(ctx)
    case 'getMyPresence':
      return ok(await myPresence(ctx))
    case 'setMyPresence':
      return setPresence(ctx)
    case 'listAdminMembers':
      return ok(page(ctx, await members(ctx)))
    case 'getAdminMember':
      return ok((await members(ctx, ctx.params.id))[0] ?? fail(404, 'NOT_FOUND'))
    case 'updateAdminMember':
      return editMember(ctx)
    case 'issueAccounts':
      return ok(await issueAccounts(ctx, (ctx.body as Schema['AccountBatch']).accounts), 201)
    case 'resetManagedPassword':
    case 'transferOwner':
      return manageCredentials(ctx, (await members(ctx, ctx.params.id))[0] ?? fail(404, 'NOT_FOUND'))
    case 'requestDomain':
    case 'verifyDomain':
      await updateDomain(ctx)
      return overview(ctx)
    case 'getSettings':
      return ok(await settings(ctx))
    case 'applySettings':
      return editSettings(ctx)
    case 'getCatalog':
      return ok(await catalog(ctx))
    case 'getAttendanceNetwork':
      return ok(await attendanceNetwork(ctx))
    case 'editAttendanceNetwork':
      return editAttendanceNetwork(ctx)
    case 'getHolidays':
      return holidays(ctx)
    case 'editHoliday':
    case 'createClosure':
    case 'editClosure':
    case 'deleteClosure':
      // Days already over are closed with the holidays they had.
      await settleDays(ctx)
      return holidays(ctx)
    case 'applyCatalog':
      return editCatalog(ctx)
    case 'uploadLogo':
      await uploadLogo(ctx)
      return ok(await settings(ctx))
    case 'removeLogo':
      await removeLogo(ctx)
      return ok(await settings(ctx))
    case 'getCompanyLogo':
      return logoContent(ctx)
    case 'getAdminOverview':
      return overview(ctx)
    case 'listAdminChanges': {
      const { category, from, to, cursor } = ctx.query
      if (from && to && from >= to) fail(422, 'INVALID_INPUT')
      const limit = Number(ctx.query.limit ?? 30)
      const zone = (await tenant(ctx)).timeZone
      const token = (id: string) =>
        id +
        '.' +
        seal(
          'changes',
          ctx.sid,
          ctx.tenant,
          ctx.member,
          ctx.auth.permission_version,
          zone,
          category,
          from,
          to,
          limit,
          id,
        )
      const before = cursor?.split('.')[0]
      if (cursor && (!before || !same(cursor, token(before)))) fail(400, 'INVALID_CURSOR')
      // The audit rows are immutable. Keyset pagination stays aligned even if
      // a new change arrives while reading an older page.
      const { rows } = await ctx.db.query(
        `SELECT id,at,actor,category,action,version,release_id AS "releaseId",effective_from::text AS "effectiveFrom",detail FROM changes
     WHERE tenant_id=$1 AND ($2::text IS NULL OR category=$2)
     AND ($3::date IS NULL OR at>=($3::date::timestamp AT TIME ZONE $5))
     AND ($4::date IS NULL OR at<($4::date::timestamp AT TIME ZONE $5))
     AND ($6::text IS NULL OR (at,id)<(SELECT at,id FROM changes WHERE tenant_id=$1 AND id=$6))
     ORDER BY at DESC,id DESC LIMIT $7`,
        [ctx.tenant, category, from, to, zone, before, limit + 1],
      )
      return ok({
        items: rows.slice(0, limit).map((row) => ({
          ...row,
          effectiveFrom: row.effectiveFrom ?? undefined,
          releaseId: row.releaseId ?? undefined,
          version: row.version ?? undefined,
          detail: row.detail ?? undefined,
        })),
        nextCursor: rows.length > limit ? token(rows[limit - 1].id) : null,
      })
    }
    default:
      return fail(404, 'NOT_FOUND')
  }
}

async function overview(ctx: Access) {
  const counts = await one<
    Pick<
      Schema['AdminOverview'],
      | 'activeMembers'
      | 'pendingAccounts'
      | 'expiredAccounts'
      | 'suspendedMembers'
      | 'departedMembers'
      | 'teamCount'
    >
  >(
    ctx.db,
    `SELECT count(*) FILTER (WHERE m.status='active' AND a.temporary_until IS NULL)::int AS "activeMembers",
       count(*) FILTER (WHERE m.status='active' AND a.temporary_until>statement_timestamp())::int AS "pendingAccounts",
       count(*) FILTER (WHERE m.status='active' AND a.temporary_until<=statement_timestamp())::int AS "expiredAccounts",
       count(*) FILTER (WHERE m.status='suspended')::int AS "suspendedMembers",
       count(*) FILTER (WHERE m.status='departed')::int AS "departedMembers",
       (SELECT count(*)::int FROM teams WHERE tenant_id=$1) AS "teamCount"
      FROM members m JOIN accounts a ON a.id=m.account_id WHERE m.tenant_id=$1`,
    [ctx.tenant],
  )
  return ok({
    ...(await domainInfo(ctx)),
    ...counts,
    theme: (await tenant(ctx)).theme,
    policyVersions: await policyVersions(ctx),
  })
}
