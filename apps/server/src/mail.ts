import { randomUUID } from 'node:crypto'
import type { Schema } from '@mingle/contracts'
import { type Access, audit, empty, fail, ok, one, type Reply, same, seal } from './core'
import { storedFile } from './files'
import { colleagues, mailChanged } from './mail-delivery'
import type { FailureReason } from './mail-outbound'
import { removeObject } from './objects'

type Entry = {
  id: string
  message_id: string
  origin: 'sent' | 'received'
  folder: Schema['MailFolder']
  at: Date
  read: boolean
  sender_id: string | null
  from_name: string
  from_address: string
  subject: string
  state: 'draft' | 'queued' | 'sent'
}
type Recipient = {
  message_id: string
  kind: 'to' | 'cc' | 'bcc'
  name: string
  address: string
  member_id: string | null
  state: 'pending' | 'delivered' | 'failed'
  reason: FailureReason | null
}
// Every read starts from the caller's own entry; a mail id alone opens nothing.
const entries = `SELECT e.id,e.message_id,e.origin,e.folder,e.at,e.read_at IS NOT NULL AS read,m.sender_id,
  m.from_name,m.from_address,m.subject,m.state FROM mail_entries e
  JOIN mail_messages m ON m.tenant_id=e.tenant_id AND m.id=e.message_id
  WHERE e.tenant_id=$1 AND e.member_id=$2`

const person = (row: Pick<Recipient, 'name' | 'address' | 'member_id'>): Schema['MailPerson'] => ({
  name: row.name,
  address: row.address,
  ...(row.member_id ? { memberId: row.member_id } : {}),
})
const sender = (row: Entry) =>
  person({ name: row.from_name, address: row.from_address, member_id: row.sender_id })
const failures = (row: Entry, list: Recipient[]): Schema['MailFailure'][] =>
  row.origin === 'sent'
    ? list.flatMap((r) => (r.reason ? [{ address: r.address, reason: r.reason }] : []))
    : []

/** Blind copies and delivery results belong to the sent copy only, also when a person writes to themselves. */
async function recipients(ctx: Access, rows: Entry[]) {
  const { rows: found } = await ctx.db.query<Recipient>(
    `SELECT message_id,kind,name,address,member_id,state,reason FROM mail_recipients
     WHERE tenant_id=$1 AND message_id=ANY($2::text[]) ORDER BY message_id,position`,
    [ctx.tenant, rows.map((r) => r.message_id)],
  )
  return new Map(
    rows.map((row) => [
      row.id,
      found.filter((r) => r.message_id === row.message_id && (row.origin === 'sent' || r.kind !== 'bcc')),
    ]),
  )
}
async function items(ctx: Access, rows: Entry[]): Promise<Schema['MailItem'][]> {
  if (!rows.length) return []
  const people = await recipients(ctx, rows)
  const { rows: files } = await ctx.db.query<{ message_id: string }>(
    `SELECT DISTINCT message_id FROM mail_files WHERE tenant_id=$1 AND message_id=ANY($2::text[]) AND state='clean'`,
    [ctx.tenant, rows.map((r) => r.message_id)],
  )
  const attached = new Set(files.map((f) => f.message_id))
  return rows.map((row) => {
    const list = people.get(row.id) ?? []
    return {
      id: row.id,
      folder: row.folder,
      sent: row.origin === 'sent',
      from: sender(row),
      to: list.slice(0, 3).map(person),
      recipientCount: list.length,
      subject: row.subject,
      at: row.at.toISOString(),
      read: row.read,
      hasFiles: attached.has(row.message_id),
      failed: failures(row, list).length > 0,
    }
  })
}

