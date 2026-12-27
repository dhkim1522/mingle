import { isDeepStrictEqual } from 'node:util'
import type { Schema } from '@mingle/contracts'
import { forAuthor, validateRouting } from './business-form-routing'
import { activeMembers } from './business-policy'
import { type Access, audit, change, check, clean, fail, ok, tag } from './core'
import { requireOwner } from './managed'

type Form = Schema['ApprovalForm']
type Field = Schema['FormField']
type Values = Schema['FormValues']
export type Snapshot = Schema['FormSnapshot']

const MAX_FORMS = 100
const select = `SELECT routing,id,version,name,description,fields,approver_ids AS "approverIds",reference_ids AS "referenceIds",
  active,updated_at AS "updatedAt" FROM approval_forms`

type Row = Omit<Form, 'etag' | 'updatedAt' | 'description'> & { description: string | null; updatedAt: Date }
function shape(row: Row): Form {
  const { description, updatedAt, routing, ...rest } = row
  return {
    ...rest,
    ...(routing ? { routing } : {}),
    ...(description ? { description } : {}),
    etag: tag(row.version),
    updatedAt: updatedAt.toISOString(),
  }
}

// Every query is scoped to the session's company; row level security enforces the same boundary.
export async function forms(
  ctx: Access,
  { id, activeOnly = false }: { id?: string; activeOnly?: boolean } = {},
) {
  const { rows } = await ctx.db.query<Row>(
    `${select} WHERE tenant_id=$1 AND ($2::text IS NULL OR id=$2) AND (NOT $3::boolean OR active)
      ORDER BY active DESC,lower(name),id`,
    [ctx.tenant, id ?? null, activeOnly],
  )
  return rows.map(shape)
}
// The appointed administrator, otherwise the company's top administrator.
async function formOwner(ctx: Access) {
  const { rows } = await ctx.db.query<Schema['ApprovalFormOwner'] & { version: number }>(
    `SELECT m.id AS "membershipId",m.display_name AS "displayName",m.is_owner AS owner,m.version
      FROM members m LEFT JOIN approval_form_owners f ON f.tenant_id=m.tenant_id AND f.member_id=m.id
      WHERE m.tenant_id=$1 AND (m.is_owner OR f.member_id IS NOT NULL)
      ORDER BY f.member_id IS NULL LIMIT 1`,
    [ctx.tenant],
  )
  const { version, ...owner } = rows[0] ?? fail(404, 'NOT_FOUND')
  return { owner, version }
}
async function requireFormOwner(ctx: Access) {
  const { owner } = await formOwner(ctx)
  if (owner.membershipId !== ctx.member) fail(403, 'FORM_OWNER_REQUIRED')
}

// Company writes hold the tenant row, so the chosen person cannot lose the role meanwhile.
async function changeFormOwner(ctx: Access) {
  await requireOwner(ctx)
  const { membershipId } = ctx.body as Schema['ApprovalFormOwnerInput']
  const before = await formOwner(ctx)
  if (before.owner.membershipId === membershipId) return before.owner
  const { rowCount } = await ctx.db.query(
    `SELECT 1 FROM members WHERE tenant_id=$1 AND id=$2 AND roles->>'admin'='true'`,
    [ctx.tenant, membershipId],
  )
  if (!rowCount || !(await activeMembers(ctx, [membershipId]))) fail(409, 'FORM_OWNER_UNAVAILABLE')
  await ctx.db.query('DELETE FROM approval_form_owners WHERE tenant_id=$1', [ctx.tenant])
  // The top administrator owns the forms without a row.
  if (membershipId !== ctx.member)
    await ctx.db.query('INSERT INTO approval_form_owners(tenant_id,member_id) VALUES($1,$2)', [
      ctx.tenant,
      membershipId,
    ])
  const { owner, version } = await formOwner(ctx)
  await change(ctx, 'role', 'updated', version, membershipId)
  return owner
}

async function form(ctx: Access, id: string) {
  return (await forms(ctx, { id }))[0] ?? fail(404, 'NOT_FOUND')
}

