import type { Schema } from '@mingle/contracts'
import {
  Badge,
  Button,
  Checkbox,
  EmptyState,
  IconButton,
  IconTile,
  Input,
  Modal,
  Notice,
  Select,
  Switch,
  Textarea,
} from '@mingle/ui'
import {
  ArrowDown,
  ArrowUp,
  BriefcaseBusiness,
  CalendarDays,
  ChevronRight,
  Files,
  FileText,
  GripVertical,
  Hash,
  Heading,
  Import,
  Info,
  List,
  type LucideIcon,
  Paperclip,
  Pencil,
  Plus,
  Sheet,
  TextQuote,
  X,
} from 'lucide-react'
import { useCallback, useState } from 'react'
import { ApiError, type Client } from './api'
import { nameOf, type Person, problem, useWrite } from './business-common'
import { alertFor, Loading, useAction, useLoad } from './controls'

export type ApprovalForm = Schema['ApprovalForm']
export type FormField = Schema['FormField']
type Kind = Schema['FormFieldKind']
type Column = Schema['FormColumn']
type Draft = Schema['ApprovalFormInput']

export const kindLabels: Record<Kind, string> = {
  text: '짧은 글',
  longText: '긴 글',
  number: '숫자',
  amount: '금액',
  date: '날짜',
  choice: '선택 목록',
  file: '첨부 파일',
  table: '표',
}
const kindIcons: Record<Kind, LucideIcon> = {
  text: Heading,
  longText: TextQuote,
  number: Hash,
  amount: Hash,
  date: CalendarDays,
  choice: List,
  file: Paperclip,
  table: Sheet,
}
const columnLabels: Record<Column['kind'], string> = { text: '글', number: '숫자', amount: '금액' }
const tones = ['lilac', 'mint', 'blue', 'peach', 'rose'] as const
export function formIcon(form: { name: string; fields: FormField[] }): LucideIcon {
  if (form.fields.some((f) => f.kind === 'table')) return Sheet
  if (/출장/.test(form.name)) return BriefcaseBusiness
  if (form.fields.some((f) => f.kind === 'file')) return Files
  return FileText
}
export function formTone(index: number) {
  return tones[index % tones.length]
}
const key = () => crypto.randomUUID().replaceAll('-', '').slice(0, 12)

export function routeLabel(people: Person[], ids: string[]) {
  return ids.length ? ids.map((id) => nameOf(people, id)).join(' → ') : ''
}
function summary(people: Person[], form: ApprovalForm) {
  const route = routeLabel(people, form.approverIds)
  return [
    `입력 항목 ${form.fields.length}개`,
    !form.active ? '새 기안에서 숨김' : route ? `기본 결재선 ${route}` : '기본 결재선 없음',
  ].join(' · ')
}

