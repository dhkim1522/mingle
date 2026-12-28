import { randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import type { Notice } from './core'
import { roomParticipant } from './groups'
import { type FailureReason, sendOutside } from './mail-outbound'
import { persistEvents } from './realtime'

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
  // Look before locking, so an empty queue never holds up the company.
  const due = await db.query(
    "SELECT 1 FROM mail_messages WHERE tenant_id=$1 AND state='queued' AND due_at<=clock_timestamp() LIMIT 1",
    [tenant],
  )
  if (!due.rowCount) return
  // The same company lock as every write: a colleague suspended just before gets nothing, and realtime
  // positions are committed in order. A suspended company keeps its mail waiting until it resumes.
  const active = await db.query("SELECT 1 FROM tenants WHERE id=$1 AND state='active' FOR UPDATE", [tenant])
  if (!active.rowCount) return
  const {
    rows: [mail],
  } = await db.query<{ id: string; sender_id: string }>(
    `SELECT id,sender_id FROM mail_messages WHERE tenant_id=$1 AND state='queued' AND due_at<=clock_timestamp()
     ORDER BY due_at,id LIMIT 1`,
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
  const changed = new Set([mail.sender_id])
  for (const { position, address } of recipients) {
    const person = people.get(address)
    let reason: FailureReason | null = null
    if (person) {
      await db.query(
        `INSERT INTO mail_entries(tenant_id,member_id,message_id,origin,folder) VALUES($1,$2,$3,'received','inbox')
         ON CONFLICT (tenant_id,member_id,message_id,origin) DO NOTHING`,
        [tenant, person.id, mail.id],
      )
      changed.add(person.id)
    } else if (domains.has(address.slice(address.lastIndexOf('@') + 1))) reason = 'notFound'
    else {
      const result = sendOutside({ messageId: mail.id, address })
      if (!result.sent) reason = result.reason
    }
    await db.query(
      `UPDATE mail_recipients SET state=$4,reason=$5,member_id=$6 WHERE tenant_id=$1 AND message_id=$2 AND position=$3`,
      [tenant, mail.id, position, reason ? 'failed' : 'delivered', reason, person?.id],
    )
  }
  await db.query("UPDATE mail_messages SET state='sent',due_at=NULL WHERE tenant_id=$1 AND id=$2", [
    tenant,
    mail.id,
  ])
  const events = [...changed].map((id) => mailChanged(tenant, id))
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
  const db = await pool.connect()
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
      console.error('Mail delivery postponed', (error as { code?: string }).code ?? 'UNAVAILABLE')
      if (!id) return
      // One mail that cannot be delivered must not hold back the ones behind it.
      await transaction(pool, tenant, (db) =>
        db.query(
          `UPDATE mail_messages SET due_at=clock_timestamp()+interval '1 minute'
           WHERE tenant_id=$1 AND id=$2 AND state='queued'`,
          [tenant, id],
        ),
      )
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
    } catch {
      console.error('Mail queue unavailable')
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
