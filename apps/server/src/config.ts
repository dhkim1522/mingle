import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
export const root = resolve(__dirname, '..')
export const test = process.env.MINGLE_INSTANCE === 'test'
export const pilot = process.env.MINGLE_INSTANCE === 'pilot'
export const port = pilot ? Number(process.env.PORT || 10000) : test ? 49850 : 49840
export const host = pilot ? '0.0.0.0' : '127.0.0.1'
export const origin = pilot ? `https://${required('RENDER_EXTERNAL_HOSTNAME')}` : `http://${host}:${port}`
if (pilot && !/^https:\/\/[\w-]+\.onrender\.com$/.test(origin)) throw Error('Invalid pilot origin')
export const local = resolve(root, '.local', test ? 'test' : pilot ? 'pilot' : 'dev')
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
  port: port + 1,
  database: 'mingle',
  connectionTimeoutMillis: 4000,
  statement_timeout: 12000,
}
export function runtimeDb() {
  const { dbHost, project, password } = appSecrets()
  if (!pilot) return { ...pgConfig, user: 'mingle_runtime', password, max: 16 }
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
    connectionTimeoutMillis: 8000,
  }
}
