import { randomUUID } from 'node:crypto'
import type { Schema } from '@mingle/contracts'
import { isEmail } from './contract'
import { type Access, audit, check, empty, fail, ok, one, prepare, tag } from './core'
import { findProgram, hasMacro } from './executable'
import { isUnsafe } from './files'
import { maxMailFilesBytes } from './limits'
import { cleanOriginal } from './mail-clean'
import { colleagues, mailChanged, undoTime } from './mail-delivery'
import { discard, lockFiles, openMailbox } from './mail-trash'
import { storeObject } from './objects'
import type { FileUpload } from './uploads'

type Draft = { id: string; message_id: string; at: Date; version: number }
const kinds = ['to', 'cc', 'bcc'] as const
/** The same limit covers to, cc and bcc together. */
const maxRecipients = 100
const maxFiles = 20
const maxOriginal = 500_000
/** All files of one mail together, as Gmail and NAVER WORKS allow. */

/** Only a mail that is still in the drafts can be changed. One already sent or deleted is not found. */
const find = (ctx: Access) =>
  one<Draft>(
    ctx.db,
    `SELECT e.id,e.message_id,e.at,m.version FROM mail_entries e
     JOIN mail_messages m ON m.tenant_id=e.tenant_id AND m.id=e.message_id AND m.state='draft'
     WHERE e.tenant_id=$1 AND e.member_id=$2 AND e.id=$3 AND e.folder='drafts'`,
    [ctx.tenant, ctx.member, ctx.params.id],
  )
const changed = (ctx: Access) => ctx.events.push(mailChanged(ctx.tenant, ctx.member))

/** The HTML original never changes and can be long, so it is left out for a client that has it. */
async function shown(ctx: Access, draft: Draft, original = true): Promise<Schema['MailDraft']> {
  const keys = [ctx.tenant, draft.message_id]
  const text = await one<{ subject: string; body: string; quote: string | null }>(
    ctx.db,
    'SELECT subject,body,CASE WHEN $3 THEN quote END AS quote FROM mail_messages WHERE tenant_id=$1 AND id=$2',
    [...keys, original],
  )
  const { rows: people } = await ctx.db.query<
    Schema['MailPerson'] & { kind: (typeof kinds)[number]; member_id: string | null }
  >(
    'SELECT kind,name,address,member_id FROM mail_recipients WHERE tenant_id=$1 AND message_id=$2 ORDER BY position',
    keys,
  )
  const { rows: files } = await ctx.db.query<Schema['MailFile']>(
    `SELECT id,filename AS name,bytes AS "sizeBytes" FROM mail_files
     WHERE tenant_id=$1 AND message_id=$2 AND state='clean' ORDER BY created_at,id`,
    keys,
  )
  const list = (kind: (typeof kinds)[number]) =>
    people
      .filter((p) => p.kind === kind)
      .map(({ name, address, member_id }) => ({
        name,
        address,
        ...(member_id ? { memberId: member_id } : {}),
      }))
  return {
    id: draft.id,
    etag: tag(draft.version),
    to: list('to'),
    cc: list('cc'),
    bcc: list('bcc'),
    subject: text.subject,
    body: text.body,
    ...(text.quote === null ? {} : { quote: text.quote }),
    files,
    savedAt: draft.at.toISOString(),
  }
}

