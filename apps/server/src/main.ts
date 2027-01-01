import 'reflect-metadata'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { All, Controller, Module, Req, Res } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import express, { type NextFunction, type Request, type Response } from 'express'
import { Pool } from 'pg'
import { authenticate, cookieName, none, reads, sessionCookie } from './auth'
import { run } from './commands'
import {
  clientAddress,
  host,
  lockTimeout,
  origin,
  passwordLinksEnabled,
  pilot,
  port,
  release as revision,
  root,
  runtimeDb,
} from './config'
import { reason } from './failure'
import { sendInquiry } from './inquiry'
import { logoMultipart } from './logo'
import { route } from './contract'
import {
  type Access,
  Due,
  ApiFailure,
  audit,
  bind,
  empty,
  type Login,
  type Notice,
  Preparation,
  type Prepared,
  seal,
} from './core'
import { connectFor } from './connections'
import { clearStored, startDriveCleanup } from './drive-trash'
import { removeObject } from './objects'
import { startAttendanceDays } from './attendance-worker'
import { tidy } from './tidy'
import { startMailDelivery, undoTime } from './mail-delivery'
import { clearMailFiles, startMailCleanup } from './mail-trash'
import { startNotificationWorker } from './notification-worker'
import { connectDb, traceLogin } from './login-timing'
import { drainMail } from './password-mail'
import { recordDenied } from './platform'
import { connectSockets, persistEvents } from './realtime'
import { companyOf, companyOfAccount, quick, uploaderOf } from './throttle'
import { DownloadWait, releaseAfter, TransferBudget, transferTime } from './transfers'
import { driveUpload, fileUpload, multipart, receiveUpload } from './uploads'

