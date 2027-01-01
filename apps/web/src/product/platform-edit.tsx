import type { Schema } from '@mingle/contracts'
import { Button, Input, Modal, Notice, Select, Textarea } from '@mingle/ui'
import { useRef } from 'react'
import { ApiError, type Client } from './api'
import { alertFor, read, submitted, useAction, useDiscardGuard } from './controls'
import { useFieldErrors } from './field-errors'
import { endAfter, type FieldRule } from './field-rules'
import { WhenPair, whenRule } from './when-field'
import { instant, wallClock } from './workspace-data'

type Row = Schema['OwnerRecord']
type Field = {
  key: string
  label: string
  value?: string | null
  type?: 'date' | 'choice' | 'text' | 'long'
  optional?: boolean
  choices?: Record<string, string>
}
function fields(row: Row, zone: string): Field[] {
  switch (row.collection) {
    case 'members': {
      const previous = row.value.teamIds.map((id) => row.names?.[id]).filter(Boolean)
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
                  '': '소속을 선택해 주세요',
                  ...(previous.length ? { previous: '이전 소속 · ' + previous.join(', ') } : {}),
                  none: '소속 조직 없이 복직',
                },
              },
            ]
          : []),
        {
          key: 'admin',
          label: '관리자',
          type: 'choice',
          value: String(row.value.roles.admin),
          choices: { true: '부여', false: '미부여' },
        },
      ]
    }
    case 'teams':
      return [{ key: 'name', label: '조직 이름', value: row.value.name }]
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
        {
          key: 'startsAt',
          label: '시작',
          value: wallClock(row.value.startsAt, zone),
        },
        { key: 'endsAt', label: '종료', value: wallClock(row.value.endsAt, zone) },
      ]
    case 'records':
      return [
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
    default:
      return []
  }
}
const saveCodes = {
  FUTURE_EFFECTIVE_DATE: ['effectiveFrom', '오늘까지의 날짜를 선택해 주세요.'],
  TEAM_EXISTS: ['name', '같은 이름의 조직이 있어요. 다른 이름을 입력해 주세요.'],
} as const
const order = whenRule(endAfter('startsAt', '종료 시간은 시작 시간보다 늦게 선택해 주세요.'))
// 을 after a final consonant, 를 otherwise.
function object(word: string) {
  const last = word.charCodeAt(word.length - 1) - 0xac00
  return word + (last >= 0 && last <= 11171 && last % 28 ? '을' : '를')
}
type Props = {
  client: Client
  scope: string
  zone: string
  row: Row
  target: string
  title: string
  expired: () => void
  saved: () => void
  close: () => void
}
export function OwnerEditor({ client, scope, zone, row, target, title, expired, saved, close }: Props) {
  const inputs = fields(row, zone)
  const { collection, id, etag } = row
  const action = useAction()
  const guard = useDiscardGuard()
  const form = useFieldErrors<string>('op')
  const [starts, ends] = ['startsAt', 'endsAt'].map((key) => inputs.find((f) => f.key === key))
  const singles = inputs.filter((f) => f !== starts && f !== ends)
  const when = (f: Field | undefined, rule: FieldRule<string>) => ({
    label: f?.label,
    title: f?.label ?? '',
    name: f?.key,
    value: f?.value ?? '',
    mark: form.field(f?.key ?? '', rule),
    misread: form.misread(f?.key ?? ''),
    message: form.message(f?.key ?? ''),
  })
  // The same change sent again after a lost response is the same request.
  const sent = useRef({ json: '', key: '' })
  function save(values: FormData) {
    const changes: Record<string, unknown> = {}
    const reason = read(values, 'reason')
    const found: Record<string, string | undefined> = {
      reason: reason ? undefined : '변경 사유를 입력해 주세요.',
    }
    for (const field of inputs) {
      const val = read(values, field.key)
      if (!val && !field.optional) {
        found[field.key] =
          object(field.label) + (field.type === 'choice' ? ' 선택해 주세요.' : ' 입력해 주세요.')
        continue
      }
      if (field.key === 'restoration' && row.collection === 'members') {
        changes.teamIds = val === 'previous' ? row.value.teamIds : []
      } else if (field.key === 'admin' && row.collection === 'members') {
        changes.roles = { ...row.value.roles, admin: val === 'true' }
        changes.teamIds ??= row.value.status === 'suspended' ? [] : row.value.teamIds
      } else if (row.collection === 'events' && (field.key === 'startsAt' || field.key === 'endsAt')) {
        // An untouched time keeps the seconds that the input does not show.
        const time = val === field.value ? row.value[field.key] : instant(val, zone)
        if (time) changes[field.key] = time
        else found[field.key] = '이 시간대에 없는 시간이에요. 다른 시간을 선택해 주세요.'
      } else changes[field.key] = field.type === 'date' && !val ? null : val
    }
    if (!form.check(found)) return
    if (collection === 'records' || collection === 'contracts') changes.reason = reason
    const body = { collection, reason, changes }
    const json = JSON.stringify(body)
    if (sent.current.json !== json) sent.current = { json, key: crypto.randomUUID() }
    void action.run(async () => {
      try {
        await client.request('/platform/data/' + collection + '/' + id, {
          method: 'PATCH',
          etag,
          scope,
          key: sent.current.key,
          body,
        })
        saved()
      } catch (e) {
        if (e instanceof ApiError && e.code === 'SCOPE_EXPIRED') expired()
        else if (!form.fromApi(e, saveCodes)) throw e
      }
    })
  }
  return (
    <Modal
      open
      title={title + ' 수정'}
      onOpenChange={(open) => {
        if (!open && !action.busy) guard.request(close)
      }}
    >
      {guard.dialog}
      <form className="mx-form" onChangeCapture={guard.markEdited} onSubmit={submitted(save)} noValidate>
        <strong>{target}</strong>
        {collection === 'members' && (
          <Notice tone="warning">
            변경하면 해당 구성원은 다시 로그인해야 해요. 정지 시 권한이 회수되고 진행 중인 결재에 영향을 줄 수
            있어요.
          </Notice>
        )}
        {collection === 'contracts' && (
          <Notice>인사 담당자가 변경 계약에 파일을 첨부할 때까지 기존 계약을 유지해요.</Notice>
        )}
        {singles.map((f) => (
          <label key={f.key} htmlFor={'op-' + f.key}>
            {f.label}
            {f.type === 'choice' ? (
              <Select id={'op-' + f.key} name={f.key} defaultValue={f.value ?? ''} {...form.field(f.key)}>
                {Object.entries(f.choices ?? {}).map(([key, text]) => (
                  <option key={key} value={key}>
                    {text}
                  </option>
                ))}
              </Select>
            ) : f.type === 'long' ? (
              <Textarea
                rows={3}
                id={'op-' + f.key}
                name={f.key}
                defaultValue={f.value ?? ''}
                {...form.field(f.key)}
              />
            ) : (
              <Input
                id={'op-' + f.key}
                name={f.key}
                type={f.type ?? 'text'}
                defaultValue={f.value ?? ''}
                {...form.field(f.key)}
              />
            )}
            {form.message(f.key)}
          </label>
        ))}
        {ends && (
          <WhenPair
            from={when(starts, whenRule())}
            to={when(ends, order)}
            onEndMoved={() => form.clear('endsAt')}
          />
        )}
        <label htmlFor="op-reason">
          변경 사유
          <Input id="op-reason" name="reason" {...form.field('reason', { limit: 500 })} />
          {form.message('reason')}
        </label>
        {alertFor(action.error)}
        <div className="mx-actions">
          <Button variant="secondary" disabled={action.busy} onClick={() => guard.request(close)}>
            취소
          </Button>
          <Button type="submit" loading={action.busy}>
            저장
          </Button>
        </div>
      </form>
    </Modal>
  )
}
