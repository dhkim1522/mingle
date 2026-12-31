import { randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { connectFor } from './connections'
import type { Notice } from './core'
import { reason } from './failure'
import { roomParticipant } from './groups'
import { type FailureReason, sendOutside } from './mail-outbound'
import { persistEvents } from './realtime'

/** A delivery that fails is tried again after 1, 2, 4, ... minutes. The seventh failure, about an hour after
 * the first, is the last: the sender is told instead of waiting without end. */
const maxAttempts = 7

/** How long a sent mail can still be taken back. The message that offers it stays a little shorter. */
export const undoTime = 10000

type Person = { address: string; id: string; name: string }
/** Colleagues who can receive mail now. Suspended, departed and not yet signed-in people cannot. */
export async function colleagues(db: PoolClient, tenant: string, addresses?: string[]) {
  const { rows } = await db.query<Person>(
    `SELECT a.email AS address,m.id,m.display_name AS name FROM members m
     JOIN accounts a ON a.id=m.account_id AND a.company_id=m.tenant_id AND a.surface='app'
     WHERE m.tenant_id=$1 AND ($2::text[] IS NULL OR a.email=ANY($2::text[])) AND ${roomParticipant}
     ORDER BY m.display_name,m.id`,
    [tenant, addresses],
  )
  return new Map(rows.map((row) => [row.address, row]))
}
async function ownDomains(db: PoolClient, tenant: string) {
  const { rows } = await db.query<{ domain: string }>(
    `SELECT unnest(ARRAY[domain,CASE WHEN domain_verified THEN custom_domain END]) AS domain FROM tenants WHERE id=$1`,
    [tenant],
  )
  return new Set(rows.map((row) => row.domain))
}

/** Delivers the oldest due mail of one company. Returns who to tell, or nothing when no mail is due. */
async function deliverNext(db: PoolClient, tenant: string, picked: (id: string) => void) {
  // Look before locking: the queue is nearly always empty.
  const due = await db.query(
    "SELECT 1 FROM mail_messages WHERE tenant_id=$1 AND state='queued' AND due_at<=clock_timestamp() LIMIT 1",
    [tenant],
  )
  if (!due.rowCount) return
  // Nobody is suspended meanwhile, and a colleague suspended just before gets nothing. A suspended company keeps
  // its mail waiting until it resumes.
  const active = await db.query("SELECT 1 FROM tenants WHERE id=$1 AND state='active' FOR KEY SHARE", [
    tenant,
  ])
  if (!active.rowCount) return
  // One that is being taken back, or delivered by another server, is left to them.
  const {
    rows: [mail],
  } = await db.query<{ id: string; sender_id: string }>(
    `SELECT id,sender_id FROM mail_messages WHERE tenant_id=$1 AND state='queued' AND due_at<=clock_timestamp()
     ORDER BY due_at,id LIMIT 1 FOR NO KEY UPDATE SKIP LOCKED`,
    [tenant],
  )
  if (!mail) return
  picked(mail.id)
  const { rows: recipients } = await db.query<{ position: number; address: string }>(
    `SELECT position,address FROM mail_recipients WHERE tenant_id=$1 AND message_id=$2 AND state='pending'
     ORDER BY position`,
    [tenant, mail.id],
  )
  const people = await colleagues(
    db,
    tenant,
    recipients.map((r) => r.address),
  )
  const domains = await ownDomains(db, tenant)
  const reasonFor = (address: string): FailureReason | null => {
    if (people.has(address)) return null
    if (domains.has(address.slice(address.lastIndexOf('@') + 1))) return 'notFound'
    const result = sendOutside({ messageId: mail.id, address })
    return result.sent ? null : result.reason
  }
  // One statement each, however many recipients.
  await db.query(
    // The notice only carries a push, so it is written for people with a device that wants mail.
    `WITH received AS (
       INSERT INTO mail_entries(tenant_id,member_id,message_id,origin,folder)
       SELECT $1,member,$2,'received','inbox' FROM unnest($3::text[]) AS member
       ON CONFLICT (tenant_id,member_id,message_id,origin) DO NOTHING RETURNING id,member_id)
     INSERT INTO notices(tenant_id,member_id,kind,target_id,category)
     SELECT $1,r.member_id,'mail',r.id,'mail' FROM received r WHERE r.member_id<>$4 AND EXISTS (
       SELECT 1 FROM push_subscriptions s JOIN notification_devices d USING(tenant_id,member_id,device_id)
       WHERE s.tenant_id=$1 AND s.member_id=r.member_id AND 'mail'=ANY(d.enabled_types))`,
    [tenant, mail.id, [...people.values()].map((p) => p.id), mail.sender_id],
  )
  await db.query(
    `UPDATE mail_recipients r SET state=CASE WHEN d.reason IS NULL THEN 'delivered' ELSE 'failed' END,
       reason=d.reason,member_id=d.member_id
     FROM unnest($3::int[],$4::text[],$5::text[]) AS d(position,reason,member_id)
     WHERE r.tenant_id=$1 AND r.message_id=$2 AND r.position=d.position`,
    [
      tenant,
      mail.id,
      recipients.map((r) => r.position),
      recipients.map((r) => reasonFor(r.address)),
      recipients.map((r) => people.get(r.address)?.id ?? null),
    ],
  )
  await db.query("UPDATE mail_messages SET state='sent',due_at=NULL WHERE tenant_id=$1 AND id=$2", [
    tenant,
    mail.id,
  ])
  const changed = new Set([mail.sender_id, ...[...people.values()].map((p) => p.id)])
  const events = [...changed].map((id) => mailChanged(tenant, id))
  await persistEvents(db, tenant, events)
  return events
}
/** Puts a mail that could not be delivered off, or gives it up. Returns who to tell. */
async function postpone(db: PoolClient, tenant: string, id: string) {
  await db.query('SELECT 1 FROM tenants WHERE id=$1 FOR KEY SHARE', [tenant])
  const { rows } = await db.query<{ sender_id: string; given_up: boolean }>(
    `UPDATE mail_messages SET attempts=attempts+1,
       state=CASE WHEN attempts+1<$3 THEN 'queued' ELSE 'sent' END,
       due_at=CASE WHEN attempts+1<$3 THEN clock_timestamp()+interval '1 minute'*power(2,attempts) END
     WHERE tenant_id=$1 AND id=$2 AND state='queued' RETURNING sender_id,state='sent' AS given_up`,
    [tenant, id, maxAttempts],
  )
  if (!rows[0]?.given_up) return []
  await db.query(
    `UPDATE mail_recipients SET state='failed',reason='undelivered'
     WHERE tenant_id=$1 AND message_id=$2 AND state='pending'`,
    [tenant, id],
  )
  const events = [mailChanged(tenant, rows[0].sender_id)]
  await persistEvents(db, tenant, events)
  return events
}
/** Tells one person's own tabs to read the mailbox again. It carries no mail id. */
export const mailChanged = (tenant: string, memberId: string): Notice => ({
  tenant,
  type: 'mail.changed',
  eventId: randomUUID(),
  resourceId: 'mailbox',
  version: 1,
  audience: { memberId },
})

async function transaction<T>(pool: Pool, tenant: string, run: (db: PoolClient) => Promise<T>) {
  const db = await connectFor(pool, tenant)
  try {
    await db.query('BEGIN')
    await db.query("SELECT set_config('mingle.tenant',$1,true),set_config('mingle.mailbox','*',true)", [
      tenant,
    ])
    const result = await run(db)
    await db.query('COMMIT')
    return result
  } catch (error) {
    await db.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    db.release()
  }
}
async function deliverCompany(pool: Pool, tenant: string, delivered: (events: Notice[]) => void) {
  for (;;) {
    let id = ''
    try {
      const events = await transaction(pool, tenant, (db) =>
        deliverNext(db, tenant, (found) => {
          id = found
        }),
      )
      if (!events) return
      delivered(events)
    } catch (error) {
      console.error('Mail delivery postponed', reason(error))
      if (!id) return
      // One mail that cannot be delivered must not hold back the ones behind it.
      const failed = id
      const events = await transaction(pool, tenant, (db) => postpone(db, tenant, failed))
      if (events.length) delivered(events)
    }
  }
}

/** Returns a function that delivers one company's mail right away. A poll picks up what a restart left. */
export function startMailDelivery(pool: Pool, delivered: (events: Notice[]) => void) {
  const running = new Set<string>()
  const again = new Set<string>()
  const deliver = async (tenant: string) => {
    if (running.has(tenant)) {
      again.add(tenant)
      return
    }
    running.add(tenant)
    try {
      do {
        again.delete(tenant)
        await deliverCompany(pool, tenant, delivered)
      } while (again.has(tenant))
    } catch (error) {
      console.error('Mail queue unavailable', reason(error))
    } finally {
      running.delete(tenant)
    }
  }
  setInterval(async () => {
    const companies = await pool
      .query<{ id: string }>("SELECT id FROM tenants WHERE state='active'")
      .catch(() => undefined)
    for (const { id } of companies?.rows ?? []) await deliver(id)
  }, 15000).unref()
  return deliver
}