function paging(ctx: Access, ...scope: unknown[]) {
  const limit = Number(ctx.query.limit ?? 30)
  const token = (id: string) =>
    `${id}.${seal('mail', ctx.sid, ctx.tenant, ctx.member, ctx.auth.permission_version, ctx.op, scope, limit, id)}`
  const { cursor } = ctx.query
  const after = cursor?.slice(0, Math.max(0, cursor.lastIndexOf('.')))
  if (cursor && (!after || !same(cursor, token(after)))) fail(400, 'INVALID_CURSOR')
  return {
    limit,
    after: after ?? null,
    async page(rows: Entry[]) {
      return {
        items: await items(ctx, rows.slice(0, limit)),
        nextCursor: rows.length > limit ? token(rows[limit - 1].id) : null,
      }
    },
  }
}
// A mail moved to another folder between two pages still marks the place, because its time never changes.
const older = (cursor: string, limit: string) => `AND (${cursor}::text IS NULL OR (e.at,e.id) <
    (SELECT c.at,c.id FROM mail_entries c WHERE c.tenant_id=$1 AND c.member_id=$2 AND c.id=${cursor}))
  ORDER BY e.at DESC,e.id DESC LIMIT ${limit}`

async function list(ctx: Access) {
  const { folder } = ctx.query
  const { limit, after, page } = paging(ctx, folder)
  const { rows } = await ctx.db.query<Entry>(`${entries} AND e.folder=$3 ${older('$4', '$5')}`, [
    ctx.tenant,
    ctx.member,
    folder,
    after,
    limit + 1,
  ])
  return ok(await page(rows))
}
async function search(ctx: Access) {
  const keyword = (ctx.body as Schema['MailSearch']).keyword.trim()
  if (!keyword) fail(422, 'INVALID_INPUT')
  const { limit, after, page } = paging(ctx, keyword)
  // A blind copy may only be found in the sent copy; otherwise a match would give the hidden person away.
  const found = `${entries} AND (strpos(lower(m.subject),lower($3))>0 OR strpos(lower(m.body),lower($3))>0
    OR strpos(lower(m.from_name),lower($3))>0 OR strpos(lower(m.from_address),lower($3))>0
    OR EXISTS (SELECT 1 FROM mail_recipients r WHERE r.tenant_id=e.tenant_id AND r.message_id=e.message_id
      AND (r.kind<>'bcc' OR e.origin='sent')
      AND (strpos(lower(r.name),lower($3))>0 OR strpos(r.address,lower($3))>0)))`
  const { rows } = await ctx.db.query<Entry>(`${found} ${older('$4', '$5')}`, [
    ctx.tenant,
    ctx.member,
    keyword,
    after,
    limit + 1,
  ])
  const { total } = await one<{ total: number }>(
    ctx.db,
    `SELECT count(*)::int AS total FROM (${found}) hits`,
    [ctx.tenant, ctx.member, keyword],
  )
  return ok({ ...(await page(rows)), total })
}
async function counts(ctx: Access) {
  return ok(
    await one(
      ctx.db,
      `SELECT count(*) FILTER (WHERE folder='inbox' AND read_at IS NULL)::int AS unread,
        count(*) FILTER (WHERE folder='drafts')::int AS drafts
       FROM mail_entries WHERE tenant_id=$1 AND member_id=$2 AND folder IN ('inbox','drafts')`,
      [ctx.tenant, ctx.member],
    ),
  )
}
async function detail(ctx: Access, id: string): Promise<Schema['Mail']> {
  const row = await one<Entry>(ctx.db, `${entries} AND e.id=$3`, [ctx.tenant, ctx.member, id])
  const { body, html } = await one<{ body: string; html: string | null }>(
    ctx.db,
    'SELECT body,html FROM mail_messages WHERE tenant_id=$1 AND id=$2',
    [ctx.tenant, row.message_id],
  )
  const people = (await recipients(ctx, [row])).get(row.id) ?? []
  const { rows: files } = await ctx.db.query<Schema['MailFile']>(
    `SELECT id,filename AS name,bytes AS "sizeBytes" FROM mail_files
     WHERE tenant_id=$1 AND message_id=$2 AND state='clean' ORDER BY created_at,id`,
    [ctx.tenant, row.message_id],
  )
  const kind = (name: Recipient['kind']) => people.filter((r) => r.kind === name).map(person)
  const mine = row.origin === 'sent'
  return {
    id: row.id,
    folder: row.folder,
    sent: mine,
    from: sender(row),
    to: kind('to'),
    cc: kind('cc'),
    ...(mine
      ? { bcc: kind('bcc'), delivering: row.state === 'queued', failures: failures(row, people) }
      : {}),
    subject: row.subject,
    body,
    ...(html === null ? {} : { html }),
    files,
    at: row.at.toISOString(),
    read: row.read,
  }
}

