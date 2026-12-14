import type { Schema } from '@mingle/contracts'
import { themes } from '@mingle/themes'
import { Button, Input, Modal, Notice, Select, Textarea } from '@mingle/ui'
import { useRef, useState } from 'react'
import { ApiError, type Client } from './api'
import { alertFor, read, submitted, useAction } from './controls'

type Row = Schema['OwnerRecord']
type Field = {
  key: string
  label: string
  value?: string | null
  type?: 'date' | 'choice' | 'text' | 'json' | 'long'
  optional?: boolean
  choices?: Record<string, string>
}
function fields(row: Row): Field[] {
  switch (row.collection) {
    case 'members':
      return [
        {
          key: 'status',
          label: '계정 상태',
          type: 'choice',
          value: row.value.status,
          choices: { active: '활성', suspended: '정지' },
        },
        ...(row.value.status === 'suspended' && row.value.teamIds.length
          ? [
              {
                key: 'restoration',
                label: '복직할 소속',
                type: 'choice' as const,
                value: '',
                choices: {
                  '': '소속을 선택하세요',
                  ...(row.previousTeams ? { previous: '이전 소속 · ' + row.previousTeams } : {}),
                  none: '소속 팀 없이 복직',
                },
              },
            ]
          : []),
        {
          key: 'admin',
          label: '고객사 관리자',
          type: 'choice',
          value: String(row.value.roles.admin),
          choices: { true: '부여', false: '미부여' },
        },
      ]
    case 'teams':
      return [{ key: 'name', label: '팀 이름', value: row.value.name }]
    case 'settings':
      return [
        { key: 'timeZone', label: '기준 시간대', value: row.value.timeZone },
        {
          key: 'theme',
          label: '테마',
          type: 'choice',
          value: row.value.theme,
          choices: Object.fromEntries(Object.entries(themes).map(([key, theme]) => [key, theme.name])),
        },
      ]
    case 'tasks':
      return [
        { key: 'title', label: '업무 제목', value: row.value.title },
        { key: 'description', label: '설명', type: 'long', optional: true, value: row.value.description },
        { key: 'dueOn', type: 'date', label: '마감일', optional: true, value: row.value.dueOn },
        {
          key: 'status',
          type: 'choice',
          label: '진행 상태',
          value: row.value.status,
          choices: { todo: '할 일', doing: '진행 중', done: '완료' },
        },
      ]
    case 'events':
      return [
        { key: 'title', label: '일정 제목', value: row.value.title },
        { key: 'startsAt', label: '시작 시각 (ISO 8601)', value: row.value.startsAt },
        { key: 'endsAt', label: '종료 시각 (ISO 8601)', value: row.value.endsAt },
      ]
    case 'records':
      return [
        { key: 'employeeNumber', label: '사번', value: row.value.employeeNumber },
        { key: 'department', label: '부서', value: row.value.department },
        { key: 'position', label: '직급', value: row.value.position },
        { key: 'effectiveFrom', label: '발령일', type: 'date' },
      ]
    case 'contracts':
      return [
        { key: 'title', label: '계약 제목', value: row.value.title },
        { key: 'validFrom', type: 'date', label: '시작일', value: row.value.validFrom },
        { key: 'validTo', type: 'date', label: '종료일', optional: true, value: row.value.validTo },
      ]
    case 'workPolicies':
    case 'leavePolicies':
    case 'approvalPolicies':
      return [
        { key: 'effectiveFrom', type: 'date', label: '새 버전 적용일' },
        {
          key: 'rules',
          label: '정책 규칙 (JSON)',
          value: JSON.stringify(row.value.rules, null, 2),
          type: 'json',
        },
      ]
    default:
      return []
  }
}
type Props = {
  client: Client
  scope: string
  row: Row
  target: string
  title: string
  expired: () => void
  saved: () => void
  close: () => void
}
export function OwnerEditor({ client, scope, row, target, title, expired, saved, close }: Props) {
  const inputs = fields(row)
  const { collection, id, etag } = row
  const [review, check] = useState<{
    changes: Record<string, unknown>
    reason: string
    entries: [string, string][]
    key: string
  }>()
  const action = useAction()
  const reasonInput = useRef<HTMLInputElement>(null)
  function prepare(form: FormData) {
    const changes: Record<string, unknown> = {}
    const entries: [string, string][] = []
    const reason = read(form, 'reason')
    if (!reason) {
      reasonInput.current?.focus()
      return
    }
    for (const field of inputs) {
      const val = read(form, field.key)
      if (!val && !field.optional) {
        action.setError(field.label + ' 항목을 확인해 주세요.')
        return
      }
      entries.push([field.label, field.choices?.[val] ?? (val || '비움')])
      if (field.type === 'json') {
        try {
          changes[field.key] = JSON.parse(val)
        } catch {
          action.setError('정책 규칙의 JSON 형식을 확인해 주세요.')
          return
        }
      } else if (field.key === 'restoration' && row.collection === 'members') {
        changes.teamIds = val === 'previous' ? row.value.teamIds : []
      } else if (field.key === 'admin' && row.collection === 'members') {
        changes.roles = { ...row.value.roles, admin: val === 'true' }
        changes.teamIds ??= row.value.status === 'suspended' ? [] : row.value.teamIds
      } else changes[field.key] = field.type === 'date' && !val ? null : val
    }
    if (['records', 'contracts'].includes(collection) || collection.endsWith('Policies'))
      changes.reason = reason
    action.setError('')
    check({ changes, entries, reason, key: crypto.randomUUID() })
  }
  async function save() {
    if (!review) return
    try {
      await client.request('/platform/data/' + collection + '/' + id, {
        method: 'PATCH',
        etag,
        scope,
        key: review.key,
        body: { collection, reason: review.reason, changes: review.changes },
      })
      saved()
    } catch (e) {
      if (e instanceof ApiError && e.code === 'SCOPE_EXPIRED') expired()
      else throw e
    }
  }
  return (
    <Modal
      open
      width={collection === 'settings' ? 'narrow' : 'default'}
      title={title + (review ? ' 변경 확인' : ' 수정')}
      onOpenChange={(open) => {
        if (!open && !action.busy) close()
      }}
    >
      <div className="mx-form">
        <strong>{target}</strong>
        <small className="mx-muted">변경 사유와 작업자를 운영 기록에 남깁니다.</small>
        <details>
          <summary>식별자와 버전</summary>
          <small>
            {id} · {etag.replaceAll('"', '')}
          </small>
        </details>
        {collection === 'members' && (
          <Notice tone="warning">
            변경하면 해당 구성원은 다시 로그인해야 해요. 정지 시 권한이 회수되고 진행 중인 결재에 영향을 줄 수
            있어요.
          </Notice>
        )}
        {collection === 'contracts' && (
          <Notice>인사 담당자가 새 버전에 파일을 첨부할 때까지 기존 계약을 유지해요.</Notice>
        )}
        {collection.endsWith('Policies') && (
          <Notice>새 버전은 회사 시간대 기준 오늘부터 적용할 수 있어요.</Notice>
        )}
        <div hidden={!!review}>
          <form className="mx-form" onSubmit={submitted(prepare)}>
            {inputs.map((f) => (
              <label key={f.key} htmlFor={'op-' + f.key}>
                {f.label}
                {f.type === 'choice' ? (
                  <Select id={'op-' + f.key} name={f.key} defaultValue={f.value ?? ''}>
                    {Object.entries(f.choices ?? {}).map(([key, text]) => (
                      <option key={key} value={key}>
                        {text}
                      </option>
                    ))}
                  </Select>
                ) : f.type === 'json' || f.type === 'long' ? (
                  <Textarea
                    rows={f.type === 'json' ? 10 : 3}
                    id={'op-' + f.key}
                    name={f.key}
                    defaultValue={f.value ?? ''}
                    required={!f.optional}
                  />
                ) : (
                  <Input
                    id={'op-' + f.key}
                    name={f.key}
                    type={f.type ?? 'text'}
                    defaultValue={f.value ?? ''}
                    required={!f.optional}
                  />
                )}
              </label>
            ))}
            <label htmlFor="op-reason">
              변경 사유
              <Input
                id="op-reason"
                ref={reasonInput}
                name="reason"
                maxLength={500}
                required
                pattern=".*\S.*"
              />
            </label>
            <div className="mx-actions">
              <Button variant="secondary" onClick={close}>
                취소
              </Button>
              <Button type="submit">변경 내용 확인</Button>
            </div>
          </form>
        </div>
        {review && (
          <>
            <dl className="mx-facts">
              {review.entries.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd className="mx-wrap">{value}</dd>
                </div>
              ))}
              <div>
                <dt>사유</dt>
                <dd>{review.reason}</dd>
              </div>
            </dl>
            <div className="mx-actions">
              <Button
                variant="secondary"
                disabled={action.busy}
                onClick={() => {
                  action.setError('')
                  check(undefined)
                }}
              >
                다시 편집
              </Button>
              <Button onClick={() => action.run(save)} loading={action.busy}>
                변경 적용
              </Button>
            </div>
          </>
        )}
        {alertFor(action.error)}
      </div>
    </Modal>
  )
}
