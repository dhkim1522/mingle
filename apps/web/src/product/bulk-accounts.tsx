import { passwordLinksEnabled } from './password-link-mode'
import { useState } from 'react'
import type { Schema } from '@mingle/contracts'
import { Button, Notice } from '@mingle/ui'
import { Download, FileSpreadsheet, Upload } from 'lucide-react'
import { alertFor } from './controls'
import './file.css'
import { usernamePattern } from './issued-accounts'
import type { Client } from './api'

type Props = {
  cancel: () => void
  client: Client
  busy: boolean
  error: string
  teams: Schema['Team'][]
  members: Schema['AdminMember'][]
  domain: string
  save: (job: () => Promise<unknown>, message: string) => void
}

type Entry = { row: number; account: Schema['StaffAccount']; issue: string; team: string }
const columns = passwordLinksEnabled ? ['아이디', '이름', '부서', '개인 이메일'] : ['아이디', '이름', '부서']
const header = columns.join(',')
const pattern = new RegExp('^(?:' + usernamePattern + ')$')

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
    else if (c === '"' || closed) throw Error('CSV 형식을 확인하세요.')
    else field += c
  }
  if (quoted) throw Error('CSV 형식을 확인하세요.')
  return rows
}

async function readFile(file: File) {
  if (file.size > 1024 * 1024) throw Error('1MB 이하의 파일을 선택하세요.')
  if (/\.xlsx$/i.test(file.name)) {
    const { default: readSheet } = await import('read-excel-file/browser')
    const [{ data }] = await readSheet(file, { worker: false })
    const rows: SourceRow[] = []
    data.forEach((row, index) => {
      const values = row.map((value) => String(value ?? '').trim())
      if (values.some(Boolean)) rows.push({ row: index + 1, values })
    })
    return rows
  }
  if (!/\.csv$/i.test(file.name)) throw Error('CSV나 XLSX 파일을 선택하세요.')
  return parseCsv(await file.text())
}
function review(rows: SourceRow[], { teams, members, domain }: Props): Entry[] {
  if (rows[0]?.values.length !== columns.length || rows[0].values.join(',') !== header)
    throw Error('첫 행은 ' + columns.join(', ') + ' 순서로 작성하세요.')
  if (rows.length < 2 || rows.length > 41) throw Error('한 번에 1~40명까지 발급할 수 있어요.')
  const seen = new Set<string>()
  return rows.slice(1).map(({ row, values }) => {
    const [id = '', displayName = '', team = '', personalEmail = ''] = values
    const username = id.toLowerCase()
    const matches = teams.filter((t) => t.name === team)
    const issue =
      values.length > columns.length
        ? '열 개수를 확인하세요.'
        : passwordLinksEnabled &&
            (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(personalEmail) ||
              personalEmail.length > 254 ||
              personalEmail.toLowerCase() === username + '@' + domain)
          ? '개인 이메일을 확인하세요.'
          : !pattern.test(username)
            ? '아이디 형식 오류'
            : seen.has(username)
              ? '명단에 중복된 아이디'
              : members.some((m) => m.email === username + '@' + domain)
                ? '이미 사용 중인 아이디'
                : !displayName || displayName.length > 100
                  ? '이름을 확인하세요.'
                  : matches.length > 1
                    ? '같은 이름의 팀은 개별 발급하세요.'
                    : !matches.length
                      ? '등록된 부서 이름을 입력하세요.'
                      : ''
    seen.add(username)
    return {
      row,
      issue,
      team,
      account: {
        username,
        ...(passwordLinksEnabled ? { personalEmail } : {}),
        displayName,
        teamIds: matches.map((t) => t.id),
        roles: { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [] },
      },
    }
  })
}
export function BulkAccounts(props: Props) {
  const { client, domain, save, busy, error } = props
  const [rows, load] = useState<Entry[]>([])
  const [filename, setFilename] = useState('')
  const [reading, wait] = useState(false)
  const [issue, report] = useState('')
  async function preview(file?: File) {
    setFilename(file?.name ?? '')
    report('')
    load([])
    if (!file) return
    wait(true)
    try {
      const source = await readFile(file)
      load(review(source, props))
    } catch (e) {
      report(
        e instanceof Error && /^(CSV|1MB|첫 행|한 번에)/.test(e.message)
          ? e.message
          : '파일을 읽지 못했어요. UTF-8 CSV 또는 XLSX 형식으로 다시 저장하세요.',
      )
    } finally {
      wait(false)
    }
  }
  const errors = rows.filter((r) => r.issue).length
  return (
    <div className="mx-form">
      <Notice>일반 구성원을 한 번에 40명까지 발급해요. 관리자 권한은 발급 후 지정해 주세요.</Notice>
      <div className="mx-stack">
        <div className="mx-inline">
          <FileSpreadsheet size={18} />
          <b>{columns.join(' · ')}</b>
        </div>
        <p className="mx-muted">
          첫 시트의 부서명은 등록된 팀 이름과 같아야 해요. 아이디에 @{domain}이 자동으로 붙어요.
        </p>
        <a
          className="mx-download"
          href={'data:text/csv;charset=utf-8,' + encodeURIComponent('\ufeff' + header + '\r\n')}
          download="밍글-구성원.csv"
        >
          <Download size={16} />
          CSV 양식 받기
        </a>
      </div>
      <div className="mx-stack ma-upload">
        <label className="mf-pick mx-upload">
          <Upload size={16} aria-hidden />
          {filename ? '명단 다시 선택' : '직원 명단 선택'}
          <input
            aria-label="직원 명단"
            aria-describedby="mx-file-formats"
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
        <small id="mx-file-formats" className="mx-muted">
          CSV · XLSX · 1MB 이하
        </small>
        {filename && <span>{filename}</span>}
      </div>
      {reading && <p role="status">명단 확인 중…</p>}
      {rows.length > 0 && (
        <>
          <strong>
            총 {rows.length}명 · 오류 {errors}건
          </strong>
          <div className="mx-list mx-bulk">
            {rows.map(({ row, account, team, issue }) => (
              <div key={row}>
                <div className="mx-grow">
                  <b>
                    {row}행　{account.displayName} · {team}
                  </b>
                  <small>
                    {account.username}@{domain}
                  </small>
                  {passwordLinksEnabled && <small>{account.personalEmail}</small>}
                </div>
                {issue && <Notice tone="danger">{issue}</Notice>}
              </div>
            ))}
          </div>
          {errors > 0 && <Notice tone="warning">오류를 모두 수정한 뒤 파일을 다시 선택해 주세요.</Notice>}
        </>
      )}
      {alertFor(issue || error)}
      <div className="mx-actions">
        <Button variant="secondary" onClick={props.cancel} disabled={busy}>
          취소
        </Button>
        <Button
          disabled={!rows.length || !!errors || reading}
          loading={busy}
          onClick={() =>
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
          {rows.length ? rows.length + '명 계정 발급' : '계정 발급'}
        </Button>
      </div>
    </div>
  )
}
