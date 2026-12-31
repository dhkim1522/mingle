import { passwordLinksEnabled } from './password-link-mode'
import type { Schema } from '@mingle/contracts'
import { Button, Notice } from '@mingle/ui'
import { Download, FileSpreadsheet, Upload } from 'lucide-react'
import { useState } from 'react'
import { alertFor } from './controls'
import { saveFile } from './device'
import './file.css'
import type { Client } from './api'
import { useFieldErrors } from './field-errors'
import { accountId, broken, cleanAccountId, emailAddress } from './field-rules'
import { dayLabel } from './workspace-data'

type Props = {
  onReviewTitle: (title?: string) => void
  cancel: () => void
  client: Client
  busy: boolean
  error: string
  teams: Schema['Team'][]
  members: Schema['AdminMember'][]
  domain: string
  me: string
  catalog: Schema['Catalog']
  save: (job: () => Promise<unknown>, message: string) => void
}

type Entry = { row: number; account: Schema['StaffAccount']; issues: string[]; team: string }
const basic = ['아이디', '이름', '부서']
if (passwordLinksEnabled) basic.push('개인 이메일')
const extra = ['사용자 유형', '직책', '사번', '직급', '입사일']
const header = [...basic, ...extra].join(',')
const template = '\ufeff' + header + '\r\n'
function isDate(v: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v.startsWith('0000')) return false
  const parsed = new Date(v + 'T00:00:00Z')
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === v
}
// Spreadsheet date cells arrive as Date objects; keep them as calendar dates.
const cell = (value: unknown) =>
  value instanceof Date ? value.toISOString().slice(0, 10) : String(value ?? '').trim()

type SourceRow = { row: number; values: string[] }
function parseCsv(source: string) {
  const rows: SourceRow[] = []
  let number = 0
  let row: string[] = [],
    field = '',
    quoted = false,
    closed = false
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') + '\n'
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c !== '"') field += c
      else if (text[i + 1] === '"') {
        field += '"'
        i++
      } else {
        quoted = false
        closed = true
      }
    } else if (c === ',' || c === '\n') {
      row.push(field.trim())
      field = ''
      closed = false
      if (c === '\n') {
        number++
        if (row.some(Boolean)) rows.push({ row: number, values: row })
        row = []
      }
    } else if (!field && !closed && c === '"') quoted = true
    else if (c === '"' || closed) throw Error('CSV 형식을 확인해 주세요.')
    else field += c
  }
  if (quoted) throw Error('CSV 형식을 확인해 주세요.')
  return rows
}

async function readFile(file: File) {
  if (file.size > 1024 * 1024) throw Error('1MB 이하의 파일을 선택해 주세요.')
  if (/\.xlsx$/i.test(file.name)) {
    const { default: readSheet } = await import('read-excel-file/browser')
    const [{ data }] = await readSheet(file, { worker: false })
    const rows: SourceRow[] = []
    data.forEach((row, index) => {
      const values = row.map(cell)
      if (values.some(Boolean)) rows.push({ row: index + 1, values })
    })
    return rows
  }
  if (!/\.csv$/i.test(file.name)) throw Error('CSV나 XLSX 파일을 선택해 주세요.')
  return parseCsv(await file.text())
}
const keepsRecords = (roles?: Schema['Roles']) =>
  !!roles && (!roles.hrPermissions || roles.hrPermissions.includes('records'))
