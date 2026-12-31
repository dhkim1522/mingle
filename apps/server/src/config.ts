import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
export const root = resolve(__dirname, '..')
export const test = process.env.MINGLE_INSTANCE === 'test'
export const passwordLinksEnabled = process.env.MINGLE_PASSWORD_LINKS_ENABLED === 'true'
export const pilot = process.env.MINGLE_INSTANCE === 'pilot'
export function databaseMode(env = process.env) {
  const mode = env.MINGLE_DB ?? (env.CI === 'true' || env.GITHUB_ACTIONS === 'true' ? 'docker' : 'local')
  if (mode !== 'local' && mode !== 'docker') throw Error('MINGLE_DB에는 local 또는 docker를 지정하세요.')
  return mode
}
export const docker = !pilot && databaseMode() === 'docker'
function localPort(name: string, fallback: number) {
  if (pilot || !process.env[name]) return fallback
  const value = Number(process.env[name])
  if (docker || !Number.isInteger(value) || value < 49900 || value > 65530 || value % 5)
    throw Error('Invalid ' + name)
  return value
}
export const testPort = localPort('MINGLE_TEST_PORT', 49850)
const devPort = test ? 49840 : localPort('MINGLE_DEV_PORT', 49840)
if (!pilot && devPort === testPort) throw Error('Separate development and test ports required')
export const port = pilot ? Number(process.env.PORT || 10000) : test ? testPort : devPort
export const host = pilot ? '0.0.0.0' : '127.0.0.1'
// Never derive the public origin from request headers. Only one canonical HTTPS
// origin is allowed, with no path, credentials, port, wildcard or alternate host.
export function pilotSettings(env: NodeJS.ProcessEnv) {
  const custom = env.MINGLE_PUBLIC_ORIGIN !== undefined || env.MINGLE_RELEASE_SHA !== undefined
  const url = custom ? env.MINGLE_PUBLIC_ORIGIN : `https://${env.RENDER_EXTERNAL_HOSTNAME}`
  const sha = custom ? env.MINGLE_RELEASE_SHA : env.RENDER_GIT_COMMIT
  if (
    !url ||
    url.length > 261 ||
    !/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(url) ||
    new URL(url).origin !== url ||
    (!custom && !/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(url))
  )
    throw Error('Invalid pilot origin')
  if (!sha || !/^[0-9a-f]{40}$/.test(sha)) throw Error('Invalid pilot release')
  return { origin: url, release: sha.slice(0, 12) }
}
// Render appends the address it saw, so only the last entry counts. Earlier entries come from the
// client, and outside the pilot the header is not read at all.
export const clientAddress = (behindProxy: boolean, forwarded?: string, socket?: string) =>
  (behindProxy ? forwarded?.split(',').at(-1)?.trim() : undefined) ?? socket ?? host
export const { origin, release } = pilot
  ? pilotSettings(process.env)
  : { origin: `http://${host}:${port}`, release: 'local' }
export function localDirectory(instance: 'dev' | 'test') {
  if (docker) return resolve(root, '.local', instance)
  const dir = resolve(root, '.local', 'native', instance)
  if (instance === 'dev') return dir
  // Only the runner's disposable directory may be removed by test teardown.
  const run = required('MINGLE_TEST_RUN')
  if (!/^[a-f0-9]{32}$/.test(run)) throw Error('Invalid local test run')
  return resolve(dir, run)
}
export const local = pilot ? resolve(root, '.local', 'pilot') : localDirectory(test ? 'test' : 'dev')
export function required(name: string) {
  const value = process.env[name]
  if (!value) throw Error('Missing setting ' + name)
  return value
}
interface Settings {
  password: string
  signing: string
  dbHost?: string
  project?: string
}
export function appSecrets(): Settings {
  return JSON.parse(
    pilot
      ? Buffer.from(required('MINGLE_WEB'), 'base64url').toString('utf8')
      : readFileSync(resolve(local, 'runtime.json'), 'utf8'),
  )
}
export const pgConfig = {
  host,
  port: !test && !docker ? port + 4 : port + 1,
  database: 'mingle',
  connectionTimeoutMillis: 4000,
  statement_timeout: 12000,
}
/** Somebody else's work may hold a request up twice this long at most. It fails then, and can be
 * sent again. PostgreSQL counts anew for each of two steps: the queue, and then the one who holds the lock. */
export const lockTimeout = 3000
export function runtimeDb() {
  const { dbHost, project, password } = appSecrets()
  if (!pilot) return { ...pgConfig, user: 'mingle_runtime', password, max: 16, lock_timeout: lockTimeout }
  if (
    !dbHost ||
    !project ||
    !/^[a-z0-9-]+\.pooler\.supabase\.com$/.test(dbHost) ||
    !/^[a-z]{20}$/.test(project)
  )
    throw Error('Invalid pooler')
  return {
    host: dbHost,
    port: 5432,
    database: 'postgres',
    user: `mingle_runtime.${project}`,
    password,
    max: 6,
    // Reuse authenticated TLS connections across short pauses between pages.
    idleTimeoutMillis: 120_000,
    ssl: {
      ca: readFileSync(resolve(root, '../../infra/probe/supabase-root-2021.crt'), 'utf8'),
      rejectUnauthorized: true,
    },
    statement_timeout: 18000,
    lock_timeout: lockTimeout,
    connectionTimeoutMillis: 8000,
  }
}