function validOptions(options: string[] | undefined) {
  const cleaned = (options ?? []).map((o) => clean(o, 40))
  if (!cleaned.length || new Set(cleaned).size !== cleaned.length) fail(422, 'INVALID_INPUT')
  return cleaned
}

function validColumns(columns: NonNullable<Field['columns']>) {
  if (!columns.length || new Set(columns.map((c) => c.id)).size !== columns.length) fail(422, 'INVALID_INPUT')
  return columns.map((c) => {
    if (c.kind !== 'choice' && c.options) fail(422, 'INVALID_INPUT')
    return {
      id: c.id,
      label: clean(c.label, 40),
      kind: c.kind,
      ...(c.kind === 'choice' ? { options: validOptions(c.options) } : {}),
    }
  })
}

// Shown while writing only. They never hold a value.
const isDecoration = (kind: Field['kind']) => kind === 'notice' || kind === 'divider'
const isReference = (kind: Field['kind']) => kind === 'member' || kind === 'department'

function validFields(fields: Field[]) {
  const ids = new Set<string>()
  let files = 0
  const out = fields.map((field) => {
    if (ids.has(field.id)) fail(422, 'INVALID_INPUT')
    ids.add(field.id)
    const label = clean(field.label, 40)
    if (field.kind === 'file') files++
    const item: Field = { id: field.id, label, kind: field.kind, required: field.required }
    if (field.kind === 'choice' || field.kind === 'multiChoice') item.options = validOptions(field.options)
    else if (field.options) fail(422, 'INVALID_INPUT')
    if (field.kind === 'table') {
      item.columns = validColumns(field.columns ?? [])
      if (field.sum) item.sum = true
      if (field.documentAmount) {
        if (!field.sum || item.columns.filter((c) => c.kind === 'amount').length !== 1)
          fail(422, 'INVALID_INPUT')
        item.documentAmount = true
      }
    } else if (field.columns || field.sum) fail(422, 'INVALID_INPUT')
    if (field.multiple) {
      if (!isReference(field.kind)) fail(422, 'INVALID_INPUT')
      item.multiple = true
    }
    if (field.time) {
      if (field.kind !== 'period') fail(422, 'INVALID_INPUT')
      item.time = true
    }
    if (field.kind === 'notice') item.text = clean(field.text ?? '', 500)
    else if (field.text !== undefined) fail(422, 'INVALID_INPUT')
    if (isDecoration(field.kind) && field.required) fail(422, 'INVALID_INPUT')
    // Every document names a department, unless the person has none.
    if (field.kind === 'department' && !field.required) fail(422, 'INVALID_INPUT')
    return item
  })
  // Files belong to the document, so a form may ask for them once.
  if (
    out.some((f) => f.documentAmount) &&
    out.filter((f) => f.documentAmount || f.kind === 'amount').length !== 1
  )
    fail(422, 'INVALID_INPUT')
  if (files > 1) fail(422, 'INVALID_INPUT')
  // A form of only notices and dividers would ask for nothing.
  if (out.every((f) => isDecoration(f.kind))) fail(422, 'INVALID_INPUT')
  return out
}

async function validInput(ctx: Access, current?: Form) {
  const input = ctx.body as Schema['ApprovalFormInput']
  const fields = validFields(input.fields)
  const name = clean(input.name, 60)
  const description = input.description?.trim() || null
  if (description && ([...description].length > 200 || description.includes('\0'))) fail(422, 'INVALID_INPUT')
  if (input.approverIds.some((id) => input.referenceIds.includes(id))) fail(422, 'INVALID_ROUTE')
  const onlyDeactivating =
    current?.active &&
    !input.active &&
    name === current.name &&
    description === (current.description ?? null) &&
    isDeepStrictEqual(input.routing, current.routing) &&
    isDeepStrictEqual(fields, current.fields) &&
    isDeepStrictEqual(input.approverIds, current.approverIds) &&
    isDeepStrictEqual(input.referenceIds, current.referenceIds)
  if (!onlyDeactivating && !(await activeMembers(ctx, [...input.approverIds, ...input.referenceIds])))
    fail(409, 'APPROVER_UNAVAILABLE')
  if (!onlyDeactivating) await validateRouting(ctx, input)
  return { ...input, name, description, fields }
}