/** `taken` holds the employee numbers already in use, as far as this person may see them. */
function review(
  rows: SourceRow[],
  { teams, members, domain, me, catalog }: Props,
  taken: Set<string>,
): Entry[] {
  const first = rows[0]?.values ?? []
  const matchesHeader = (names: string[]) =>
    names.every((name, i) => first[i] === name) && !first.slice(names.length).some(Boolean)
  const columns = matchesHeader([...basic, ...extra])
    ? basic.length + extra.length
    : matchesHeader(basic)
      ? basic.length
      : 0
  if (!columns) throw Error('첫 행은 양식의 열 이름과 순서를 그대로 사용해 주세요.')
  if (rows.length < 2 || rows.length > 41) throw Error('한 번에 1~40명까지 발급할 수 있어요.')
  const mine = members.find((m) => m.id === me)?.roles
  const records = keepsRecords(mine)
  const listed = (list: string[], value: string) => !value || list.includes(value)
  const seen = new Set<string>()
  const numbers = new Set<string>()
  const existing = new Set(members.map((member) => member.email.toLowerCase()))
  return rows.slice(1).map(({ row, values }) => {
    const [id = '', displayName = '', team = ''] = values
    const personalEmail = passwordLinksEnabled ? (values[3] ?? '') : ''
    const [userType = '', title = '', employeeNumber = '', position = '', joinedOn = ''] = values.slice(
      basic.length,
    )
    const username = cleanAccountId(id, domain)
    const matches = teams.filter((t) => t.name === team)
    const record =
      position && joinedOn ? { position, joinedOn, ...(employeeNumber && { employeeNumber }) } : undefined
    const scoped = records && !!mine && (mine.hrAll || matches.some((t) => mine.hrTeamIds.includes(t.id)))
    // Every problem of the row at once, so the file has to be corrected only once.
    const issues: string[] = []
    const need = (wrong: unknown, issue: string) => {
      if (wrong) issues.push(issue)
    }
    need(values.slice(columns).some(Boolean), '열 개수를 확인해 주세요.')
    need(
      passwordLinksEnabled &&
        (!personalEmail ||
          broken(emailAddress, personalEmail, true) ||
          personalEmail.toLowerCase() === username + '@' + domain),
      '개인 이메일을 확인해 주세요.',
    )
    const malformed = username && broken(accountId(domain), username, true)
    if (!username) need(true, '아이디를 입력해 주세요.')
    else if (malformed) need(true, '아이디 · ' + malformed)
    else if (seen.has(username)) need(true, '명단에 중복된 아이디')
    else need(existing.has(username + '@' + domain), '이미 사용 중인 아이디')
    need(!displayName || displayName.length > 100, '이름을 확인해 주세요.')
    need(matches.length > 1, '같은 이름의 조직은 개별 발급해 주세요.')
    need(!matches.length, '등록된 부서 이름을 입력해 주세요.')
    need(!listed(catalog.userTypes, userType), '사용자 유형 목록에 없는 값')
    need(!listed(catalog.titles, title), '직책 목록에 없는 값')
    if (employeeNumber || position || joinedOn) {
      need(!record, '인사 정보를 등록하려면 직급과 입사일을 모두 입력해 주세요.')
      // Without a known team it is not yet clear who may enter this.
      need(matches.length === 1 && !scoped, '인사 정보는 이 부서의 인사 담당자만 입력할 수 있어요.')
      need(employeeNumber.length > 100, '사번은 100자 이내로 입력해 주세요.')
      if (employeeNumber && numbers.has(employeeNumber)) need(true, '명단에 중복된 사번')
      else need(taken.has(employeeNumber), '이미 사용 중인 사번')
      need(joinedOn && !isDate(joinedOn), '입사일은 실제 날짜로 입력해 주세요. 예) 2026-03-02')
      need(!listed(catalog.ranks, position), '직급 목록에 없는 값')
    }
    if (employeeNumber) numbers.add(employeeNumber)
    seen.add(username)
    return {
      row,
      issues,
      team,
      account: {
        username,
        ...(passwordLinksEnabled ? { personalEmail } : {}),
        displayName,
        teamIds: matches.map((t) => t.id),
        roles: { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [] },
        ...(userType && { userType }),
        ...(title && { contact: { title } }),
        ...(record && { record }),
      },
    }
  })
}
export function BulkAccounts(props: Props) {
  const { client, domain, save, busy, error } = props
  const [rows, load] = useState<Entry[]>([])
  const [filename, setFilename] = useState('')
  const [reading, wait] = useState(false)
  const [templateError, setTemplateError] = useState('')
  const fields = useFieldErrors<'file'>('ma-bulk')
  async function preview(file?: File) {
    props.onReviewTitle()
    setFilename(file?.name ?? '')
    fields.clear()
    setTemplateError('')
    load([])
    if (!file) return
    wait(true)
    try {
      const source = await readFile(file)
      const mine = props.members.find((m) => m.id === props.me)?.roles
      const numbered = source.slice(1).some(({ values }) => values[header.split(',').indexOf('사번')])
      // Without them the server still refuses a number in use, only without naming the row.
      const records =
        numbered && keepsRecords(mine)
          ? await client.list<Schema['HRRecord']>('/hr/records').catch(() => [])
          : []
      load(review(source, props, new Set(records.map((record) => record.employeeNumber))))
      props.onReviewTitle('발급 내용 확인')
    } catch (e) {
      fields.show(
        'file',
        e instanceof Error && /^(CSV|1MB|첫 행|한 번에)/.test(e.message)
          ? e.message
          : '파일을 읽지 못했어요. UTF-8 CSV 또는 XLSX 형식으로 다시 저장해 주세요.',
      )
    } finally {
      wait(false)
    }
  }
  const errors = rows.filter((r) => r.issues.length).length
  const issue = () =>
    fields.check({
      file: !rows.length
        ? '구성원 명단 파일을 선택해 주세요.'
        : errors > 0 && '확인이 필요한 행을 고친 파일을 다시 선택해 주세요.',
    })
  return (
    <div className="mx-form">
      {!rows.length && (
        <>
          <div className="ma-bulk-template">
            <div className="mx-inline">
              <FileSpreadsheet size={18} />
              <b>예시 양식</b>
            </div>
            <a
              className="mx-download"
              href={'data:text/csv;charset=utf-8,' + encodeURIComponent(template)}
              download="밍글-구성원.csv"
              onClick={(event) => {
                event.preventDefault()
                setTemplateError('')
                saveFile(new Blob([template], { type: 'text/csv' }), '밍글-구성원.csv').catch(() =>
                  setTemplateError('저장하지 못했어요. 다시 시도해 주세요.'),
                )
              }}
            >
              <Download size={16} />
              CSV 양식 받기
            </a>
          </div>
          <dl className="mx-facts">
            <div>
              <dt>필수 {basic.length}열</dt>
              <dd>{basic.join(', ')}</dd>
            </div>
            <div>
              <dt>선택 3열</dt>
              <dd>사용자 유형, 직책, 사번</dd>
            </div>
            <div>
              <dt>인사 2열</dt>
              <dd>직급, 입사일</dd>
            </div>
          </dl>
          <small className="mx-muted">
            필수 열만 있는 양식도 사용할 수 있어요. 인사 정보는 담당 부서에 한해 직급과 입사일을 함께 입력해
            주세요.
          </small>
        </>
      )}
      <div className={rows.length ? 'ma-bulk-change mx-inline' : 'mx-stack ma-upload'}>
        <label className="mf-pick mx-upload">
          <Upload size={16} aria-hidden />
          {filename ? '파일 다시 선택' : '파일 선택'}
          <input
            aria-label="구성원 명단"
            {...fields.field('file', { describedBy: 'mx-file-formats' })}
            type="file"
            disabled={reading || busy}
            accept=".csv,.xlsx"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0]
              if (file) void preview(file)
              e.currentTarget.value = ''
            }}
          />
        </label>
        {/* The reason goes above the format help. Once rows are shown the help is hidden and the
            picker sits in one row, so the reason moves under that row. */}
        {!rows.length && fields.message('file')}
        <small id="mx-file-formats" className="mx-muted" hidden={!!rows.length}>
          CSV 또는 XLSX · 1MB 이하 · 최대 40명
        </small>
        {filename && <span>{filename}</span>}
      </div>
      {rows.length > 0 && fields.message('file')}
      {reading && <p role="status">명단 확인 중…</p>}
      {rows.length > 0 && (
        <>
          <strong>
            {errors ? rows.length + '명 중 ' + errors + '명 확인 필요' : rows.length + '명 발급 준비 완료'}
          </strong>
          <div className="mx-list mx-bulk">
            {rows.map(({ row, account, team, issues }) => (
              <div key={row} className="ma-bulk-entry">
                <div className="mx-grow">
                  <b>
                    {row}행　{account.displayName} · {team}
                  </b>
                  {(account.userType || account.contact?.title || account.record) && (
                    <small>
                      {[
                        account.userType,
                        account.contact?.title,
                        account.record?.position,
                        account.record?.employeeNumber,
                        // A date that failed the check stays as typed so it can be found in the file.
                        account.record &&
                          (isDate(account.record.joinedOn)
                            ? dayLabel(account.record.joinedOn, true)
                            : account.record.joinedOn),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  )}
                  <small>
                    {account.username}@{domain}
                  </small>
                  {passwordLinksEnabled && <small>{account.personalEmail}</small>}
                </div>
                {issues.length > 0 && (
                  <Notice tone="danger">
                    <div>
                      {issues.map((issue) => (
                        <div key={issue}>{issue}</div>
                      ))}
                    </div>
                  </Notice>
                )}
              </div>
            ))}
          </div>
          {errors > 0 && (
            <Notice tone="warning">
              오류를 수정한 파일을 다시 선택해 주세요. 아직 발급된 계정은 없어요.
            </Notice>
          )}
        </>
      )}
      {alertFor(error || templateError)}
      <div className="mx-actions">
        <Button variant="secondary" onClick={props.cancel} disabled={busy}>
          취소
        </Button>
        <Button
          disabled={reading}
          loading={busy}
          onClick={() =>
            issue() &&
            save(
              () =>
                client.request('/admin/accounts', {
                  method: 'POST',
                  body: { accounts: rows.map((r) => r.account) },
                }),
              '계정 ' + rows.length + '개를 발급했어요.',
            )
          }
        >
          {rows.length ? rows.length + '명 계정 발급' : '입력 내용 확인'}
        </Button>
      </div>
    </div>
  )
}