/** The same limit covers to, cc and bcc together. */
const maxRecipients = 100
async function send(ctx: Access) {
  const input = ctx.body as Schema['MailInput']
  const chosen = new Map<string, { kind: Recipient['kind']; name: string }>()
  // An address given twice is one recipient, in the most visible place it was given.
  for (const kind of ['to', 'cc', 'bcc'] as const)
    for (const { address, name } of input[kind] ?? []) {
      const key = address.toLowerCase()
      if (!chosen.has(key)) chosen.set(key, { kind, name: name?.trim() || key })
    }
  if (!chosen.size) fail(422, 'NO_RECIPIENT')
  if (chosen.size > maxRecipients) fail(422, 'TOO_MANY_RECIPIENTS')
  const addresses = [...chosen.keys()]
  const people = await colleagues(ctx.db, ctx.tenant, addresses)
  const message = randomUUID()
  const entry = randomUUID()
  await ctx.db.query(
    `INSERT INTO mail_messages(tenant_id,id,sender_id,from_name,from_address,subject,body,state,due_at)
     SELECT m.tenant_id,$3,m.id,m.display_name,a.email,$4,$5,'queued',clock_timestamp()
     FROM members m JOIN accounts a ON a.id=m.account_id WHERE m.tenant_id=$1 AND m.id=$2`,
    [ctx.tenant, ctx.member, message, input.subject.trim(), input.body],
  )
  await ctx.db.query(
    `INSERT INTO mail_entries(tenant_id,id,member_id,message_id,origin,folder,read_at)
     VALUES($1,$2,$3,$4,'sent','sent',clock_timestamp())`,
    [ctx.tenant, entry, ctx.member, message],
  )
  await ctx.db.query(
    `INSERT INTO mail_recipients(tenant_id,message_id,position,kind,name,address,member_id)
     SELECT $1,$2,(r.n-1)::int,r.kind,r.name,r.address,r.member_id
     FROM unnest($3::text[],$4::text[],$5::text[],$6::text[]) WITH ORDINALITY AS r(kind,name,address,member_id,n)`,
    [
      ctx.tenant,
      message,
      [...chosen.values()].map((r) => r.kind),
      // A colleague always appears under the name the company knows.
      addresses.map((a) => people.get(a)?.name ?? chosen.get(a)?.name),
      addresses,
      addresses.map((a) => people.get(a)?.id ?? null),
    ],
  )
  // Never the subject, the text or an address: whoever reads the audit is not a recipient.
  await audit(ctx, 'mailSent', 'mail', message)
  ctx.companyMail = true
  ctx.events.push(mailChanged(ctx.tenant, ctx.member))
  return ok(await detail(ctx, entry), 201)
}

const changes: Record<Schema['MailChange']['action'], string> = {
  read: 'read_at=coalesce(read_at,clock_timestamp())',
  unread: 'read_at=NULL',
  inbox: "folder='inbox',trashed_from=NULL,trashed_at=NULL",
  spam: "folder='spam',trashed_from=NULL,trashed_at=NULL",
  trash:
    "trashed_from=coalesce(trashed_from,folder),folder='trash',trashed_at=coalesce(trashed_at,clock_timestamp())",
  restore: 'folder=coalesce(trashed_from,folder),trashed_from=NULL,trashed_at=NULL',
}
/** All of the chosen mails change or none does. Repeating a change leaves the same result. */
async function update(ctx: Access) {
  const { ids, action } = ctx.body as Schema['MailChange']
  const chosen = [...new Set(ids)]
  const { rows } = await ctx.db.query<{ origin: Entry['origin'] }>(
    `SELECT origin FROM mail_entries WHERE tenant_id=$1 AND member_id=$2 AND id=ANY($3::text[]) FOR UPDATE`,
    [ctx.tenant, ctx.member, chosen],
  )
  if (rows.length !== chosen.length) fail(404, 'NOT_FOUND')
  // What a person wrote never becomes a received mail or spam.
  if (['inbox', 'spam'].includes(action) && rows.some((r) => r.origin === 'sent')) fail(422, 'INVALID_MOVE')
  await ctx.db.query(
    `UPDATE mail_entries SET ${changes[action]} WHERE tenant_id=$1 AND member_id=$2 AND id=ANY($3::text[])`,
    [ctx.tenant, ctx.member, chosen],
  )
  ctx.events.push(mailChanged(ctx.tenant, ctx.member))
  return empty
}