/** Stores the recipients as typed, also an address that is not finished yet. Sending is what checks them. */
async function address(ctx: Access, message: string, input: Schema['MailDraftInput']) {
  const chosen = new Map<string, { kind: string; name: string }>()
  // An address given twice is one recipient, in the most visible place it was given.
  for (const kind of kinds)
    for (const { address, name } of input[kind]) {
      const key = address.trim().toLowerCase()
      if (key && !chosen.has(key)) chosen.set(key, { kind, name: name?.trim() || key })
    }
  if (chosen.size > maxRecipients) fail(422, 'TOO_MANY_RECIPIENTS')
  const addresses = [...chosen.keys()]
  const people = await colleagues(ctx.db, ctx.tenant, addresses)
  await ctx.db.query('DELETE FROM mail_recipients WHERE tenant_id=$1 AND message_id=$2', [
    ctx.tenant,
    message,
  ])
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
}
async function create(ctx: Access) {
  const { quote, filesFrom, ...input } = ctx.body as Schema['MailDraftStart']
  const message = randomUUID()
  const entry = randomUUID()
  const original = quote && (cleanOriginal(quote) || null)
  // Escaping can make a long one longer than what is kept.
  if (original && original.length > maxOriginal) fail(422, 'INVALID_INPUT')
  await ctx.db.query(
    `INSERT INTO mail_messages(tenant_id,id,sender_id,from_name,from_address,subject,body,quote,state)
     SELECT m.tenant_id,$3,m.id,m.display_name,a.email,$4,$5,$6,'draft'
     FROM members m JOIN accounts a ON a.id=m.account_id WHERE m.tenant_id=$1 AND m.id=$2`,
    [ctx.tenant, ctx.member, message, input.subject, input.body, original],
  )
  await ctx.db.query(
    `INSERT INTO mail_entries(tenant_id,id,member_id,message_id,origin,folder,read_at)
     VALUES($1,$2,$3,$4,'sent','drafts',clock_timestamp())`,
    [ctx.tenant, entry, ctx.member, message],
  )
  await address(ctx, message, input)
  if (filesFrom) {
    // Only from a mail in this member's own mailbox. The stored file is shared, not copied, so the mail must not
    // be cleared from the trash before this one names the file too.
    const source = await one<{ message_id: string }>(
      ctx.db,
      'SELECT message_id FROM mail_entries WHERE tenant_id=$1 AND member_id=$2 AND id=$3 FOR SHARE',
      [ctx.tenant, ctx.member, filesFrom],
    )
    await ctx.db.query(
      `INSERT INTO mail_files(tenant_id,message_id,object_id,filename,bytes,digest,state,created_at)
       SELECT tenant_id,$3,object_id,filename,bytes,digest,state,created_at FROM mail_files
       WHERE tenant_id=$1 AND message_id=$2 AND state='clean'`,
      [ctx.tenant, source.message_id, message],
    )
  }
  changed(ctx)
  ctx.params.id = entry
  return ok(await shown(ctx, await find(ctx)), 201)
}
/** Refused when another tab saved in between, so neither text silently replaces the other. */
async function save(ctx: Access) {
  const draft = await find(ctx)
  check(ctx, draft.version)
  const input = ctx.body as Schema['MailDraftInput']
  await ctx.db.query(
    'UPDATE mail_messages SET subject=$3,body=$4,version=version+1 WHERE tenant_id=$1 AND id=$2',
    [ctx.tenant, draft.message_id, input.subject, input.body],
  )
  await ctx.db.query('UPDATE mail_entries SET at=clock_timestamp() WHERE tenant_id=$1 AND id=$2', [
    ctx.tenant,
    draft.id,
  ])
  await address(ctx, draft.message_id, input)
  changed(ctx)
  return ok(await shown(ctx, await find(ctx), false))
}

async function refuse({ name, file }: FileUpload) {
  const read = (start: number, end: number) => file.subarray(start, end)
  const found = await findProgram(name, file.length, read)
  if (found) fail(422, found === 'zip' ? 'PROGRAM_IN_ZIP' : 'PROGRAM_FILE')
  if (await hasMacro(name, file.length, read)) fail(422, 'MACRO_FILE')
  if (await isUnsafe(file)) fail(422, 'UNSAFE_FILE')
}
/** Files do not count as a new version: adding one never overwrites what another tab wrote. */
async function attach(ctx: Access) {
  const draft = await find(ctx)
  const input = ctx.body as FileUpload
  const { count, bytes } = await one<{ count: number; bytes: number }>(
    ctx.db,
    `SELECT count(*)::int AS count,coalesce(sum(bytes),0)::int AS bytes FROM mail_files
     WHERE tenant_id=$1 AND message_id=$2`,
    [ctx.tenant, draft.message_id],
  )
  if (count >= maxFiles) fail(409, 'MAIL_FILE_COUNT')
  if (bytes + input.file.length > maxMailFilesBytes) fail(409, 'MAIL_FILE_SIZE')
  const id = prepare(ctx, 'upload', async () => {
    await refuse(input)
    return storeObject(ctx, randomUUID(), input.file)
  })
  await ctx.db.query(
    `INSERT INTO mail_files(tenant_id,id,message_id,object_id,filename,bytes,digest,state)
     VALUES($1,$2,$3,$2,$4,$5,$6,'clean')`,
    [ctx.tenant, id, draft.message_id, input.name, input.file.length, input.digest],
  )
  await audit(ctx, 'uploaded', 'mail', id)
  changed(ctx)
  ctx.keeps = true
  return ok({ id, name: input.name, sizeBytes: input.file.length }, 201)
}
async function detach(ctx: Access) {
  const draft = await find(ctx)
  const key = [ctx.tenant, draft.message_id, ctx.params.fileId]
  const file = await one<{ object_id: string }>(
    ctx.db,
    'SELECT object_id FROM mail_files WHERE tenant_id=$1 AND message_id=$2 AND id=$3',
    key,
  )
  await openMailbox(ctx.db, '*')
  await lockFiles(ctx.db, ctx.tenant, [file.object_id])
  await ctx.db.query('DELETE FROM mail_files WHERE tenant_id=$1 AND message_id=$2 AND id=$3', key)
  ctx.mailFilesGone = await discard(ctx.db, ctx.tenant, [file.object_id])
  await openMailbox(ctx.db, ctx.member)
  changed(ctx)
  return empty
}