async function unique(ctx: Access, name: string, id?: string) {
  const { rowCount } = await ctx.db.query(
    `SELECT 1 FROM approval_forms WHERE tenant_id=$1 AND lower(btrim(name))=lower($2) AND ($3::text IS NULL OR id<>$3)`,
    [ctx.tenant, name, id ?? null],
  )
  if (rowCount) fail(409, 'DUPLICATE_ENTRY')
}

async function insert(ctx: Access, input: Awaited<ReturnType<typeof validInput>>, author = ctx.member) {
  const { rows } = await ctx.db.query<{ id: string }>(
    `INSERT INTO approval_forms(tenant_id,name,description,fields,approver_ids,reference_ids,active,created_by,routing)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [
      ctx.tenant,
      input.name,
      input.description,
      JSON.stringify(input.fields),
      input.approverIds,
      input.referenceIds,
      input.active,
      author,
      input.routing ?? null,
    ],
  )
  await audit(ctx, 'created', 'approvalForms', rows[0].id)
  return rows[0].id
}

async function count(ctx: Access) {
  const { rows } = await ctx.db.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM approval_forms WHERE tenant_id=$1',
    [ctx.tenant],
  )
  return rows[0].n
}

// Serialize form writes within one company so the name and count limits hold under concurrency.
async function lock(ctx: Access) {
  await ctx.db.query("SELECT pg_advisory_xact_lock(hashtextextended('approval_forms:'||$1,0))", [ctx.tenant])
}

// Migration 045 updates the earlier starter forms. Keep new company templates in sync with it.
// The writer and their department open every default form. Both are filled in for them.
const writer: Field[] = [
  { id: 'requester', label: '신청자', kind: 'member', required: true },
  { id: 'team', label: '부서', kind: 'department', required: true },
]
const defaults: Pick<Schema['ApprovalFormInput'], 'name' | 'description' | 'fields'>[] = [
  {
    name: '구매 품의서',
    description: '소모품이나 비품을 구매하기 전에 승인을 요청해요.',
    fields: [
      {
        id: 'items',
        label: '상세 내역',
        kind: 'table',
        required: true,
        sum: true,
        columns: [
          {
            label: '품목',
            kind: 'text',
            id: 'item',
          },
          {
            label: '용도',
            kind: 'text',
            id: 'purpose',
          },
          {
            label: '수량',
            kind: 'number',
            id: 'count',
          },
          {
            label: '금액',
            kind: 'amount',
            id: 'cost',
          },
          {
            label: '구매 URL',
            kind: 'text',
            id: 'url',
          },
        ],
        documentAmount: true,
      },
      {
        id: 'due',
        label: '희망 수령일',
        kind: 'date',
        required: false,
      },
      {
        id: 'quote',
        label: '첨부 파일',
        kind: 'file',
        required: false,
      },
    ],
  },
  {
    name: '지출결의서',
    description: '비용 정산이나 대금 지급을 요청해요.',
    fields: [
      {
        id: 'purpose',
        label: '지출 목적',
        kind: 'text',
        required: true,
      },
      {
        id: 'method',
        label: '지급 방법',
        kind: 'choice',
        required: true,
        options: ['계좌이체', '법인카드', '개인 카드·현금'],
      },
      {
        id: 'spentOn',
        label: '지출일(지급 희망일)',
        kind: 'date',
        required: true,
      },
      {
        id: 'proof',
        label: '증빙 종류',
        kind: 'choice',
        required: true,
        options: ['세금계산서', '계산서', '카드 영수증', '현금 영수증', '나중에 제출'],
      },
      {
        id: 'items',
        label: '지출 내역',
        kind: 'table',
        required: true,
        sum: true,
        columns: [
          {
            id: 'category',
            label: '비용 분류',
            kind: 'choice',
            options: ['식비', '교통비', '숙박비', '교육비', '소모품비', '통신비', '회의비', '광고비', '기타'],
          },
          {
            id: 'partner',
            label: '거래처',
            kind: 'text',
          },
          {
            id: 'cost',
            label: '금액',
            kind: 'amount',
          },
        ],
        documentAmount: true,
      },
      {
        id: 'body',
        label: '상세 내용',
        kind: 'longText',
        required: false,
      },
      {
        id: 'accountInfo',
        label: '지급 정보',
        kind: 'divider',
        required: false,
      },
      {
        id: 'bank',
        label: '은행명',
        kind: 'text',
        required: false,
      },
      {
        id: 'payee',
        label: '예금주명',
        kind: 'text',
        required: false,
      },
      {
        id: 'account',
        label: '계좌번호',
        kind: 'text',
        required: false,
      },
      {
        id: 'receipt',
        label: '첨부 파일',
        kind: 'file',
        required: false,
      },
    ],
  },
  {
    name: '사유서',
    description: '지각·결근이나 업무 문제의 경위를 설명해요.',
    fields: [
      {
        id: 'day',
        label: '발생일',
        kind: 'period',
        required: true,
      },
      {
        id: 'detail',
        label: '경위와 사유',
        kind: 'longText',
        required: true,
      },
      {
        kind: 'longText',
        id: 'action',
        label: '조치 내용',
        required: true,
      },
      {
        id: 'plan',
        label: '재발 방지 계획',
        kind: 'longText',
        required: true,
      },
      {
        id: 'proof',
        label: '첨부 파일',
        kind: 'file',
        required: false,
      },
    ],
  },
  {
    name: '사직서',
    description: '퇴직 의사와 예정일을 알려요.',
    fields: [
      {
        id: 'lastDay',
        label: '퇴사 희망일',
        kind: 'date',
        required: true,
      },
      {
        id: 'reason',
        label: '사직 사유',
        kind: 'longText',
        required: true,
      },
    ],
  },
]

// A new company starts with these switched off. The form owner fits them to the company, then
// switches them on. Its first administrator is the author.
export async function addDefaultForms(ctx: Access, author?: string) {
  for (const { fields, ...item } of defaults)
    await insert(
      ctx,
      {
        ...item,
        routing: { managers: true, editable: false },
        fields: [...writer, ...fields],
        approverIds: [],
        referenceIds: [],
        active: false,
      } as Awaited<ReturnType<typeof validInput>>,
      author,
    )
}

export async function approvalForms(ctx: Access) {
  switch (ctx.op) {
    case 'listApprovalForms':
      return ok({ items: await forAuthor(ctx, await forms(ctx, { activeOnly: true })) })
    case 'listManagedApprovalForms':
      return ok({ items: await forms(ctx), owner: (await formOwner(ctx)).owner })
    case 'changeApprovalFormOwner':
      return ok(await changeFormOwner(ctx))
    case 'createApprovalForm': {
      await requireFormOwner(ctx)
      await lock(ctx)
      const input = await validInput(ctx)
      await unique(ctx, input.name)
      if ((await count(ctx)) >= MAX_FORMS) fail(409, 'LIMIT_REACHED')
      return ok(await form(ctx, await insert(ctx, input)), 201)
    }
    case 'addDefaultApprovalForms': {
      await requireFormOwner(ctx)
      await lock(ctx)
      if (await count(ctx)) fail(409, 'CONFLICT')
      await addDefaultForms(ctx)
      return ok({ items: await forms(ctx) }, 201)
    }
    case 'replaceApprovalForm': {
      await requireFormOwner(ctx)
      await lock(ctx)
      const current = await form(ctx, ctx.params.id)
      check(ctx, current.version)
      const input = await validInput(ctx, current)
      await unique(ctx, input.name, current.id)
      await ctx.db.query(
        `UPDATE approval_forms SET name=$3,description=$4,fields=$5,approver_ids=$6,reference_ids=$7,active=$8,routing=$9,
           version=version+1,updated_at=clock_timestamp() WHERE tenant_id=$1 AND id=$2`,
        [
          ctx.tenant,
          current.id,
          input.name,
          input.description,
          JSON.stringify(input.fields),
          input.approverIds,
          input.referenceIds,
          input.active,
          input.routing ?? null,
        ],
      )
      await audit(
        ctx,
        current.active && !input.active ? 'deactivated' : 'updated',
        'approvalForms',
        current.id,
      )
      return ok(await form(ctx, current.id))
    }
    default:
      return fail(404, 'NOT_FOUND')
  }
}

export async function replayForms(ctx: Access, id?: string) {
  if (ctx.op === 'changeApprovalFormOwner') return ok((await formOwner(ctx)).owner)
  if (ctx.op === 'addDefaultApprovalForms') return ok({ items: await forms(ctx) }, 201)
  return ok(await form(ctx, id ?? ctx.params.id), ctx.op === 'createApprovalForm' ? 201 : 200)
}

function isDate(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}
const isAmount = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
const isNumber = (v: unknown) => typeof v === 'number' && Number.isFinite(v)

const isTime = (value: string) =>
  isDate(value.slice(0, 10)) && /^T([01]\d|2[0-3]):[0-5]\d$/.test(value.slice(10))
function isPeriod(value: unknown, time?: boolean) {
  if (typeof value !== 'string') return false
  const [start, end, ...rest] = value.split('/')
  if (time) return !rest.length && !!end && isTime(start) && isTime(end) && start < end
  return !rest.length && isDate(start) && isDate(end) && start <= end
}

function cell(column: NonNullable<Field['columns']>[number], v: unknown) {
  if (column.kind === 'text') return typeof v === 'string' && [...v].length <= 500
  if (column.kind === 'choice') return typeof v === 'string' && !!column.options?.includes(v)
  return column.kind === 'amount' ? isAmount(v) : isNumber(v)
}

const isList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((v) => typeof v === 'string') && new Set(value).size === value.length

function matches(field: Field, value: unknown): boolean {
  switch (field.kind) {
    case 'text':
      return typeof value === 'string' && [...value].length <= 500
    case 'longText':
      return typeof value === 'string'
    case 'number':
      return isNumber(value)
    case 'amount':
      return isAmount(value)
    case 'date':
      return isDate(value)
    case 'period':
      return isPeriod(value, field.time)
    case 'choice':
      return typeof value === 'string' && !!field.options?.includes(value)
    case 'multiChoice':
      return isList(value) && value.every((v) => field.options?.includes(v))
    case 'member':
    case 'department':
      // Who the IDs belong to is checked against the company in cleanValues.
      return isList(value) && (field.multiple || value.length === 1)
    case 'table':
      return (
        Array.isArray(value) &&
        value.every(
          (row) =>
            typeof row === 'object' &&
            Object.entries(row).every(([id, v]) => {
              const column = field.columns?.find((c) => c.id === id)
              return !!column && (v === '' || cell(column, v))
            }),
        )
      )
    default:
      return false
  }
}

// A single department item follows the first single-person item: it may only hold a department of the
// person chosen there. Someone without a department leaves it empty, even when it is required.
function follower(fields: Field[]) {
  const leader = fields.find((f) => f.kind === 'member' && !f.multiple)
  return leader && { leader, departments: fields.filter((f) => f.kind === 'department' && !f.multiple) }
}
async function departmentsOf(ctx: Access, fields: Field[], values: Values) {
  const follow = follower(fields)
  if (!follow?.departments.length) return undefined
  const person = (values[follow.leader.id] as string[] | undefined)?.[0]
  const { rows } = person
    ? await ctx.db.query<{ team_id: string }>(
        'SELECT team_id FROM team_members WHERE tenant_id=$1 AND member_id=$2',
        [ctx.tenant, person],
      )
    : { rows: [] }
  const own = rows.map((r) => r.team_id)
  for (const field of follow.departments) {
    const chosen = values[field.id] as string[] | undefined
    if (chosen?.length && !own.includes(chosen[0])) fail(422, 'INVALID_INPUT')
  }
  return { person, own, ids: new Set(follow.departments.map((f) => f.id)) }
}

// Drafts may be incomplete. Each provided value must still match its item, and people and departments
// must belong to the session's company, whatever IDs the request carries.
export async function cleanValues(ctx: Access, fields: Field[], values: Values): Promise<Values> {
  const out: Values = {}
  const members = new Set<string>()
  const teams = new Set<string>()
  for (const [key, value] of Object.entries(values)) {
    const field = fields.find((f) => f.id === key)
    if (!field || field.kind === 'file' || isDecoration(field.kind)) fail(422, 'INVALID_INPUT')
    if (value === '' || (Array.isArray(value) && !value.length)) continue
    if (!matches(field, value) || (typeof value === 'string' && value.includes('\0')))
      fail(422, 'INVALID_INPUT')
    if (isReference(field.kind))
      for (const id of value as string[]) (field.kind === 'member' ? members : teams).add(id)
    out[key] = typeof value === 'string' ? value.trim() : value
  }
  if (!(await activeMembers(ctx, [...members]))) fail(422, 'INVALID_INPUT')
  if (teams.size) {
    const { rowCount } = await ctx.db.query('SELECT 1 FROM teams WHERE tenant_id=$1 AND id=ANY($2::text[])', [
      ctx.tenant,
      [...teams],
    ])
    if (rowCount !== teams.size) fail(422, 'INVALID_INPUT')
  }
  await departmentsOf(ctx, fields, out)
  return out
}

// The first amount item drives the document amount and therefore the company's amount routes.
export function formAmount(fields: Field[], values: Values) {
  const table = fields.find((f) => f.documentAmount)
  const key = table?.columns?.find((c) => c.kind === 'amount')?.id
  if (table && key) {
    const rows = values[table.id]
    if (!Array.isArray(rows) || !rows.length) return undefined
    let total = 0
    for (const row of rows)
      if (typeof row !== 'string' && typeof row[key] === 'number') total += Number(row[key])
    if (!Number.isSafeInteger(total)) fail(422, 'INVALID_INPUT')
    return total
  }
  const field = fields.find((f) => f.kind === 'amount')
  const value = field ? values[field.id] : undefined
  return typeof value === 'number' ? value : undefined
}

export async function snapshotFor(ctx: Access, formId: string, version: number): Promise<Snapshot> {
  const current = (await forms(ctx, { id: formId, activeOnly: true }))[0] ?? fail(409, 'FORM_INACTIVE')
  if (version !== current.version) fail(409, 'FORM_CHANGED')
  return { id: current.id, version: current.version, name: current.name, fields: current.fields }
}

// Called before route preview and submission.
export async function requireComplete(
  ctx: Access,
  doc: { form?: Snapshot; values?: Values; attachmentIds: string[] },
) {
  if (!doc.form) return
  const latest = (await forms(ctx, { id: doc.form.id }))[0]
  if (!latest?.active) fail(409, 'FORM_INACTIVE')
  if (latest.version !== doc.form.version) fail(409, 'FORM_CHANGED')
  const values = doc.values ?? {}
  // People may have been suspended or removed, and departments changed, since the draft was saved.
  const people = doc.form.fields.flatMap((f) =>
    f.kind === 'member' && Array.isArray(values[f.id]) ? (values[f.id] as string[]) : [],
  )
  if (!(await activeMembers(ctx, people))) fail(422, 'INVALID_INPUT')
  const follow = await departmentsOf(ctx, doc.form.fields, values)
  for (const field of doc.form.fields) {
    if (!field.required) continue
    if (follow?.ids.has(field.id) && follow.person && !follow.own.length) continue
    const value = values[field.id]
    const filled =
      field.kind === 'file'
        ? doc.attachmentIds.length > 0
        : Array.isArray(value)
          ? value.some(
              (row) =>
                typeof row === 'string' ||
                Object.values(row).some((cell) => typeof cell === 'number' || cell.trim() !== ''),
            )
          : value !== undefined && value !== ''
    if (!filled) fail(422, 'REQUIRED_MISSING')
    if (field.documentAmount && Array.isArray(value)) {
      const key = field.columns?.find((c) => c.kind === 'amount')?.id
      if (!key || value.some((row) => typeof row === 'string' || typeof row[key] !== 'number'))
        fail(422, 'REQUIRED_MISSING')
    }
  }
  return latest
}