/** Rows that the whole company shares are opened as the delivery worker does, and only after the caller's own
 * entries have decided which mails they are. */
const mailbox = (ctx: Access, owner: string) =>
  ctx.db.query("SELECT set_config('mingle.mailbox',$1,true)", [owner])

/** Deletes this member's trash for good. The mail itself goes only when nobody has it any more. */
async function emptyTrash(ctx: Access) {
  // A mail still waiting for delivery stays: deleting it would silently cancel the sending.
  const { rows } = await ctx.db.query<{ message_id: string }>(
    `DELETE FROM mail_entries e USING mail_messages m WHERE e.tenant_id=$1 AND e.member_id=$2
       AND e.folder='trash' AND m.tenant_id=e.tenant_id AND m.id=e.message_id AND m.state<>'queued'
     RETURNING e.message_id`,
    [ctx.tenant, ctx.member],
  )
  if (!rows.length) return empty
  const messages = [...new Set(rows.map((r) => r.message_id))]
  await mailbox(ctx, '*')
  const unused = `m.tenant_id=$1 AND m.id=ANY($2::text[]) AND NOT EXISTS (SELECT 1 FROM mail_entries e
    WHERE e.tenant_id=m.tenant_id AND e.message_id=m.id)`
  const { rows: files } = await ctx.db.query<{ id: string }>(
    `SELECT f.id FROM mail_files f JOIN mail_messages m ON m.tenant_id=f.tenant_id AND m.id=f.message_id
     WHERE ${unused} AND f.state='clean'`,
    [ctx.tenant, messages],
  )
  await ctx.db.query(`DELETE FROM mail_messages m WHERE ${unused}`, [ctx.tenant, messages])
  await mailbox(ctx, ctx.member)
  await audit(ctx, 'mailTrashEmptied', 'mail')
  ctx.events.push(mailChanged(ctx.tenant, ctx.member))
  // Stored files go after the commit, so a failed request never leaves a mail without its file.
  const { tenant } = ctx
  if (files.length)
    ctx.after = async () => {
      for (const { id } of files) await removeObject(tenant, id)
    }
  return empty
}
async function download(ctx: Access) {
  const { id, fileId } = ctx.params
  const file = await one<{ id: string; filename: string; bytes: number; digest: string }>(
    ctx.db,
    `SELECT f.id,f.filename,f.bytes,f.digest FROM mail_files f
     JOIN mail_entries e ON e.tenant_id=f.tenant_id AND e.message_id=f.message_id
     WHERE e.tenant_id=$1 AND e.member_id=$2 AND e.id=$3 AND f.id=$4 AND f.state='clean'`,
    [ctx.tenant, ctx.member, id, fileId],
  )
  const bytes = await storedFile(ctx, file)
  await audit(ctx, 'downloaded', 'mail', file.id)
  return { status: 200, download: { bytes, name: file.filename } }
}

export async function mail(ctx: Access): Promise<Reply> {
  // Row security opens only this member's mail for the rest of the transaction.
  await mailbox(ctx, ctx.member)
  switch (ctx.op) {
    case 'listMail':
      return list(ctx)
    case 'searchMail':
      return search(ctx)
    case 'getMailCounts':
      return counts(ctx)
    case 'getMail':
      return ok(await detail(ctx, ctx.params.id))
    case 'sendMail':
      return send(ctx)
    case 'changeMail':
      return update(ctx)
    case 'emptyMailTrash':
      return emptyTrash(ctx)
    case 'getMailFile':
      return download(ctx)
    default:
      return fail(404, 'NOT_FOUND')
  }
}
