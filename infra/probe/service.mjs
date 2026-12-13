import { AwsClient } from 'aws4fetch'
import pg from 'pg'

const required = name => {
  if (!process.env[name]) throw Error('Missing ' + name)
  return process.env[name]
}

export const local = required('APP_ENV') === 'local'
if (!local && process.env.APP_ENV !== 'staging') throw Error('Unsupported probe environment')
const db = new URL(required('DATABASE_URL'))
const endpoint = new URL(required('S3_ENDPOINT'))
const bucket = required('S3_BUCKET')
if (!/^postgres(ql)?:$/.test(db.protocol) || db.search || db.hash ||
    endpoint.search || endpoint.hash || endpoint.username || endpoint.password ||
    !/^[a-z0-9-]{3,63}$/.test(bucket)) throw Error('Invalid dependency configuration')
if (local) {
  if (db.hostname !== 'postgres' || endpoint.href !== 'http://storage:9000/' ||
      bucket !== 'mingle-probe') throw Error('Unexpected local target')
} else if (endpoint.protocol !== 'https:' || !endpoint.hostname.endsWith('.supabase.co') ||
           !/\.supabase\.(co|com)$/.test(db.hostname) || db.username.split('.')[0] !== 'mingle_probe') {
  throw Error('Check staging endpoint and role')
}

export const pool = new pg.Pool({
  connectionString: db.href,
  ssl: local ? false : { rejectUnauthorized: true, ...(process.env.PG_CA_PEM ?
    { ca: process.env.PG_CA_PEM.replaceAll('\\n','\n') } : {}) },
  max: 2, connectionTimeoutMillis: 2400, query_timeout: 2500, idleTimeoutMillis: 15000
})
pool.on('error', () => console.error('{"event":"db_disconnected"}'))

const s3 = new AwsClient({
  accessKeyId: required('S3_ACCESS_KEY_ID'), secretAccessKey: required('S3_SECRET_ACCESS_KEY'),
  region: required('S3_REGION'), service: 's3', retries: 0
})
export function storage(method, key='', body, anonymous=false) {
  const url = endpoint.href.replace(/\/$/,'') + '/' + bucket + (key ? '/' + key : '')
  const options = { method, body, signal: AbortSignal.timeout(3000), redirect: 'error' }
  return anonymous ? fetch(url, options) : s3.fetch(url, options)
}

export async function readiness() {
  const [dbResult, objectResult] = await Promise.allSettled([
    pool.query('SELECT NOT rolsuper AND NOT rolbypassrls AS restricted FROM pg_roles WHERE rolname=current_user')
        .then(r => r.rows[0]?.restricted === true),
    storage('HEAD').then(r => r.ok)
  ])
  return { database: dbResult.value === true, storage: objectResult.value === true }
}
