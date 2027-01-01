import type { Request } from 'express'
import { attendanceNetwork } from './attendance-network'
import { memberGroups, replayGroup } from './groups'
import { replayHoliday } from './holidays'
import { identity, security } from './auth'
import { business, replayBusiness } from './business'
import { type Access, bind, empty, fail, ok, type Reply, seal, tenant } from './core'
import { catalog, directory, members, settings } from './directory'
import { drive, replayDrive } from './drive'
import { files } from './files'
import { mail } from './mail'
import { replayMail } from './mail-drafts'
import { notices } from './notices'
import { passwordLink } from './password-links'
import { platform } from './platform'
import { recoveryEmail } from './recovery-email'
import { myPresence } from './presence'
import { replayStaff, staff } from './staff'
import { teams } from './team-order'
import { replayWork, work } from './work'

function service(path: string) {
  if (
    /^\/v1\/(admin\/(policies|approval-form)|me\/(policies|leave|delegations)|approvals|approval-forms|hr\/records\/[^/]+\/leave-)/.test(
      path,
    )
  )
    return business
  if (/^\/v1\/(hr\/|me\/(shift|overtime))/.test(path)) return staff
}
async function dispatch(ctx: Access, path: string): Promise<Reply> {
  if (path.startsWith('/v1/auth/password-links/')) return passwordLink(ctx)
  if (path.startsWith('/v1/auth/recovery-email')) return recoveryEmail(ctx)
  if (path === '/v1/auth/security' || path === '/v1/platform/security') return security(ctx)
  const handler = service(path)
  if (handler) return handler(ctx)
  if (path.startsWith('/v1/notifications')) return notices(ctx)
  if (/^\/v1\/mail\b/.test(path)) return mail(ctx)
  if (path.startsWith('/v1/drive/')) return drive(ctx)
  if (path.startsWith('/v1/attachments') || ctx.op === 'downloadAsOwner') return files(ctx)
  if (ctx.op === 'loginOwner' || /^\/v1\/(auth|me$|realtime)\b/.test(path)) return identity(ctx)
  if (path.startsWith('/v1/platform/')) return platform(ctx)
  if (/^\/v1\/(admin\/)?groups\b/.test(path)) return memberGroups(ctx)
  if (
    /^\/v1\/(admin|members|member-photos|inactive-members|company\/logo)\b/.test(path) ||
    path === '/v1/teams' ||
    path === '/v1/catalog' ||
    /^\/v1\/me\/(presence|photo|phone|menu-order)$/.test(path)
  )
    return directory(ctx)
  return work(ctx)
}
async function replay(ctx: Access, id: string, status: number) {
  if (status !== 204 && ctx.op.includes('Drive')) return replayDrive(ctx, id, status)
  switch (ctx.op) {
    case 'upload':
      return ok((await files({ ...ctx, op: 'getFileStatus', params: { id } })).body, 201)
    case 'createMailDraft':
    case 'saveMailDraft':
    case 'attachMailFile':
      return replayMail(ctx, id)
    case 'readNotifications':
      return ok({ count: Number(id) })
    case 'saveNotificationSettings':
      return notices({ ...ctx, op: 'getNotificationSettings' })
    case 'readNotification':
      return notices(ctx)
    case 'modifyTenantData':
      return platform({ ...ctx, op: 'getTenantData', params: { ...ctx.params, id } })
    case 'issueSocketTicket':
    case 'selectTenant':
      return fail(409, 'ALREADY_USED')
    case 'createTeam':
    case 'editTeam':
      return ok((await teams(ctx)).find((r) => r.id === id) ?? fail(404, 'NOT_FOUND'), status)
    case 'updateAdminMember':
    case 'removeMemberPhoto':
      return ok((await members(ctx, id))[0] ?? fail(404, 'NOT_FOUND'))
    case 'createGroup':
    case 'editGroup':
    case 'deleteGroup':
      return replayGroup(ctx, id, status)
    case 'applySettings':
    case 'uploadLogo':
    case 'removeLogo':
      return ok(await settings(ctx))
    case 'applyCatalog':
      return ok(await catalog(ctx))
    case 'editAttendanceNetwork':
      return ok(await attendanceNetwork(ctx))
    case 'editHoliday':
    case 'createClosure':
    case 'editClosure':
    case 'deleteClosure':
      return replayHoliday(ctx, id, status)
    case 'setMyPresence':
      return ok(await myPresence(ctx))
    case 'setMyPhoto':
    case 'removeMyPhoto':
    case 'setMyPhone':
      return directory({ ...ctx, op: 'getMember', params: { id: ctx.member } })
    case 'requestPasswordLink':
    case 'requestRecoveryEmail':
    case 'completePasswordLink':
    case 'issueAccounts':
    case 'resetManagedPassword':
    case 'recoverTenant':
    case 'bootstrapTenant':
    case 'requestDomain':
    case 'verifyDomain':
      return fail(409, 'ALREADY_USED')
    case 'changeTenant':
    case 'editTenant':
      await bind(ctx, ctx.params.id, 'share')
      return ok(await tenant(ctx), status)
    default:
      return status === 204 ? empty : ok(await replayWork(ctx, id), status)
  }
}
export async function run(ctx: Access, req: Request) {
  if (req.path.startsWith('/v1/hr/')) {
    const feature = [
      'getManagedBalances',
      'listManagedLeaveEntries',
      'addLeaveEntry',
      'listManagedLeaves',
      'cancelManagedLeave',
    ].includes(ctx.op)
      ? 'leave'
      : ['listCorrections', 'decideCorrection', 'getWorkLog', 'listWorkLogDays'].includes(ctx.op)
        ? 'attendance'
        : 'records'
    if (ctx.roles.hrPermissions && !ctx.roles.hrPermissions.includes(feature)) fail(403, 'FORBIDDEN')
  }
  if (
    ctx.op === 'checkPasswordLink' ||
    req.method === 'GET' ||
    [
      'previewLeave',
      'previewApprovalRoute',
      'searchMessages',
      'searchMessageRooms',
      'searchMail',
      'searchDrive',
    ].includes(ctx.op)
  )
    return dispatch(ctx, req.path)
  const actor = ctx.member || ctx.auth.account_id || ctx.sid
  const digest = seal(
    'command',
    actor,
    ctx.tenant,
    ctx.scope,
    req.method,
    req.path,
    req.get('Idempotency-Key'),
  )
  const fingerprint = seal(
    'input',
    ctx.match,
    ['upload', 'uploadDriveFile', 'attachMailFile', 'uploadLogo', 'setMyPhoto'].includes(ctx.op)
      ? { ...(ctx.body as object), file: undefined }
      : ctx.body,
  )
  const { db } = ctx
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [digest])
  const {
    rows: [previous],
  } = await db.query('SELECT * FROM commands WHERE digest=$1', [digest])
  if (previous) {
    if (previous.fingerprint !== fingerprint) fail(409, 'KEY_CONFLICT')
    const handler = service(req.path)
    if (handler === staff) return replayStaff(ctx, previous.result_id)
    if (handler === business) return replayBusiness(ctx, previous.result_id)
    return replay(ctx, previous.result_id, previous.status)
  }
  const result = await dispatch(ctx, req.path)
  const value = result.body as
    | { id?: string; membershipId?: string; versionId?: string; releaseId?: string; etag?: string }
    | undefined
  if (ctx.cookie === undefined && result.status !== 202)
    await db.query('INSERT INTO commands(digest,fingerprint,status,result_id) VALUES($1,$2,$3,$4)', [
      digest,
      fingerprint,
      result.status,
      ctx.op === 'saveDraftRecovery'
        ? value?.etag
        : ['readNotifications', 'remindShiftGaps'].includes(ctx.op)
          ? String((result.body as { count: number }).count)
          : (value?.versionId ?? value?.releaseId ?? value?.id ?? value?.membershipId ?? ctx.params.id),
    ])
  return result
}
