import { isDeepStrictEqual } from 'node:util'
import type { Schema } from '@mingle/contracts'
import { activeMembers } from './business-policy'
import { type Access, audit, change, check, clean, fail, ok, tag } from './core'
import { requireOwner } from './managed'

type Form = Schema['ApprovalForm']
type Field = Schema['FormField']
type Values = Schema['FormValues']
export type Snapshot = Schema['FormSnapshot']

const MAX_FORMS = 100
const select = `SELECT id,version,name,description,fields,approver_ids AS "approverIds",
  lead_route AS "leadRoute",reference_ids AS "referenceIds",
  active,updated_at AS "updatedAt" FROM approval_forms`

type Row = Omit<Form, 'etag' | 'updatedAt' | 'description'> & { description: string | null; updatedAt: Date }
function shape(row: Row): Form {
  const { description, updatedAt, ...rest } = row
  return {
    ...rest,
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
  // An older app leaves this out, which must not switch it off.
  const leadRoute = input.leadRoute ?? current?.leadRoute ?? false
  const onlyDeactivating =
    current?.active &&
    !input.active &&
    name === current.name &&
    description === (current.description ?? null) &&
    isDeepStrictEqual(fields, current.fields) &&
    leadRoute === current.leadRoute &&
    isDeepStrictEqual(input.approverIds, current.approverIds) &&
    isDeepStrictEqual(input.referenceIds, current.referenceIds)
  // While the leads approve, the kept approvers are out of sight and unused. One who has left must not
  // block saving; switching the leads off checks everyone again.
  const approvers = leadRoute
    ? input.approverIds.filter((id) => !current?.approverIds.includes(id))
    : input.approverIds
  if (!onlyDeactivating && !(await activeMembers(ctx, [...approvers, ...input.referenceIds])))
    fail(409, 'APPROVER_UNAVAILABLE')
  return { ...input, name, description, fields, leadRoute }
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
    `INSERT INTO approval_forms(tenant_id,name,description,fields,approver_ids,reference_ids,active,created_by,lead_route)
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
      input.leadRoute,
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

// Only new companies get these. Companies created earlier keep the forms that 030-default-forms.sql and
// 039-transfer-form.sql gave them, so changing this list needs no migration.
// The writer and their department open every default form. Both are filled in for them.
const writer: Field[] = [
  { id: 'requester', label: '신청자', kind: 'member', required: true },
  { id: 'team', label: '부서', kind: 'department', required: true },
]
const defaults: Pick<Schema['ApprovalFormInput'], 'name' | 'description' | 'fields'>[] = [
  {
    name: '품의서',
    description: '안건과 기대 효과를 정리해 승인받아요.',
    fields: [
      { id: 'subject', label: '안건', kind: 'text', required: true },
      { id: 'reason', label: '추진 배경', kind: 'longText', required: true },
      { id: 'effect', label: '기대 효과', kind: 'longText', required: false },
      { id: 'amount', label: '예상 금액', kind: 'amount', required: false },
    ],
  },
  {
    name: '지출결의서',
    description: '비용 정산이나 대금 지급을 요청해요.',
    fields: [
      { id: 'purpose', label: '지출 목적', kind: 'text', required: true },
      {
        id: 'method',
        label: '지급 방법',
        kind: 'choice',
        required: true,
        options: ['계좌이체', '법인카드', '개인 카드·현금'],
      },
      { id: 'spentOn', label: '지출일(지급 희망일)', kind: 'date', required: true },
      { id: 'total', label: '합계 금액(VAT 포함)', kind: 'amount', required: true },
      {
        id: 'proof',
        label: '증빙 종류',
        kind: 'choice',
        required: true,
        options: ['세금계산서', '계산서', '카드 영수증', '현금영수증', '그 외', '나중에 제출'],
      },
      {
        id: 'items',
        label: '지출 내역',
        kind: 'table',
        required: false,
        sum: true,
        columns: [
          { id: 'item', label: '항목', kind: 'text' },
          { id: 'cost', label: '금액', kind: 'amount' },
        ],
      },
      { id: 'accountInfo', label: '받는 계좌(이체할 때만)', kind: 'divider', required: false },
      { id: 'payee', label: '받는 곳(예금주)', kind: 'text', required: false },
      { id: 'bank', label: '은행', kind: 'text', required: false },
      { id: 'account', label: '계좌번호', kind: 'text', required: false },
      { id: 'receipt', label: '증빙 파일', kind: 'file', required: false },
    ],
  },
  {
    name: '구매 요청서',
    description: '필요한 물품이나 서비스의 구매를 요청해요.',
    fields: [
      { id: 'purpose', label: '구매 목적', kind: 'text', required: true },
      { id: 'due', label: '필요한 날', kind: 'date', required: true },
      { id: 'amount', label: '예상 금액(VAT 포함)', kind: 'amount', required: true },
      {
        id: 'items',
        label: '구매 품목',
        kind: 'table',
        required: true,
        sum: true,
        columns: [
          { id: 'item', label: '품명', kind: 'text' },
          { id: 'count', label: '수량', kind: 'number' },
          { id: 'cost', label: '금액', kind: 'amount' },
        ],
      },
      { id: 'vendor', label: '구매처', kind: 'text', required: false },
      { id: 'quote', label: '견적서', kind: 'file', required: false },
    ],
  },
  {
    name: '출장 신청서',
    description: '출장 일정과 경비를 요청해요.',
    fields: [
      { id: 'place', label: '출장지', kind: 'text', required: true },
      { id: 'from', label: '출발일', kind: 'date', required: true },
      { id: 'to', label: '복귀일', kind: 'date', required: true },
      { id: 'purpose', label: '출장 목적', kind: 'longText', required: true },
      {
        id: 'travel',
        label: '교통편',
        kind: 'choice',
        required: false,
        options: ['대중교통', '자가용', '항공'],
      },
      { id: 'budget', label: '예상 경비', kind: 'amount', required: false },
    ],
  },
  {
    name: '부재 일정 신청서',
    description: '휴가가 아닌 교육·훈련 부재를 알려요.',
    fields: [
      { id: 'kind', label: '부재 종류', kind: 'choice', required: true, options: ['교육', '훈련', '기타'] },
      { id: 'period', label: '기간', kind: 'period', required: true, time: true },
      { id: 'place', label: '장소', kind: 'text', required: false },
      { id: 'cover', label: '업무 대행자', kind: 'member', required: false },
    ],
  },
  {
    name: '사유서',
    description: '지각·결근이나 업무 문제의 경위를 설명해요.',
    fields: [
      { id: 'day', label: '발생일', kind: 'date', required: true },
      { id: 'place', label: '장소', kind: 'text', required: false },
      { id: 'detail', label: '경위와 사유', kind: 'longText', required: true },
      { id: 'plan', label: '재발 방지 계획', kind: 'longText', required: false },
      { id: 'proof', label: '증빙 파일', kind: 'file', required: false },
    ],
  },
  {
    name: '사직서',
    description: '퇴직 의사와 예정일을 알려요.',
    fields: [
      { id: 'lastDay', label: '퇴직 예정일', kind: 'date', required: true },
      { id: 'reason', label: '사직 사유', kind: 'longText', required: true },
      { id: 'handover', label: '인수인계 계획', kind: 'longText', required: false },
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
        fields: [...writer, ...fields],
        approverIds: [],
        referenceIds: [],
        active: false,
        leadRoute: false,
      } as Awaited<ReturnType<typeof validInput>>,
      author,
    )
}

/**
 * The leads who approve this member's documents: from the main team upwards, two at most, never the member
 * and nobody twice. Empty when that is not settled, and then the author chooses.
 */
export async function leadApprovers(ctx: Access): Promise<string[]> {
  const { rows } = await ctx.db.query<{ leads: string[] }>(
    `WITH RECURSIVE line AS (
       SELECT t.id,t.parent_id,1 AS step,ARRAY[t.id] AS seen
         FROM team_members tm JOIN teams t ON t.tenant_id=tm.tenant_id AND t.id=tm.team_id
        WHERE tm.tenant_id=$1 AND tm.member_id=$2 AND tm.is_primary
       UNION ALL
       SELECT t.id,t.parent_id,line.step+1,line.seen||t.id
         FROM line JOIN teams t ON t.tenant_id=$1 AND t.id=line.parent_id WHERE t.id<>ALL(line.seen))
     SELECT array_agg(m.id) AS leads FROM line
       JOIN members m ON m.tenant_id=$1 AND m.status='active' AND (m.roles->'leadTeamIds') ? line.id
       JOIN accounts a ON a.id=m.account_id AND a.company_id=m.tenant_id
        AND a.surface='app' AND NOT a.archived AND a.temporary_until IS NULL
      GROUP BY line.step ORDER BY line.step`,
    [ctx.tenant, ctx.member],
  )
  const found: string[] = []
  for (const { leads } of rows) {
    // Nobody is picked arbitrarily between several leads of one team.
    if (leads.length > 1) return []
    if (leads[0] !== ctx.member && !found.includes(leads[0])) found.push(leads[0])
    if (found.length === 2) break
  }
  return found
}
/** The fixed stages of a document whose form lets the leads approve. */
export async function leadStages(ctx: Access, form?: Snapshot): Promise<Schema['StageInput'][] | undefined> {
  const latest = form && (await forms(ctx, { id: form.id }))[0]
  // A changed form is refused by requireComplete.
  if (!latest?.leadRoute || latest.version !== form?.version) return undefined
  const leads = await leadApprovers(ctx)
  return leads.length ? leads.map((id) => ({ mode: 'sequential', approverIds: [id] })) : undefined
}

export async function approvalForms(ctx: Access) {
  switch (ctx.op) {
    case 'listApprovalForms': {
      const items = await forms(ctx, { activeOnly: true })
      const leadApproverIds = items.some((f) => f.leadRoute) ? await leadApprovers(ctx) : []
      return ok({ items, leadApproverIds })
    }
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
        `UPDATE approval_forms SET name=$3,description=$4,fields=$5,approver_ids=$6,reference_ids=$7,active=$8,lead_route=$9,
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
          input.leadRoute,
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
  }
}
