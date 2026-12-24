import { Button, Checkbox, FieldError, IconButton, Input, Select, Switch, Textarea } from '@mingle/ui'
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react'
import { useId } from 'react'
import { nameOf, type Person } from './business-common'
import {
  columnInvalid,
  type FormDraft,
  type ItemIssue,
  newKey,
  newOptions,
  optionInvalid,
} from './business-form-draft'
import { columnLabels, type FormColumn, type FormField, isDecoration } from './business-form-kinds'

export function routeLabel(people: Person[], ids: string[]) {
  return ids.map((id) => nameOf(people, id)).join(' → ')
}

/** The description, default route and availability of the whole form. */
export function FormSettings({
  draft,
  issue,
  people,
  change,
}: {
  draft: FormDraft
  /** What is wrong with the description. */
  issue?: string
  people: Person[]
  change: (patch: Partial<FormDraft>) => void
}) {
  const id = useId()
  const available = people.filter(
    (p) => !draft.approverIds.includes(p.id) && !draft.referenceIds.includes(p.id),
  )
  return (
    <div className="biz-form">
      <label htmlFor={id}>
        양식 설명 (선택)
        <Input
          id={id}
          value={draft.description ?? ''}
          aria-invalid={!!issue || undefined}
          aria-describedby={issue ? id + '-error' : undefined}
          onChange={(e) => change({ description: e.target.value })}
        />
        <FieldError id={id + '-error'}>{issue}</FieldError>
      </label>
      <PeopleChain
        label="기본 결재자 (선택)"
        ordered
        people={people}
        available={available}
        ids={draft.approverIds}
        max={5}
        change={(approverIds) => change({ approverIds })}
      />
      <PeopleChain
        label="기본 참조자 (선택)"
        people={people}
        available={available}
        ids={draft.referenceIds}
        max={10}
        change={(referenceIds) => change({ referenceIds })}
      />
      <div className="biz-switch-row">
        <div>
          <strong>새 기안에서 사용</strong>
          <p>끄면 구성원이 이 양식을 고를 수 없어요.</p>
        </div>
        <Switch
          label="새 기안에서 사용"
          checked={draft.active}
          onCheckedChange={(active) => change({ active })}
        />
      </div>
    </div>
  )
}

