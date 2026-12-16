import { Pool } from 'pg'
import { pilot, runtimeDb } from './config'
import { hashConcurrency } from './password'
import { connectDb } from './login-timing'
import { fail, seal } from './core'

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
limiter.on('error', () => console.error('Login limiter unavailable'))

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

export async function reserve(key: string, maximum: number) {
  const bucket = seal('rate-v1', key)
  // A row update serializes claims for the same bucket. Only keep recent attempts.
  const result = await claimQuery<{ stamp: string }>(
    `INSERT INTO login_attempts(bucket,attempts,last_at)
     VALUES($1,ARRAY[clock_timestamp()],clock_timestamp())
     ON CONFLICT(bucket) DO UPDATE SET
       attempts=array(SELECT t FROM unnest(login_attempts.attempts) t
         WHERE t > clock_timestamp()-interval '15 minutes') || ARRAY[clock_timestamp()],
       last_at=clock_timestamp()
     WHERE cardinality(login_attempts.attempts)<$2
       OR login_attempts.attempts[1]<=clock_timestamp()-interval '15 minutes'
     RETURNING last_at::text AS stamp`,
    [bucket, maximum],
  )
  if (!result.rowCount) fail(429, 'RATE_LIMIT')
  // A concurrent later failure must survive confirmation of this attempt.
  return async () => {
    await claimQuery('DELETE FROM login_attempts WHERE bucket=$1 AND last_at<=$2::timestamptz', [
      bucket,
      result.rows[0].stamp,
    ])
  }
}

const waiting: Array<() => void> = []
let active = 0
// Wait for the memory-hard password check before reserving a business connection.
// Other users can still read their workspace while a whole company signs in.
export async function loginSlot() {
  if (active >= hashConcurrency + 1) {
    if (waiting.length >= 128) fail(503, 'LOGIN_BUSY')
    await new Promise<void>((resolve) => waiting.push(resolve))
  } else active++
  return () => {
    const next = waiting.shift()
    if (next) next()
    else active--
  }
}
