import { Pool } from 'pg'
import { pilot, runtimeDb } from './config'
import { reason } from './failure'
import { connectDb } from './login-timing'
import { fail, seal } from './core'
import type { Owner } from './transfers'

// Authentication failures roll back API transactions. Use an independent auto-commit
// connection so a rollback (or a second web process) cannot reset the sliding window.
const limiter = new Pool({
  ...runtimeDb(),
  max: 2,
  allowExitOnIdle: true,
  onConnect: async (db) => {
    if (pilot) await db.query('SET search_path=mingle_release,pg_temp')
  },
})
limiter.on('error', (error) => console.error('Login limiter unavailable', reason(error)))
limiter.on('connect', (db) => db.on('error', () => {})) // As in main.ts: lost while in use.

/** For short questions that never wait for a lock, so they are answered whatever the companies are doing. */
export const quick: Pick<Pool, 'query'> = limiter

const companies = new Map<string, string>()
/**
 * Whose connections a request counts towards, before it has one. This is not who may do what. Requests of
 * nobody signed in to a company, such as signing in, count together.
 */
export async function companyOf(session: string) {
  const known = companies.get(session)
  if (known !== undefined) return known
  const { rows } = await quick.query<{ tenant: string | null }>(
    "SELECT tenant_id AS tenant FROM sessions WHERE digest=$1 AND surface='app'",
    [session],
  )
  const tenant = rows[0]?.tenant
  if (!tenant) return ''
  if (companies.size >= 5000) companies.delete(companies.keys().next().value as string)
  companies.set(session, tenant)
  return tenant
}

/** The account name somebody signs in with. The part after the @ may be left out. */
export function loginEmail(input: string) {
  const id = input.toLowerCase()
  return id.includes('@') ? id : id + '@mingle.test'
}
/** The same for signing in and password links, which have no session yet but wait for that company as well. */
export async function companyOfAccount({ email, token }: { email?: unknown; token?: unknown }) {
  const nonce = typeof token === 'string' ? token.split('.')[0] : ''
  if (typeof email !== 'string' && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(nonce)) return ''
  const { rows } = await quick.query<{ company: string | null }>(
    `SELECT company_id AS company FROM accounts WHERE ${typeof email === 'string' ? 'email' : 'link_nonce'}=$1
     AND NOT archived LIMIT 2`,
    [typeof email === 'string' ? loginEmail(email) : nonce],
  )
  return (rows.length === 1 && rows[0].company) || ''
}

/** Who is sending a file, asked before any of it is read. Whether they may is judged with the request. */
export async function uploaderOf(session: string): Promise<Owner | undefined> {
  const { rows } = await quick.query<Owner>(
    `SELECT tenant_id AS company,account_id AS person FROM sessions
     WHERE digest=$1 AND surface='app' AND managed AND member_id IS NOT NULL
       AND expires_at>clock_timestamp() AND idle_until>clock_timestamp()`,
    [session],
  )
  return rows[0]
}

async function claimQuery<T extends Record<string, unknown>>(text: string, values: unknown[]) {
  const db = await connectDb(limiter)
  try {
    const result = await db.query<T>(text, values)
    db.release()
    return result
  } catch (error) {
    db.release(true)
    throw error
  }
}

// A row update serializes claims for the same bucket. Only keep recent attempts.
const claim = (bucket: string, maximum: string) => `INSERT INTO login_attempts(bucket,attempts,last_at)
     ${bucket}
     ON CONFLICT(bucket) DO UPDATE SET
       attempts=array(SELECT t FROM unnest(login_attempts.attempts) t
         WHERE t > clock_timestamp()-interval '15 minutes') || ARRAY[clock_timestamp()],
       last_at=clock_timestamp()
     WHERE cardinality(login_attempts.attempts)<${maximum}
       OR login_attempts.attempts[1]<=clock_timestamp()-interval '15 minutes'
     RETURNING last_at::text AS stamp,attempts[cardinality(attempts)]::text AS attempt`

export async function reserve(key: string, maximum: number, code = 'RATE_LIMIT') {
  const result = await claimQuery(claim('VALUES($1,ARRAY[clock_timestamp()],clock_timestamp())', '$2'), [
    seal('rate-v1', key),
    maximum,
  ])
  if (!result.rowCount) fail(429, code)
}

// Claim the source before the account in one round trip. A blocked source never
// uses up an account's attempts, and an attempt on a blocked account still counts for its source.
// Both are counted before the password is checked, so that guesses sent at once cannot pass the limit together.
export async function reserveLogin(source: string, key: string) {
  const bucket = seal('rate-v1', key)
  const from = seal('rate-v1', `login:${source}`)
  const result = await claimQuery<{ stamp: string; attempt: string }>(
    `WITH source AS (${claim('VALUES($1,ARRAY[clock_timestamp()],clock_timestamp())', '300')})
     , account AS (${claim('SELECT $2,ARRAY[clock_timestamp()],clock_timestamp() FROM source', '5')})
     SELECT account.stamp,source.attempt FROM account,source`,
    [from, bucket],
  )
  if (!result.rowCount) fail(429, 'RATE_LIMIT')
  // A concurrent later failure must survive confirmation of this attempt.
  return async () => {
    // A whole office signs in from one address. Only its wrong passwords count, and those of others stay.
    // The list is never empty. The source comes first, in the order an attempt takes the two.
    await claimQuery(
      `WITH source AS MATERIALIZED (
         UPDATE login_attempts SET attempts=coalesce(nullif(array_remove(attempts,$2::timestamptz),'{}'),
           ARRAY['-infinity'::timestamptz]) WHERE bucket=$1 RETURNING 1)
       DELETE FROM login_attempts WHERE bucket=$3 AND last_at<=$4::timestamptz
         AND (SELECT count(*) FROM source)>=0`,
      [from, result.rows[0].attempt, bucket, result.rows[0].stamp],
    )
  }
}