export function ApprovalForms({ client, people }: { client: Client; people: Person[] }) {
  const state = useLoad(
    useCallback(
      async (signal: AbortSignal) =>
        (await client.request<Schema['ApprovalFormList']>('/admin/approval-forms', { signal })).items,
      [client],
    ),
    { keepOnReload: true },
  )
  const [editing, edit] = useState<ApprovalForm | 'new'>()
  const [notice, notify] = useState('')
  const starter = useAction()
  const write = useWrite(client)
  const items = state.data
  const active = items?.filter((f) => f.active).length ?? 0
  function addDefaults() {
    void starter.run(async () => {
      try {
        await write('/admin/approval-forms/defaults')
        notify('기본 양식 3개를 추가했어요.')
        state.reload()
      } catch (e) {
        starter.setError(problem(e))
        if (e instanceof ApiError && e.status === 409) state.reload()
      }
    })
  }
  return (
    <div className="ma-policy biz-forms">
      <section className="biz-card ma-policy-editor">
        <div className="biz-between">
          <h2 className="biz-heading">
            결재 양식
            <Badge>{items?.length ?? 0}개</Badge>
          </h2>
          {!!items?.length && (
            <Button
              onClick={() => {
                notify('')
                edit('new')
              }}
            >
              <Plus size={17} />
              양식 만들기
            </Button>
          )}
        </div>
        {notice && <Notice tone="success">{notice}</Notice>}
        {alertFor(starter.error)}
        {!items ? (
          <Loading {...state} />
        ) : !items.length ? (
          <EmptyState
            icon={FileText}
            title="아직 만든 양식이 없어요"
            description="양식이 없으면 구성원은 제목과 내용만 쓰는 일반 기안을 사용해요."
          >
            <div className="mx-inline">
              <Button variant="secondary" loading={starter.busy} onClick={addDefaults}>
                <Import size={16} />
                기본 양식 불러오기
              </Button>
              <Button disabled={starter.busy} onClick={() => edit('new')}>
                <Plus size={16} />
                양식 만들기
              </Button>
            </div>
          </EmptyState>
        ) : (
          <div className="biz-list">
            {items.map((form, index) => (
              <button
                type="button"
                key={form.id}
                onClick={() => {
                  notify('')
                  edit(form)
                }}
              >
                <IconTile icon={formIcon(form)} tone={form.active ? formTone(index) : 'gray'} />
                <span className="biz-grow">
                  <strong className="biz-list-title">{form.name}</strong>
                  <small>{summary(people, form)}</small>
                </span>
                <Badge tone={form.active ? 'success' : 'neutral'}>
                  {form.active ? '사용 중' : '사용 안 함'}
                </Badge>
                <ChevronRight size={16} />
              </button>
            ))}
          </div>
        )}
      </section>
      <section className="biz-card ma-scope">
        <h2 className="ma-title">
          <IconTile icon={Info} size="section" />
          양식 안내
        </h2>
        <dl className="mx-facts">
          <div>
            <dt>사용 중</dt>
            <dd>{active}개</dd>
          </div>
          <div>
            <dt>사용 안 함</dt>
            <dd>{(items?.length ?? 0) - active}개</dd>
          </div>
        </dl>
        <Notice>양식을 고쳐도 이미 올린 기안은 올릴 때의 양식 그대로 남아요.</Notice>
      </section>
      {editing && (
        <FormEditor
          client={client}
          people={people}
          form={editing === 'new' ? undefined : editing}
          close={() => edit(undefined)}
          saved={(message) => {
            edit(undefined)
            notify(message)
            state.reload()
          }}
        />
      )}
    </div>
  )
}

type Issues = { name?: string; fields?: string; items: Record<string, string> }
function check(draft: Draft): Issues {
  const items: Record<string, string> = {}
  for (const field of draft.fields) {
    if (!field.label.trim()) items[field.id] = '항목 이름을 입력하세요.'
    else if (field.kind === 'choice' && !field.options?.length)
      items[field.id] = '선택지를 하나 이상 입력하세요.'
    else if (field.kind === 'choice' && new Set(field.options).size !== field.options?.length)
      items[field.id] = '같은 선택지가 있어요.'
    else if (field.kind === 'table' && (!field.columns?.length || field.columns.some((c) => !c.label.trim())))
      items[field.id] = '표의 열 이름을 입력하세요.'
  }
  return {
    name: draft.name.trim() ? undefined : '양식 이름을 입력하세요.',
    fields: draft.fields.length ? undefined : '입력 항목을 하나 이상 추가하세요.',
    items,
  }
}
function normalize(draft: Draft): Draft {
  return {
    name: draft.name.trim(),
    ...(draft.description?.trim() ? { description: draft.description.trim() } : {}),
    fields: draft.fields.map((f) => {
      const item: FormField = { id: f.id, label: f.label.trim(), kind: f.kind, required: f.required }
      if (f.kind === 'choice') item.options = f.options?.map((o) => o.trim()).filter(Boolean)
      if (f.kind === 'table') item.columns = f.columns?.map((c) => ({ ...c, label: c.label.trim() }))
      return item
    }),
    approverIds: draft.approverIds,
    referenceIds: draft.referenceIds,
    active: draft.active,
  }
}