/** Sends exactly the version the sender saw. The mail waits a moment, so the sending can still be undone. */
async function send(ctx: Access) {
  const draft = await find(ctx)
  check(ctx, draft.version)
  const { rows } = await ctx.db.query<{ address: string }>(
    'SELECT address FROM mail_recipients WHERE tenant_id=$1 AND message_id=$2',
    [ctx.tenant, draft.message_id],
  )
  if (!rows.length) fail(422, 'NO_RECIPIENT')
  if (!rows.every((row) => isEmail(row.address))) fail(422, 'INVALID_ADDRESS')
  await ctx.db.query(
    `UPDATE mail_messages SET state='queued',attempts=0,due_at=clock_timestamp()+make_interval(secs=>$3),
       subject=btrim(subject),version=version+1 WHERE tenant_id=$1 AND id=$2`,
    [ctx.tenant, draft.message_id, undoTime / 1000],
  )
  await ctx.db.query(
    "UPDATE mail_entries SET folder='sent',at=clock_timestamp() WHERE tenant_id=$1 AND id=$2",
    [ctx.tenant, draft.id],
  )
  // Never the subject, the text or an address: whoever reads the audit is not a recipient.
  await audit(ctx, 'mailSent', 'mail', draft.message_id)
  ctx.companyMail = true
  changed(ctx)
  return empty
}
/** Works until the delivery has begun, also when that was held up. The lock on the mail decides who was first. */
async function cancel(ctx: Access) {
  const entry = await one<{ id: string; message_id: string; state: string }>(
    ctx.db,
    `SELECT e.id,e.message_id,m.state FROM mail_entries e
     JOIN mail_messages m ON m.tenant_id=e.tenant_id AND m.id=e.message_id
     WHERE e.tenant_id=$1 AND e.member_id=$2 AND e.id=$3 AND e.origin='sent' FOR NO KEY UPDATE OF m`,
    [ctx.tenant, ctx.member, ctx.params.id],
  )
  // Taken back already: only the answer to that was lost.
  if (entry.state === 'draft') return empty
  if (entry.state !== 'queued') fail(409, 'MAIL_DELIVERED')
  await ctx.db.query(
    `UPDATE mail_messages SET state='draft',due_at=NULL,version=version+1 WHERE tenant_id=$1 AND id=$2`,
    [ctx.tenant, entry.message_id],
  )
  await ctx.db.query(
    `UPDATE mail_entries SET folder='drafts',trashed_from=NULL,trashed_at=NULL,at=clock_timestamp()
     WHERE tenant_id=$1 AND id=$2`,
    [ctx.tenant, entry.id],
  )
  await audit(ctx, 'mailSendCanceled', 'mail', entry.message_id)
  changed(ctx)
  return empty
}
/** Who can receive company mail now, with the address to write to. */
async function people(ctx: Access) {
  return ok({
    items: [...(await colleagues(ctx.db, ctx.tenant)).values()].map(({ address, id, name }) => ({
      address,
      memberId: id,
      name,
    })),
  })
}

export async function mailDrafts(ctx: Access) {
  switch (ctx.op) {
    case 'listMailPeople':
      return people(ctx)
    case 'createMailDraft':
      return create(ctx)
    case 'getMailDraft':
      return ok(await shown(ctx, await find(ctx), ctx.query.quote !== 'false'))
    case 'saveMailDraft':
      return save(ctx)
    case 'attachMailFile':
      return attach(ctx)
    case 'detachMailFile':
      return detach(ctx)
    case 'sendMailDraft':
      return send(ctx)
    case 'cancelMailSend':
      return cancel(ctx)
    default:
      return fail(404, 'NOT_FOUND')
  }
}
/** The answer to a write that was already done, for a client that never got the first one. */
export async function replayMail(ctx: Access, id: string) {
  await openMailbox(ctx.db, ctx.member)
  if (ctx.op === 'attachMailFile') {
    const draft = await find(ctx)
    const file = (await shown(ctx, draft)).files.find((f) => f.id === id)
    return ok(file ?? fail(404, 'NOT_FOUND'), 201)
  }
  ctx.params.id = id
  const draft = await find(ctx)
  const created = ctx.op === 'createMailDraft'
  // Another tab may have saved since. Its text must not pass for the one this client sent.
  const saved = created ? 1 : Number(ctx.match?.match(/\d+/)?.[0]) + 1
  if (draft.version !== saved) fail(412, 'VERSION_CONFLICT')
  return ok(await shown(ctx, draft, created), created ? 201 : 200)
}
