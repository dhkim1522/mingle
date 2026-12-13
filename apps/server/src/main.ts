import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { All, Controller, Module, Req, Res } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import express, { type Request, type Response, type NextFunction } from 'express'
import { Pool } from 'pg'
import { authenticate, cookieName, none } from './auth'
import { run } from './commands'
import { appSecrets, host, origin, pgConfig, port, root } from './config'
import { route } from './contract'
import { type Access, ApiFailure, audit, bind, type Login, type Notice } from './core'
import { connectSockets } from './realtime'

const pool = new Pool({ ...pgConfig, user: 'mingle_runtime', password: appSecrets().password, max: 16 })
pool.on('error', () => console.error('Database connection interrupted'))
let notify: (events: Notice[]) => void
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
  if (issue.status === 503) console.error('Request failed', res.locals.requestId, code ?? 'UNAVAILABLE')
  res.status(issue.status).json({ code: issue.code, requestId: res.locals.requestId })
}
async function denied(ctx: Access) {
  if (ctx.surface !== 'platform' || !ctx.auth?.account_id) return
  const { db, auth } = ctx
  if (ctx.op === 'selectTenant') {
    await db.query(
      "INSERT INTO global_activity(owner_id,action,result) VALUES ($1,'tenantSelectionDenied','denied')",
      [auth.account_id],
    )
  } else if (auth.scope_id && auth.tenant_id) {
    ctx.scope = auth.scope_id
    await db.query('BEGIN')
    await bind(ctx, auth.tenant_id, false)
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
@Controller('v1')
class ApiController {
  @All('*route')
  async handle(@Req() req: Request, @Res() res: Response) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.execute(req, res)
      } catch (error) {
        // A PostgreSQL deadlock rolls the transaction back. No response or event has been sent.
        if ((error as { code?: string }).code !== '40P01' || attempt === 2) return respondError(res, error)
      }
    }
  }
  private async execute(req: Request, res: Response) {
    const definition = route(req)
    const db = await pool.connect()
    const ctx: Access = {
      ...definition,
      db,
      tenant: '',
      member: '',
      roles: none,
      requestId: res.locals.requestId,
      events: [],
      source: req.socket.remoteAddress ?? host,
      sid: '',
      auth: undefined as unknown as Login,
    }
    try {
      await db.query('BEGIN')
      const response = (await authenticate(ctx, req, definition.access)) ?? (await run(ctx, req))
      definition.assertResult(response)
      await db.query('COMMIT')
      if (ctx.events.length) notify(ctx.events)
      if (ctx.cookie !== undefined)
        res.cookie(cookieName(ctx.surface), ctx.cookie, {
          secure: true,
          httpOnly: true,
          sameSite: 'lax',
          path: '/',
          ...(ctx.cookie ? {} : { maxAge: 0 }),
        })
      const etag = (response.body as { etag?: string } | undefined)?.etag
      if (etag) res.setHeader('ETag', etag)
      res.status(response.status).json(response.body)
    } catch (error) {
      await db.query('ROLLBACK')
      if (error instanceof ApiFailure)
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
  const web = resolve(root, '../web/dist-product')
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.locals.requestId = randomUUID()
    res.set({
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://${host}:${port}; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
    })
    if (req.get('Host') !== new URL(origin).host || (req.get('Origin') && req.get('Origin') !== origin))
      return respondError(res, new ApiFailure(403, 'FORBIDDEN'))
    next()
  })
  app.use(express.json({ limit: '128kb' }))
  app.use((error: { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
    respondError(res, new ApiFailure(error.status === 413 ? 413 : 400, 'BAD_REQUEST'))
  })
  server.use('/assets', express.static(resolve(web, 'assets'), { index: false, redirect: false }))
  server.get(
    ['/', '/login', '/app', '/admin', '/platform', '/reset', '/invite'],
    (_req: Request, res: Response) => res.sendFile(resolve(web, 'product.html')),
  )
  notify = connectSockets(app.getHttpServer(), pool)
  await app.listen(port, host)
  console.log('Mingle', origin)
  setInterval(async () => {
    try {
      await orm.execute(sql`DELETE FROM sessions WHERE expires_at<now() OR idle_until<now()`)
      await orm.execute(sql`DELETE FROM tickets WHERE expires_at<now()`)
      await orm.execute(sql`DELETE FROM commands WHERE expires_at<now()`)
      await orm.execute(sql`DELETE FROM resets WHERE expires_at<now()`)
    } catch {
      console.error('Expiry cleanup unavailable')
    }
  }, 60000).unref()
}
start().catch((err) => {
  console.error('Failed to start', err.code ?? err.name)
  process.exit(1)
})