function FormEditor({
  client,
  people,
  form,
  close,
  saved,
}: {
  client: Client
  people: Person[]
  form?: ApprovalForm
  close: () => void
  saved: (message: string) => void
}) {
  const [draft, setDraft] = useState<Draft>(
    form
      ? {
          name: form.name,
          description: form.description ?? '',
          fields: form.fields,
          approverIds: form.approverIds,
          referenceIds: form.referenceIds,
          active: form.active,
        }
      : { name: '', description: '', fields: [], approverIds: [], referenceIds: [], active: true },
  )
  const [open, setOpen] = useState<string>()
  const [shown, show] = useState(false)
  const action = useAction()
  const write = useWrite(client)
  const issues = check(draft)
  const invalid = !!issues.name || !!issues.fields || Object.keys(issues.items).length > 0
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch })
  const setField = (id: string, patch: Partial<FormField>) =>
    set({ fields: draft.fields.map((f) => (f.id === id ? { ...f, ...patch } : f)) })
  const files = draft.fields.filter((f) => f.kind === 'file').length
  function move(index: number, step: number) {
    const next = [...draft.fields]
    const [item] = next.splice(index, 1)
    next.splice(index + step, 0, item)
    set({ fields: next })
  }
  function save() {
    show(true)
    if (invalid) {
      const first = Object.keys(issues.items)[0]
      if (first) setOpen(first)
      return
    }
    void action.run(async () => {
      try {
        const body = normalize(draft)
        if (form) await write(`/admin/approval-forms/${form.id}`, body, form.etag, 'PUT')
        else await write('/admin/approval-forms', body)
        saved(form ? `${body.name} 양식을 저장했어요.` : `${body.name} 양식을 만들었어요.`)
      } catch (e) {
        action.setError(
          e instanceof ApiError && e.code === 'DUPLICATE_ENTRY'
            ? '같은 이름의 양식이 있어요. 다른 이름을 입력하세요.'
            : e instanceof ApiError && e.status === 412
              ? '다른 곳에서 이 양식을 먼저 바꿨어요. 닫고 다시 열어 주세요.'
              : problem(e),
        )
      }
    })
  }
  const available = people.filter(
    (p) => !draft.approverIds.includes(p.id) && !draft.referenceIds.includes(p.id),
  )
  return (
    <Modal title={form ? '양식 편집' : '양식 만들기'} open onOpenChange={() => !action.busy && close()}>
      <div className="biz-form biz-form-editor">
        <label htmlFor="biz-form-name" className={shown && issues.name ? 'biz-invalid' : undefined}>
          양식 이름
          <Input
            id="biz-form-name"
            value={draft.name}
            maxLength={60}
            aria-invalid={shown && !!issues.name}
            aria-describedby={shown && issues.name ? 'biz-form-name-error' : undefined}
            onChange={(e) => set({ name: e.target.value })}
          />
          {shown && issues.name && (
            <small id="biz-form-name-error" className="biz-error">
              {issues.name}
            </small>
          )}
        </label>
        <label htmlFor="biz-form-description">
          설명 (선택)
          <Input
            id="biz-form-description"
            value={draft.description ?? ''}
            maxLength={200}
            onChange={(e) => set({ description: e.target.value })}
          />
        </label>
        <div className="biz-between">
          <strong>입력 항목</strong>
          <Button
            size="sm"
            variant="secondary"
            disabled={draft.fields.length >= 30}
            onClick={() => {
              const id = key()
              set({ fields: [...draft.fields, { id, label: '', kind: 'text', required: false }] })
              setOpen(id)
            }}
          >
            <Plus size={16} />
            항목 추가
          </Button>
        </div>
        {shown && issues.fields && <small className="biz-error">{issues.fields}</small>}
        <ol className="biz-field-list">
          {draft.fields.map((field, index) => {
            const Icon = kindIcons[field.kind]
            const problemText = shown ? issues.items[field.id] : undefined
            return (
              <li key={field.id} data-invalid={!!problemText || undefined}>
                <div className="biz-field-row">
                  <GripVertical size={16} aria-hidden className="biz-grip" />
                  <span className="biz-grow">
                    <b>{field.label || '이름 없는 항목'}</b>
                    {field.required && <Badge tone="rose">필수</Badge>}
                  </span>
                  <small className="biz-kind">
                    <Icon size={15} aria-hidden />
                    {kindLabels[field.kind]}
                  </small>
                  <IconButton
                    label={`${field.label || '항목'} 편집`}
                    aria-expanded={open === field.id}
                    onClick={() => setOpen(open === field.id ? undefined : field.id)}
                  >
                    <Pencil size={16} />
                  </IconButton>
                  <IconButton
                    label={`${field.label || '항목'} 삭제`}
                    onClick={() => set({ fields: draft.fields.filter((f) => f.id !== field.id) })}
                  >
                    <X size={16} />
                  </IconButton>
                </div>
                {problemText && <small className="biz-error">{problemText}</small>}
                {open === field.id && (
                  <FieldEditor
                    field={field}
                    canFile={files === 0 || field.kind === 'file'}
                    change={(patch) => setField(field.id, patch)}
                    up={index > 0 ? () => move(index, -1) : undefined}
                    down={index < draft.fields.length - 1 ? () => move(index, 1) : undefined}
                  />
                )}
              </li>
            )
          })}
        </ol>
        <small className="biz-muted">문서 제목과 내용은 모든 양식에 기본으로 들어가요.</small>
        <strong>기본 결재선</strong>
        <div className="biz-columns">
          <PeopleChain
            label="결재자"
            people={people}
            available={available}
            ids={draft.approverIds}
            max={10}
            change={(approverIds) => set({ approverIds })}
          />
          <PeopleChain
            label="참조자 (선택)"
            people={people}
            available={available}
            ids={draft.referenceIds}
            max={20}
            change={(referenceIds) => set({ referenceIds })}
          />
        </div>
        <div className="biz-switch-row">
          <div>
            <strong>새 기안에서 사용</strong>
            <p>끄면 구성원이 이 양식을 고를 수 없어요. 이미 올린 문서는 그대로예요.</p>
          </div>
          <Switch
            label="새 기안에서 사용"
            checked={draft.active}
            onCheckedChange={(active) => set({ active })}
          />
        </div>
        {alertFor(action.error)}
        <div className="mx-actions">
          <Button variant="secondary" disabled={action.busy} onClick={close}>
            취소
          </Button>
          <Button loading={action.busy} onClick={save}>
            저장
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function PeopleChain({
  label,
  people,
  available,
  ids,
  max,
  change,
}: {
  label: string
  people: Person[]
  available: Person[]
  ids: string[]
  max: number
  change: (ids: string[]) => void
}) {
  const id = 'biz-chain-' + (label.startsWith('결재') ? 'approvers' : 'references')
  return (
    <div className="biz-chain">
      <label htmlFor={id}>
        {label}
        <Select
          id={id}
          value=""
          disabled={ids.length >= max || !available.length}
          onChange={(e) => {
            if (e.target.value) change([...ids, e.target.value])
          }}
        >
          <option value="">{ids.length ? routeLabel(people, ids) : '선택 안 함'}</option>
          {available.map((p) => (
            <option key={p.id} value={p.id}>
              {nameOf(people, p.id)}
            </option>
          ))}
        </Select>
      </label>
      {ids.length > 0 && (
        <div className="biz-chips">
          {ids.map((pid, i) => (
            <span key={pid} className="biz-chip">
              {label.startsWith('결재') && <small>{i + 1}</small>}
              {nameOf(people, pid)}
              <IconButton
                label={`${nameOf(people, pid)} 빼기`}
                onClick={() => change(ids.filter((x) => x !== pid))}
              >
                <X size={14} />
              </IconButton>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

function FieldEditor({
  field,
  canFile,
  change,
  up,
  down,
}: {
  field: FormField
  canFile: boolean
  change: (patch: Partial<FormField>) => void
  up?: () => void
  down?: () => void
}) {
  const base = 'biz-field-' + field.id
  return (
    <div className="biz-field-editor">
      <div className="biz-columns">
        <label htmlFor={base + '-label'}>
          항목 이름
          <Input
            id={base + '-label'}
            value={field.label}
            maxLength={40}
            onChange={(e) => change({ label: e.target.value })}
          />
        </label>
        <label htmlFor={base + '-kind'}>
          종류
          <Select
            id={base + '-kind'}
            value={field.kind}
            onChange={(e) => {
              const kind = e.target.value as Kind
              change({
                kind,
                options: kind === 'choice' ? (field.options ?? ['']) : undefined,
                columns:
                  kind === 'table'
                    ? (field.columns ?? [
                        { id: key(), label: '항목', kind: 'text' },
                        { id: key(), label: '금액', kind: 'amount' },
                      ])
                    : undefined,
              })
            }}
          >
            {(Object.keys(kindLabels) as Kind[])
              .filter((k) => k !== 'file' || canFile)
              .map((k) => (
                <option key={k} value={k}>
                  {kindLabels[k]}
                </option>
              ))}
          </Select>
        </label>
      </div>
      {!canFile && <small className="biz-muted">첨부 파일 항목은 양식마다 하나만 넣을 수 있어요.</small>}
      {field.kind === 'choice' && (
        <label htmlFor={base + '-options'}>
          선택지 (한 줄에 하나)
          <Textarea
            id={base + '-options'}
            rows={3}
            value={(field.options ?? []).join('\n')}
            onChange={(e) => change({ options: e.target.value.split('\n').slice(0, 20) })}
          />
        </label>
      )}
      {field.kind === 'table' && (
        <fieldset className="biz-columns-editor">
          <legend>표의 열</legend>
          {(field.columns ?? []).map((column, i) => (
            <div key={column.id} className="biz-inline">
              <Input
                aria-label={`${i + 1}번째 열 이름`}
                value={column.label}
                maxLength={40}
                onChange={(e) =>
                  change({
                    columns: field.columns?.map((c) =>
                      c.id === column.id ? { ...c, label: e.target.value } : c,
                    ),
                  })
                }
              />
              <Select
                aria-label={`${i + 1}번째 열 종류`}
                compact
                value={column.kind}
                onChange={(e) =>
                  change({
                    columns: field.columns?.map((c) =>
                      c.id === column.id ? { ...c, kind: e.target.value as Column['kind'] } : c,
                    ),
                  })
                }
              >
                {(Object.keys(columnLabels) as Column['kind'][]).map((k) => (
                  <option key={k} value={k}>
                    {columnLabels[k]}
                  </option>
                ))}
              </Select>
              <IconButton
                label={`${column.label || i + 1 + '번째'} 열 삭제`}
                disabled={(field.columns?.length ?? 0) <= 1}
                onClick={() => change({ columns: field.columns?.filter((c) => c.id !== column.id) })}
              >
                <X size={14} />
              </IconButton>
            </div>
          ))}
          <Button
            size="sm"
            variant="ghost"
            disabled={(field.columns?.length ?? 0) >= 6}
            onClick={() =>
              change({ columns: [...(field.columns ?? []), { id: key(), label: '', kind: 'text' }] })
            }
          >
            <Plus size={14} />열 추가
          </Button>
        </fieldset>
      )}
      <div className="biz-between">
        <Checkbox
          label="필수 항목"
          checked={field.required}
          onChange={(e) => change({ required: e.target.checked })}
        />
        <span className="mx-inline">
          <IconButton label="위로 옮기기" disabled={!up} onClick={up}>
            <ArrowUp size={16} />
          </IconButton>
          <IconButton label="아래로 옮기기" disabled={!down} onClick={down}>
            <ArrowDown size={16} />
          </IconButton>
        </span>
      </div>
    </div>
  )
}