function PeopleChain({
  label,
  ordered,
  people,
  available,
  ids,
  max,
  change,
}: {
  label: string
  ordered?: boolean
  people: Person[]
  available: Person[]
  ids: string[]
  max: number
  change: (ids: string[]) => void
}) {
  const id = useId()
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
              {ordered && <small>{i + 1}</small>}
              {nameOf(people, pid)}
              <IconButton
                label={`${nameOf(people, pid)} 제거`}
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

/** Settings of one item. Only what its kind needs is shown. */
export function ItemSettings({
  field,
  issue,
  change,
  up,
  down,
  remove,
}: {
  field: FormField
  issue?: ItemIssue
  change: (patch: Partial<FormField>) => void
  up?: () => void
  down?: () => void
  remove: () => void
}) {
  const id = useId()
  const errorId = id + '-error'
  // The first control of the blamed part carries the error, so the editor can move focus to it.
  const mark = (part: ItemIssue['part'], invalid = true) =>
    issue?.part === part && invalid ? { 'aria-invalid': true, 'aria-describedby': errorId } : {}
  const message = (part: ItemIssue['part']) =>
    issue?.part === part && <FieldError id={errorId}>{issue.message}</FieldError>
  return (
    <div className="biz-form">
      {field.kind === 'notice' ? (
        <label htmlFor={id + '-text'}>
          안내 문구
          <Textarea
            id={id + '-text'}
            rows={4}
            value={field.text ?? ''}
            {...mark('text')}
            onChange={(e) => change({ text: e.target.value })}
          />
          {message('text')}
        </label>
      ) : (
        <label htmlFor={id + '-label'}>
          항목 이름
          <Input
            id={id + '-label'}
            value={field.label}
            {...mark('label')}
            onChange={(e) => change({ label: e.target.value })}
          />
          {message('label')}
        </label>
      )}
      {/* A department is always required, so there is nothing to choose. */}
      {!isDecoration(field.kind) && field.kind !== 'department' && (
        <Checkbox
          label="필수 항목"
          checked={field.required}
          onChange={(e) => change({ required: e.target.checked })}
        />
      )}
      {(field.kind === 'member' || field.kind === 'department') && (
        <Checkbox
          label={field.kind === 'member' ? '여러 명 고를 수 있음' : '여러 부서 고를 수 있음'}
          checked={!!field.multiple}
          onChange={(e) => change({ multiple: e.target.checked })}
        />
      )}
      {(field.kind === 'choice' || field.kind === 'multiChoice') && (
        <div className="biz-chain">
          <strong className="biz-form-label">선택지</strong>
          <OptionsEditor
            options={field.options ?? []}
            name="선택지"
            mark={(invalid) => mark('options', invalid)}
            change={(options) => change({ options })}
          />
          {message('options')}
        </div>
      )}
      {field.kind === 'table' && (
        <>
          <div className="biz-chain">
            <strong className="biz-form-label">열</strong>
            <ColumnsEditor
              columns={field.columns ?? []}
              mark={(invalid) => mark('columns', invalid)}
              change={(columns) => change({ columns })}
            />
            {message('columns')}
          </div>
          <div className="biz-chain">
            <strong className="biz-form-label">합계</strong>
            <Checkbox
              label="금액 열의 합계를 맨 아래에 보여 주기"
              checked={!!field.sum}
              onChange={(e) => change({ sum: e.target.checked })}
            />
            {field.sum && !field.columns?.some((c) => c.kind === 'amount') && (
              <small className="mx-muted">금액 열을 추가하면 합계가 보여요.</small>
            )}
          </div>
        </>
      )}
      <div className="biz-chain">
        <strong className="biz-form-label">순서</strong>
        <div className="bfe-moves">
          <Button variant="secondary" aria-disabled={!up} onClick={up}>
            <ArrowUp size={16} />
            위로
          </Button>
          <Button variant="secondary" aria-disabled={!down} onClick={down}>
            <ArrowDown size={16} />
            아래로
          </Button>
        </div>
      </div>
      <Button variant="secondary" className="bfe-remove" onClick={remove}>
        <Trash2 size={16} />이 항목 삭제
      </Button>
    </div>
  )
}

type Mark = (invalid: boolean) => { 'aria-invalid'?: boolean; 'aria-describedby'?: string }

function OptionsEditor({
  options,
  name,
  mark,
  change,
}: {
  options: string[]
  name: string
  mark: Mark
  change: (options: string[]) => void
}) {
  return (
    <div className="bfe-lines">
      {options.map((option, i) => (
        // Options are plain text without identity, so their position is the key.
        // biome-ignore lint/suspicious/noArrayIndexKey: positional options
        <div key={i}>
          <Input
            aria-label={`${name} ${i + 1}`}
            value={option}
            {...mark(optionInvalid(options, i))}
            onChange={(e) => change(options.map((o, j) => (j === i ? e.target.value : o)))}
          />
          <IconButton
            label={`${option || `${name} ${i + 1}`} 삭제`}
            disabled={options.length <= 1}
            onClick={() => change(options.filter((_, j) => j !== i))}
          >
            <X size={16} />
          </IconButton>
        </div>
      ))}
      <Button
        size="sm"
        variant="ghost"
        disabled={options.length >= 20}
        onClick={() => {
          let n = options.length + 1
          while (options.includes(`선택지 ${n}`)) n++
          change([...options, `선택지 ${n}`])
        }}
      >
        <Plus size={15} />
        {name} 추가
      </Button>
    </div>
  )
}

function ColumnsEditor({
  columns,
  mark,
  change,
}: {
  columns: FormColumn[]
  mark: Mark
  change: (columns: FormColumn[]) => void
}) {
  const set = (id: string, patch: Partial<FormColumn>) =>
    change(columns.map((c) => (c.id === id ? { ...c, ...patch } : c)))
  return (
    <div className="bfe-lines">
      {columns.map((column, i) => (
        <div key={column.id} data-column>
          <Input
            aria-label={`${i + 1}번째 열 이름`}
            value={column.label}
            {...mark(columnInvalid(column.label))}
            onChange={(e) => set(column.id, { label: e.target.value })}
          />
          <Select
            aria-label={`${i + 1}번째 열 종류`}
            value={column.kind}
            onChange={(e) => {
              const kind = e.target.value as FormColumn['kind']
              set(column.id, {
                kind,
                options: kind === 'choice' ? (column.options ?? newOptions()) : undefined,
              })
            }}
          >
            {(Object.keys(columnLabels) as FormColumn['kind'][]).map((k) => (
              <option key={k} value={k}>
                {columnLabels[k]}
              </option>
            ))}
          </Select>
          <IconButton
            label={`${column.label || `${i + 1}번째`} 열 삭제`}
            disabled={columns.length <= 1}
            onClick={() => change(columns.filter((c) => c.id !== column.id))}
          >
            <X size={16} />
          </IconButton>
          {column.kind === 'choice' && (
            <OptionsEditor
              options={column.options ?? []}
              name={`${column.label.trim() || `${i + 1}번째 열`} 선택지`}
              mark={(invalid) => mark(invalid && !!column.label.trim())}
              change={(options) => set(column.id, { options })}
            />
          )}
        </div>
      ))}
      <Button
        size="sm"
        variant="ghost"
        disabled={columns.length >= 6}
        onClick={() => change([...columns, { id: newKey(), label: '', kind: 'text' }])}
      >
        <Plus size={15} />열 추가
      </Button>
    </div>
  )
}