const pool = new Pool({
  ...runtimeDb(),
  onConnect: async (db) => {
    // The pooler in front of the database need not pass on a limit sent while connecting.
    if (pilot) await db.query(`SET search_path=mingle_release,pg_temp; SET lock_timeout=${lockTimeout}`)
  },
})
pool.on('error', (error) => console.error('Database connection interrupted', reason(error)))
// The pool only listens while a connection is idle. Without a listener of its own, one lost during a
// request would end the server for every company. The query that was using it still fails.
pool.on('connect', (db) => db.on('error', () => {}))
let notify: (events: Notice[]) => void
let deliverMail: (tenant: string) => Promise<void>
function respondError(res: Response, error: unknown) {
  const code = (error as { code?: string })?.code
  const issue =
    error instanceof ApiFailure
      ? error
      : code === '23505'
        ? new ApiFailure(409, 'CONFLICT')
        : code === '23503' || code === '23514' || code === '22021'
          ? new ApiFailure(422, 'INVALID_INPUT')
          : new ApiFailure(503, 'UNAVAILABLE')
  if ([429, 503].includes(issue.status)) res.setHeader('Retry-After', issue.status === 429 ? 900 : 2)
  if (issue.status === 503)
    console.error('Request failed', res.locals.requestId, res.locals.op ?? '', reason(error))
  res.status(issue.status).json({ code: issue.code, requestId: res.locals.requestId })
}
async function denied(ctx: Access) {
  if (!ctx.auth?.account_id) return
  if (ctx.surface !== 'platform') {
    if (ctx.member && ctx.tenant && ctx.auth.member_id === ctx.member && ctx.auth.tenant_id === ctx.tenant) {
      await ctx.db.query('BEGIN')
      await bind(ctx, ctx.tenant, 'read')
      await audit(ctx, ctx.op, 'authorization', ctx.params.id, 'denied')
      await ctx.db.query('COMMIT')
    }
    return
  }
  const { db, auth } = ctx
  if (['selectTenant', 'changeTenant', 'editTenant', 'recoverTenant'].includes(ctx.op)) {
    await recordDenied(ctx)
  } else if (auth.scope_id && auth.tenant_id) {
    ctx.scope = auth.scope_id
    await db.query('BEGIN')
    await bind(ctx, auth.tenant_id, 'read')
    await audit(
      ctx,
      ctx.op === 'listTenantData' ? 'listed' : ctx.op === 'getTenantData' ? 'viewed' : 'modified',
      ctx.params.collection ?? 'tenant',
      ctx.params.id,
      'denied',
    )
    await db.query('COMMIT')
  }
}
async function followUp(request: Access, job: NonNullable<Access['after']>) {
  const db = await connectFor(pool, request.tenant).catch((error) =>
    console.error('Follow-up unavailable', request.op, reason(error)),
  )
  if (!db) return
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const ctx: Access = {
        ...request,
        db,
        tenant: '',
        member: '',
        events: [],
        mail: false,
        after: undefined,
      }
      try {
        await db.query('BEGIN')
        await job(ctx)
        await db.query('COMMIT')
        if (ctx.mail) void drainMail(pool)
        return
      } catch (error) {
        await db.query('ROLLBACK').catch(() => {})
        const code = (error as { code?: string }).code
        if (code === '40P01' && attempt < 2) continue
        return console.error('Follow-up failed', request.op, reason(error))
      }
    }
  } finally {
    db.release()
  }
}
async function removeStored(files: Array<{ tenant: string; id: string }>) {
  for (const { tenant, id } of files)
    await removeObject(tenant, id).catch((error) => console.error('Stored file not removed', reason(error)))
}
const megabyte = 1024 * 1024
const downloads = new TransferBudget(50 * megabyte, { company: 40 * megabyte, person: 20 * megabyte })
@Controller('v1')
class ApiController {
  @All('*route')
  async handle(@Req() req: Request, @Res() res: Response) {
    res.locals.stored = []
    res.locals.prepared = new Map()
    res.locals.done = new Map()
    try {
      await this.attempts(req, res)
    } finally {
      // Stored, but not recorded: refused after the transfer, or the answer to an earlier request.
      void removeStored(res.locals.stored)
    }
  }
  private async attempts(req: Request, res: Response) {
    let traced = <T>(run: () => Promise<T>) => run()
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        if (!passwordLinksEnabled && /^\/v1\/auth\/(password-links\/|recovery-email)/.test(req.path))
          throw new ApiFailure(404, 'NOT_FOUND')
        const definition = route(req)
        res.locals.op = definition.op
        if (
          ['login', 'loginOwner'].includes(definition.op) &&
          (pilot || process.env.MINGLE_LOGIN_TIMING === '1')
        )
          traced = (run) => traceLogin(res, run)
        return await traced(() => this.execute(req, res, definition))
      } catch (error) {
        if (error instanceof DownloadWait) {
          const free = await downloads.take(error.bytes, 30000, error.owner)
          if (!free) return respondError(res, error)
          releaseAfter(res, free)
          if (res.closed || res.destroyed) return
          res.locals.held = true
          attempt--
          continue
        }
        if (error instanceof Due) {
          res.locals.due = true
          attempt--
          continue
        }
        if (error instanceof Preparation) {
          const done = await traced(error.job).then(
            (result): Prepared => ({ result }),
            (failure): Prepared => ({ error: failure }),
          )
          res.locals.prepared.set(error.key, done)
          if (res.closed || res.destroyed) return
          attempt--
          continue
        }
        // A PostgreSQL deadlock rolls the transaction back. No response or event has been sent.
        // The same goes for a read that met a row changed since the moment it looks at.
        const again = ['40P01', '40001'].includes((error as { code?: string }).code ?? '')
        if (!again || attempt === 2) return respondError(res, error)
      }
    }
  }
  private async execute(req: Request, res: Response, definition: ReturnType<typeof route>) {
    // Anonymous first visits can render the login form even when the pool is busy.
    if (definition.op === 'getIdentity' && !sessionCookie(req)) {
      definition.assertResult(empty)
      res.status(empty.status).end()
      return
    }
    if ((req.destroyed && !req.complete) || res.destroyed) return
    const cookie = sessionCookie(req)
    // A request that runs again after its preparation does not ask once more.
    if (res.locals.company === undefined)
      res.locals.company = ['login', 'loginOwner', 'checkPasswordLink', 'completePasswordLink'].includes(
        definition.op,
      )
        ? await companyOfAccount(definition.body ?? {})
        : cookie && (await companyOf(seal('session', cookie)))
    const company: string | undefined = res.locals.company
    const db = await connectDb(pool, company || '')
    const ctx: Access = {
      ...definition,
      db,
      tenant: '',
      member: '',
      roles: none,
      requestId: res.locals.requestId,
      snapshot: definition.access !== 'public' && reads(req, definition.op) && !res.locals.due,
      nativeApp: /\bMingleApp\/\d/.test(req.get('user-agent') ?? ''),
      events: [],
      source: clientAddress(pilot, req.get('x-forwarded-for'), req.socket.remoteAddress),
      sid: '',
      auth: undefined as unknown as Login,
      hold(bytes) {
        if (res.locals.held) return
        const owner = { company: ctx.tenant, person: ctx.auth.account_id ?? '' }
        const free = downloads.tryTake(bytes, owner)
        if (!free) throw new DownloadWait(bytes, owner)
        res.locals.held = true
        releaseAfter(res, free)
      },
      prepared: res.locals.prepared,
      done: res.locals.done,
      stored: res.locals.stored,
    }
    let committing = false
    try {
      await db.query(ctx.snapshot ? 'BEGIN ISOLATION LEVEL REPEATABLE READ' : 'BEGIN')
      const authReply = await authenticate(ctx, req, definition.access)
      if (!authReply && ctx.op === 'upload') ctx.body = await multipart(req)
      if (!authReply && ctx.op === 'attachMailFile') ctx.body = fileUpload(req)
      if (!authReply && ctx.op === 'uploadDriveFile') ctx.body = driveUpload(req)
      if (!authReply && (ctx.op === 'uploadLogo' || ctx.op === 'setMyPhoto'))
        ctx.body = await logoMultipart(req)
      const response = authReply ?? (await run(ctx, req))
      definition.assertResult(response)
      await persistEvents(db, ctx.tenant, ctx.events)
      committing = true
      await db.query('COMMIT')
      ctx.onRollback = undefined
      if (ctx.keeps) res.locals.stored = []
      if (ctx.mail) void drainMail(pool)
      // It waits until the sender can no longer take it back. A restart meanwhile leaves it to the poll.
      if (ctx.companyMail) setTimeout(() => void deliverMail(ctx.tenant), undoTime).unref()
      if (ctx.mailFilesGone) void clearMailFiles(pool, ctx.tenant)
      if (ctx.purged) void clearStored(pool, ctx.tenant)
      if (response.download) {
        res.set({
          'Content-Type': 'application/octet-stream',
          'Content-Disposition':
            "attachment; filename*=UTF-8''" +
            encodeURIComponent(response.download.name).replace(
              /['()*]/g,
              (c) => '%' + c.charCodeAt(0).toString(16),
            ),
        })
        const { bytes } = response.download
        if (res.closed || res.destroyed) return
        const late = setTimeout(() => res.destroy(), transferTime(bytes.length))
        res.once('close', () => clearTimeout(late))
        res.status(200).send(bytes)
        return
      }
      if (ctx.events.length) notify(ctx.events)
      if (ctx.cookie !== undefined)
        res.cookie(cookieName, ctx.cookie, {
          secure: true,
          httpOnly: true,
          sameSite: 'lax',
          path: '/',
          ...(ctx.cookie ? (ctx.cookieUntil ? { expires: ctx.cookieUntil } : {}) : { maxAge: 0 }),
        })
      const etag = (response.body as { etag?: string } | undefined)?.etag
      if (etag) res.setHeader('ETag', etag)
      res.status(response.status).json(response.body)
      if (ctx.after) void followUp(ctx, ctx.after)
    } catch (error) {
      try {
        await db.query('ROLLBACK')
      } catch (lost) {
        // Whether it was committed is unknown, and a file too many is better than one missing.
        if (committing && ctx.keeps) res.locals.stored = []
        throw lost
      }
      if (ctx.onRollback)
        await ctx
          .onRollback()
          .catch((failure) =>
            console.error('Follow-up after rollback', ctx.op, ctx.requestId, reason(failure)),
          )
      if (
        error instanceof ApiFailure &&
        !(error instanceof DownloadWait) &&
        (ctx.surface === 'platform' || error.status === 403)
      )
        try {
          await denied(ctx)
        } catch {
          await db.query('ROLLBACK')
        }
      throw error
    } finally {
      db.release()
    }
  }
}
@Module({ controllers: [ApiController] })
class ProductModule {}
async function start() {
  const orm = drizzle(pool)
  const permission = await orm.execute(sql`SELECT rolname FROM pg_roles WHERE rolname=current_user
    AND rolname='mingle_runtime' AND NOT rolsuper AND NOT rolbypassrls`)
  if (!permission.rows.length) throw Error('Unexpected database role')
  const app = await NestFactory.create(ProductModule, { logger: false, bodyParser: false })
  const server = app.getHttpAdapter().getInstance()
  server.disable('x-powered-by')
  server.disable('etag')
  server.get('/health/ready', async (_req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store')
    try {
      // Not from the shared pool: one company waiting must not make the whole server look down.
      await quick.query(`${passwordLinksEnabled ? 'SELECT link_nonce,personal_email,link_requested,link_expires,mail_due FROM accounts LIMIT 0;' : ''} SELECT domain FROM tenants LIMIT 1; SELECT work_mode FROM leave_requests LIMIT 0;
        SELECT position FROM realtime_events LIMIT 0; SELECT last_at FROM login_attempts LIMIT 0;
        SELECT message_edits FROM rooms LIMIT 0; SELECT reply_seq, edited_at FROM messages LIMIT 0; SELECT cancelled_at, cancelled_by FROM leave_requests LIMIT 0;
        SELECT reversal_of,leave_type_name,moved_from FROM leave_entries LIMIT 0; SELECT revision FROM approval_recoveries LIMIT 0; SELECT notice_id FROM push_deliveries LIMIT 0;
        SELECT until FROM member_presence LIMIT 0; SELECT phone FROM member_menus LIMIT 0; SELECT digest FROM member_photos LIMIT 0; SELECT contact_version FROM members LIMIT 0; SELECT team_id FROM company_event_audiences LIMIT 0;
        SELECT organization_type,position FROM teams LIMIT 0;
        SELECT form_values FROM approvals LIMIT 0; SELECT active,lead_route FROM approval_forms LIMIT 0; SELECT member_id FROM approval_form_owners LIMIT 0;
        SELECT name_version FROM rooms LIMIT 0; SELECT pinned_at,alerts,hidden_seq FROM room_members LIMIT 0; SELECT kind,mention_all,forwarded FROM messages LIMIT 0;
        SELECT member_id FROM message_mentions LIMIT 0; SELECT mention FROM notices LIMIT 0;
        SELECT ended_at FROM room_notices LIMIT 0;
        SELECT replaces_id FROM leave_requests LIMIT 0; SELECT closed_reason FROM approvals LIMIT 0; SELECT edits FROM hr_contract_versions LIMIT 0;
        SELECT enabled FROM attendance_networks LIMIT 0; SELECT detail FROM changes LIMIT 0;
        SELECT day FROM holiday_workdays LIMIT 0; SELECT yearly FROM company_closures LIMIT 0;
        SELECT result FROM staff_missing_days LIMIT 0; SELECT settled_through FROM attendance_days LIMIT 0; SELECT auto_end FROM staff_shifts LIMIT 0; SELECT added_at FROM members LIMIT 0; SELECT day_id,kind FROM staff_requests LIMIT 0;
        SELECT reason,scope_id,collection FROM global_activity LIMIT 0;
        SELECT blocked_at FROM staff_blocks LIMIT 0; SELECT blocked_shift FROM staff_requests LIMIT 0;
        SELECT updated_by,updated_version,updated_at,done_at FROM tasks LIMIT 0;
        SELECT updated_by,updated_version,updated_at FROM events LIMIT 0;
        SELECT updated_by,updated_version,updated_at FROM company_events LIMIT 0;
        SELECT pending_codes FROM operator_otp LIMIT 0;
        SELECT mail_id FROM recovery_requests LIMIT 0; SELECT due FROM account_mails LIMIT 0; SELECT personal_email_self,signed_in FROM accounts LIMIT 0;
        SELECT folder FROM mail_entries LIMIT 0; SELECT reason FROM mail_recipients LIMIT 0; SELECT object_id FROM mail_files LIMIT 0;
        SELECT drive_limit FROM tenants LIMIT 0; SELECT trash_id FROM drive_items LIMIT 0; SELECT id FROM drive_purges LIMIT 0; SELECT role FROM drive_shares LIMIT 0`)
      res.json({ ready: true, release: revision })
    } catch {
      res.status(503).json({ ready: false })
    }
  })
  const web = resolve(root, '../web/dist-product')
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.locals.requestId = randomUUID()
    res.locals.startedAt = performance.now()
    res.set({
      'Cache-Control': 'no-store',
      // A page that came from another version replaces itself once nobody is using it.
      'X-Mingle-Release': revision,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self' ${origin.replace(/^http/, 'ws')}; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
    })
    if (req.get('Host') !== new URL(origin).host || (req.get('Origin') && req.get('Origin') !== origin))
      return respondError(res, new ApiFailure(403, 'FORBIDDEN'))
    next()
  })
  server.post(
    ['/v1/attachments', '/v1/drive/files', '/v1/mail/drafts/:id/files'],
    async (req: Request, res: Response, next: NextFunction) => {
      if (!req.headers.cookie || !req.get('X-CSRF-Token') || req.headers.origin !== origin)
        return respondError(res, new ApiFailure(403, 'CSRF'))
      try {
        // Only somebody signed in gets one of the few places.
        const cookie = sessionCookie(req)
        res.locals.uploader = cookie && (await uploaderOf(seal('session', cookie)))
        if (!res.locals.uploader) throw new ApiFailure(401, 'UNAUTHENTICATED')
      } catch (error) {
        return respondError(res, error)
      }
      next()
    },
    receiveUpload,
  )
  server.put(
    ['/v1/admin/settings/logo', '/v1/me/photo'],
    (req: Request, res: Response, next: NextFunction) => {
      if (!req.headers.cookie || !req.get('X-CSRF-Token') || req.headers.origin !== origin)
        return respondError(res, new ApiFailure(403, 'CSRF'))
      next()
    },
    // The multipart envelope adds a little to the 1 MB image limit checked after parsing.
    express.raw({ type: 'multipart/form-data', limit: '1100kb', inflate: false }),
  )
  // A reply carries the original letter once, when its draft is made.
  app.use('/v1/mail/drafts', express.json({ limit: '1mb' }))
  app.use(express.json({ limit: '128kb' }))
  app.use((error: { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof ApiFailure) return respondError(res, error)
    respondError(res, new ApiFailure(error.status === 413 ? 413 : 400, 'BAD_REQUEST'))
  })
  // From the landing page, before anybody has an account. It needs no session, company or database.
  server.post('/inquiries', async (req: Request, res: Response) => {
    res.locals.op = 'sendInquiry'
    try {
      if (req.get('Origin') !== origin) throw new ApiFailure(403, 'FORBIDDEN')
      await sendInquiry(req.body, clientAddress(pilot, req.get('x-forwarded-for'), req.socket.remoteAddress))
      res.status(204).end()
    } catch (error) {
      // The visitor sees nothing, so an inquiry turned away by the limits is at least in the log.
      if (error instanceof ApiFailure && error.status === 429)
        console.error('Request failed', res.locals.requestId, res.locals.op, reason(error))
      respondError(res, error)
    }
  })
  // Only fingerprinted build files are public and immutable. The HTML,
  // authenticated responses and uploaded files retain no-store.
  server.use(
    '/assets',
    express.static(resolve(web, 'assets'), {
      index: false,
      redirect: false,
      setHeaders(response, file) {
        if (/-[\w-]{8}\.(?:woff2|css|js|svg|png|webp)$/.test(file))
          response.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
      },
    }),
  )
  // Installed apps check mingle.svg from another origin to see whether the server works. It must stay an image
  // here, and without `Cross-Origin-Resource-Policy: same-origin`: with that header a server error looks to
  // the apps like a lost internet connection (`packages/assets/app/index.js`).
  for (const file of ['notification-worker.js', 'app.webmanifest', 'mingle.svg']) {
    server.get('/' + file, (_req: Request, res: Response) => res.sendFile(file, { root: web }))
  }
  const landing = resolve(root, '../../sites/landing')
  // Treat only the requested file as the URL path. A checkout may itself be inside a dot directory.
  server.get('/', (_req: Request, res: Response) => res.sendFile('index.html', { root: landing }))
  server.use(express.static(landing, { index: false, redirect: false }))
  const watch = process.env.MINGLE_INSTANCE === 'watch'
  const product = watch ? '' : readFileSync(resolve(web, 'product.html'), 'utf8')
  const page = product.replace(
    '<html ',
    `<html data-release="${revision}" ${passwordLinksEnabled ? 'data-password-links="true" ' : ''}`,
  )
  server.get(['/login', '/app', '/admin', '/platform'], (_req: Request, res: Response) =>
    res.type('html').send(page),
  )
  server.get(['/signup', '/invite', '/reset'], (_req: Request, res: Response) => res.redirect(302, '/login'))
  const http: Server = app.getHttpServer()
  const sockets = connectSockets(http, pool, companyOf)
  notify = sockets.notify
  deliverMail = startMailDelivery(pool, notify)
  // In watch mode Vite owns the public loopback port and forwards the original Host and Origin.
  await app.listen(watch ? port + 3 : port, host)
  const stopNotifications = startNotificationWorker(pool)
  // A deployment or a restart asks first and kills after 30 seconds. What is under way gets to end.
  let finishing = false
  const finish = async () => {
    // Ctrl+C in development sends both signals.
    if (finishing) return
    finishing = true
    setTimeout(() => process.exit(1), 25000).unref()
    const closed = once(http, 'close')
    http.close()
    sockets.close()
    // A browser keeps its connection after the answer, so it is let go once nothing runs on it.
    setInterval(() => http.closeIdleConnections(), 200).unref()
    await Promise.all([closed, stopNotifications()])
    await pool.end()
    process.exit(0)
  }
  for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => void finish())
  startMailCleanup(pool)
  startDriveCleanup(pool)
  startAttendanceDays(pool, (events) => notify(events))
  if (watch) process.send?.('ready')
  console.log('Mingle', origin)
  if (passwordLinksEnabled) setInterval(() => void drainMail(pool), 15000).unref()
  setInterval(async () => {
    try {
      const { rows } = await pool.query<{ id: string }>('SELECT id FROM tenants')
      for (const { id } of rows) await tidy(pool, id)
    } catch (error) {
      console.error('Draft cleanup unavailable', reason(error))
    }
  }, 3600000).unref()
  setInterval(async () => {
    try {
      await orm.execute(sql`DELETE FROM sessions WHERE expires_at<now() OR idle_until<now()`)
      await orm.execute(sql`DELETE FROM login_attempts WHERE last_at<now()-interval '15 minutes'`)
      await orm.execute(sql`DELETE FROM tickets WHERE expires_at<now()`)
      await orm.execute(sql`DELETE FROM commands WHERE expires_at<now()`)
      if (passwordLinksEnabled)
        await orm.execute(
          sql`UPDATE accounts SET link_nonce=NULL,mail_due=NULL,link_expires=NULL WHERE link_expires<now()`,
        )
      await orm.execute(sql`DELETE FROM recovery_requests WHERE expires_at<now()`)
      await orm.execute(sql`DELETE FROM account_mails WHERE expires_at<now()`)
      await orm.execute(sql`DELETE FROM pilot_mail WHERE expires_at<now()`)
    } catch (error) {
      console.error('Expiry cleanup unavailable', reason(error))
    }
  }, 60000).unref()
}
start().catch((err) => {
  console.error('Failed to start', reason(err))
  process.exit(1)
})
