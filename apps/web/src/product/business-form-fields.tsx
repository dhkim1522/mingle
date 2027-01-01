import type { Schema } from '@mingle/contracts'
import {
  AttachmentRow,
  Button,
  Checkbox,
  FieldError,
  FilePicker,
  IconButton,
  IconTile,
  Input,
  SearchField,
  Select,
  Textarea,
} from '@mingle/ui'
import { FileText, Info, Plus, X } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { type FieldErrors, toggle } from './business-common'
import {
  type ApprovalForm,
  cellShape,
  type FormField,
  formIcon,
  formRows,
  formTone,
  isDecoration,
  isNumeric as numeric,
  rowShape,
  useFormColumns,
} from './business-form-kinds'
import {
  DepartmentPicker,
  type DirectoryState,
  departmentsOf,
  type FormDirectory,
  followedValues,
  follows,
  leaderOf,
  referenceName,
} from './business-form-picker'
import { Loading } from './controls'
import { exceeds, type FieldRule, tooLong } from './field-rules'
import { attachmentHint, type RefusedFile, RefusedFiles } from './files'
import {
  amountIssue,
  amountRule,
  groupNumber,
  NumberInput,
  numberIssue,
  numberRule,
  plainNumber,
} from './number-input'
import { PeopleField } from './people-picker'
import { WhenPair, wholeWhen } from './when-field'
import { dayLabel, periodLabel } from './workspace-data'

export type FormDef = Schema['FormSnapshot']
export type Values = Schema['FormValues']
type Row = Record<string, string | number>
/** Tables hold objects. Choices, people and departments hold plain strings. */
const rowsOf = (value: unknown) =>
  (Array.isArray(value) ? value.filter((row) => typeof row === 'object') : []) as Row[]
export const listOf = (value: unknown) =>
  (Array.isArray(value) ? value.filter((item) => typeof item === 'string') : []) as string[]
const listKinds = ['multiChoice', 'member', 'department']
/** A period is stored as "start/end". Either side may still be empty while writing. */
const periodOf = (value: unknown) => {
  const [start = '', end = ''] = typeof value === 'string' ? value.split('/') : []
  return { start, end }
}
const joinPeriod = (start: string, end: string) => (start || end ? `${start}/${end}` : '')

export const formSteps = ['양식', '작성', '결재선', '요청']

export function snapshotOf(form: ApprovalForm): FormDef {
  return { id: form.id, version: form.version, name: form.name, fields: form.fields }
}

/** A saved figure as its input shows it. */
const written = (kind: string, value: string | number) =>
  numeric(kind) ? groupNumber(kind === 'amount' ? 'amount' : 'number', String(value)) : String(value)

/** Keeps only values that still belong to the given items. Text kept as typed; numbers parsed on save. */
export function carryValues(fields: FormField[], values: Values = {}, previous?: FormField[]): Values {
  const out: Values = {}
  for (const field of fields) {
    const value = values[field.id]
    if (value === undefined || field.kind === 'file' || isDecoration(field.kind)) continue
    const old = previous?.find((f) => f.id === field.id)
    if (previous && (old?.kind !== field.kind || !!old.time !== !!field.time)) continue
    if (field.kind === 'table') {
      if (!Array.isArray(value)) continue
      const ids = new Set(
        field.columns
          ?.filter(
            (c) => !previous || old?.columns?.some((column) => column.id === c.id && column.kind === c.kind),
          )
          .map((c) => c.id),
      )
      const fits = (id: string, cell: string | number) => {
        const column = field.columns?.find((c) => c.id === id)
        return ids.has(id) && (column?.kind !== 'choice' || !!column.options?.includes(String(cell)))
      }
      out[field.id] = rowsOf(value).map((row) =>
        Object.fromEntries(
          Object.entries(row)
            .filter(([k, v]) => fits(k, v))
            .map(([k, v]) => [k, written(field.columns?.find((c) => c.id === k)?.kind ?? 'text', v)]),
        ),
      )
    } else if (listKinds.includes(field.kind)) {
      const kept = listOf(value).filter((v) => field.kind !== 'multiChoice' || field.options?.includes(v))
      out[field.id] = field.kind === 'multiChoice' || field.multiple ? kept : kept.slice(0, 1)
    } else if (field.kind === 'choice' && !field.options?.includes(String(value))) continue
    else out[field.id] = typeof value === 'number' ? written(field.kind, value) : value
  }
  return out
}

/** A new document starts with its writer in the first one-person item. */
export function withAuthor(fields: FormField[], values: Values, me: string): Values {
  const leader = leaderOf(fields)
  return leader && values[leader.id] === undefined ? { ...values, [leader.id]: [me] } : values
}
/** Only what the writer entered: the prefilled writer and the departments that follow are left out. */
export function typedValues(fields: FormField[], values: Values, me: string): Values {
  const out = { ...values }
  const leader = leaderOf(fields)
  if (leader && JSON.stringify(listOf(values[leader.id])) === JSON.stringify([me])) delete out[leader.id]
  for (const field of fields) if (follows(field, fields)) delete out[field.id]
  return out
}
/** Someone without a department leaves the departments that follow them empty. */
function departmentless(field: FormField, fields: FormField[], values: Values, directory?: FormDirectory) {
  const leader = leaderOf(fields)
  const person = leader && listOf(values[leader.id])[0]
  return follows(field, fields) && !!person && departmentsOf(person, directory)?.length === 0
}

const filled = (value: unknown): boolean =>
  Array.isArray(value)
    ? value.some((row) => typeof row !== 'object' || Object.values(row).some(filled))
    : value !== undefined && value !== null && String(value).trim() !== ''
/** Whether moving to other form items would drop something already entered. */
export function losesValues(fields: FormField[], values: Values, next: FormField[]) {
  const before = carryValues(fields, values)
  const kept = carryValues(next, values, fields)
  return fields.some(
    ({ id }) => filled(values[id]) && JSON.stringify(kept[id]) !== JSON.stringify(before[id]),
  )
}
function parse(kind: string, value: string | number) {
  if (!numeric(kind) || typeof value === 'number') return value
  const text = plainNumber(kind === 'amount' ? 'amount' : 'number', value)
  if (!text) return ''
  const n = Number(text)
  return Number.isFinite(n) ? n : value
}

/** The request body for the server. Empty values are omitted. */
export function payload(fields: FormField[], values: Values): Values {
  const out: Values = {}
  for (const field of fields) {
    const value = values[field.id]
    if (value === undefined || field.kind === 'file' || isDecoration(field.kind)) continue
    if (listKinds.includes(field.kind)) {
      const chosen = listOf(value)
      if (chosen.length) out[field.id] = chosen
      continue
    }
    if (field.kind === 'period') {
      const { start, end } = periodOf(value)
      // A day still waiting for its time, or the other way round, is not a value yet.
      const [from, until] = field.time ? [start, end].map((at) => (wholeWhen(at) ? at : '')) : [start, end]
      if (from || until) out[field.id] = joinPeriod(from, until)
      continue
    }
    if (field.kind === 'table') {
      const rows = rowsOf(value)
        .map((row) =>
          Object.fromEntries(
            Object.entries(row)
              .map(([k, v]) => [k, parse(field.columns?.find((c) => c.id === k)?.kind ?? 'text', v)] as const)
              .filter(([, v]) => typeof v === 'number' || !!v.trim()),
          ),
        )
        .filter((row) => Object.keys(row).length)
      if (rows.length) out[field.id] = rows
      continue
    }
    const parsed = parse(field.kind, value as string | number)
    if (typeof parsed === 'string' && !parsed.trim()) continue
    out[field.id] = typeof parsed === 'string' ? parsed.trim() : parsed
  }
  return out
}

/** Marks a table with wrong cells. Each cell says its own reason, so the table shows no message. */
const cellsIssue = '표시한 칸을 확인해 주세요.'
/** An amount cell holding something other than whole won of 0 or more. Empty cells are fine. */
function badAmount(value: unknown) {
  if (typeof value !== 'string' && typeof value !== 'number') return false
  const n = parse('amount', value)
  return n !== '' && (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0)
}
/** Why a table cell would be refused. Empty cells are fine. */
function cellIssue(kind: string, value: unknown) {
  if (kind === 'amount') return badAmount(value) ? '0 이상의 원 단위 숫자로 입력해 주세요.' : undefined
  if (typeof value !== 'string' || !value.trim()) return undefined
  if (kind === 'text') return exceeds(value, textLimit) ? tooLong(textLimit) : undefined
  return kind === 'number' && typeof parse('number', value) !== 'number' ? '숫자로 입력해 주세요.' : undefined
}
/** What a cell says while it is being typed: a number may still be on its way, such as "-" or "3.". */
const typingIssue = (kind: string, value: unknown) =>
  kind === 'number' && typeof value === 'string' && !numberRule.now?.(value)
    ? undefined
    : cellIssue(kind, value)
/** Longest single line the server accepts. */
const textLimit = 500
const inputRules: Record<string, FieldRule<never> | undefined> = {
  text: { limit: textLimit },
  amount: amountRule,
  number: numberRule,
}
/** What the tables of a form add up to, for filling in its amount. */
function tableTotals(fields: FormField[], values: Values) {
  const totals = fields
    .filter((field) => field.kind === 'table' && field.sum)
    .flatMap((field) => {
      const rows = rowsOf(values[field.id])
      return (field.columns ?? [])
        .filter((c) => c.kind === 'amount' && !rows.some((row) => badAmount(row[c.id])))
        .map((c) => columnTotal(rows, c.id))
    })
  return [...new Set(totals)].filter((total) => total > 0 && Number.isSafeInteger(total))
}
const isLate = (field: FormField, start: string, end: string) => (field.time ? start >= end : start > end)
const lateMessage = (field: FormField) =>
  field.time
    ? '종료 시간을 시작 시간보다 늦게 선택해 주세요.'
    : '종료일을 시작일과 같거나 늦게 선택해 주세요.'
/** Values the server would refuse, with the way to fix each. */
export function invalidValues(fields: FormField[], values: Values, directory?: FormDirectory) {
  const bad: Record<string, string> = {}
  for (const field of fields) {
    const value = values[field.id]
    if (field.kind === 'period') {
      const { start, end } = periodOf(value)
      const half = (at: string) => !!field.time && !!at && !wholeWhen(at)
      // Only the day is missing where a value starts with its time.
      if (field.time && start.startsWith('T')) bad[field.id] = '시작 날짜를 선택해 주세요.'
      else if (field.time && end.startsWith('T')) bad[field.id] = '종료 날짜를 선택해 주세요.'
      else if (!start !== !end || half(start) || half(end))
        bad[field.id] = field.time
          ? '시작 시간과 종료 시간을 모두 선택해 주세요.'
          : '시작일과 종료일을 모두 선택해 주세요.'
      else if (start && isLate(field, start, end)) bad[field.id] = lateMessage(field)
    }
    if (directory && (field.kind === 'member' || field.kind === 'department')) {
      const known = new Set((field.kind === 'member' ? directory.people : directory.teams).map((x) => x.id))
      if (listOf(value).some((id) => !known.has(id)))
        bad[field.id] =
          field.kind === 'member'
            ? '회사를 떠난 구성원이 있어요. 제거하거나 다시 골라 주세요.'
            : '없어진 부서가 있어요. 제거하거나 다시 골라 주세요.'
    }
    if (
      field.kind === 'table' &&
      rowsOf(value).some((row) => field.columns?.some((c) => cellIssue(c.kind, row[c.id])))
    )
      bad[field.id] = cellsIssue
    if (numeric(field.kind) && typeof value === 'string' && value.trim()) {
      const n = parse(field.kind, value)
      if (typeof n !== 'number' || (field.kind === 'amount' && (!Number.isSafeInteger(n) || n < 0)))
        bad[field.id] = field.kind === 'amount' ? amountIssue : numberIssue
    }
  }
  return bad
}

/** 을 after a final consonant, 를 otherwise. Words that do not end in Hangul read as if they had none. */
export function withObject(word: string) {
  const code = word.charCodeAt(word.length - 1) - 0xac00
  return word + (code >= 0 && code < 11172 && code % 28 ? '을' : '를')
}
/** 이 after a final consonant, 가 otherwise. */
function withSubject(word: string) {
  const code = word.charCodeAt(word.length - 1) - 0xac00
  return word + (code >= 0 && code < 11172 && code % 28 ? '이' : '가')
}

/** 으로 after a final consonant other than ㄹ, 로 otherwise. */
function withDirection(word: string) {
  const code = word.charCodeAt(word.length - 1) - 0xac00
  const last = code >= 0 && code < 11172 ? code % 28 : 0
  return word + (last && last !== 8 ? '으로' : '로')
}

/**
 * Why a saved draft is refused when filed, keyed by item like the save checks. Errors are to fix:
 * someone chosen has left or been suspended, or the person now has several departments to choose
 * from. Notes say what the editor already set right: their only department, or none.
 */
export function staleValues(fields: FormField[], values: Values, directory: FormDirectory) {
  const errors = invalidValues(fields, values, directory)
  const notes: Record<string, string> = {}
  const leader = leaderOf(fields)
  const person = leader && listOf(values[leader.id])[0]
  if (!leader || !person || errors[leader.id]) return { errors, notes }
  const own = departmentsOf(person, directory) ?? []
  const name = directory.people.find((p) => p.id === person)?.displayName ?? ''
  for (const field of fields) {
    const team = listOf(values[field.id])[0]
    if (!follows(field, fields) || !team || own.includes(team) || errors[field.id]) continue
    const why = `${name}님은 이제 ${withSubject(referenceName('department', team, directory))} 아니에요.`
    if (own.length > 1) errors[field.id] = `${why} 부서를 다시 골라 주세요.`
    else if (own.length)
      notes[field.id] =
        `${why} 부서를 ${withDirection(referenceName('department', own[0], directory))} 바꿨어요.`
    else notes[field.id] = `${why} 부서를 비웠어요.`
  }
  return { errors, notes }
}
/** Everything to fix or already set right in a saved draft that was refused, required gaps included. */
export function refusedValues(fields: FormField[], values: Values, files: number, directory?: FormDirectory) {
  const { errors, notes } = directory ? staleValues(fields, values, directory) : { errors: {}, notes: {} }
  const gaps = missing(fields, values, files, directory)
  const leader = leaderOf(fields)
  const person = leader && listOf(values[leader.id])[0]
  const own = departmentsOf(person, directory) ?? []
  for (const field of fields)
    if (gaps[field.id] && follows(field, fields) && own.length === 1) {
      delete gaps[field.id]
      const name = directory?.people.find((p) => p.id === person)?.displayName ?? ''
      notes[field.id] =
        `${name}님의 부서를 ${withDirection(referenceName('department', own[0], directory))} 채웠어요.`
    }
  return { errors: { ...gaps, ...errors } as Record<string, string>, notes: notes as Record<string, string> }
}
const chosenKinds = ['choice', 'date', 'period', ...listKinds]
/** The reason for each required item left empty, keyed by item. */
export function missing(fields: FormField[], values: Values, files: number, directory?: FormDirectory) {
  const sent = payload(fields, values)
  const gaps: Record<string, string> = {}
  // A department that is still loading fills itself in, so it is named only when nothing else is missing.
  const loading: Record<string, string> = {}
  for (const f of fields) {
    if (!f.required || (f.kind === 'file' ? files > 0 : sent[f.id] !== undefined)) continue
    if (departmentless(f, fields, values, directory)) continue
    const verb = f.kind === 'file' ? '첨부해' : chosenKinds.includes(f.kind) ? '선택해' : '입력해'
    const into = !directory && follows(f, fields) ? loading : gaps
    into[f.id] = `${withObject(f.label)} ${verb} 주세요.`
  }
  return Object.keys(gaps).length ? gaps : loading
}

// The default forms come first, the most used ones on top. A company's own forms follow by name.
const firstForms = [
  '품의서',
  '지출결의서',
  '구매 요청서',
  '출장 신청서',
  '부재 일정 신청서',
  '사유서',
  '사직서',
  '서약서',
]
const place = ({ name }: ApprovalForm) => firstForms.indexOf(name) + 1 || firstForms.length + 1

export function FormPicker({
  forms,
  chosen,
  choose,
}: {
  forms: ApprovalForm[]
  chosen: string
  choose: (id: string) => void
}) {
  const [query, setQuery] = useState('')
  const term = query.trim().toLowerCase()
  const visible = forms
    .filter((f) => !term || f.name.toLowerCase().includes(term))
    .sort((a, b) => place(a) - place(b))
  const general = !term || '일반 기안'.includes(term)
  return (
    <>
      {forms.length > 0 && (
        <SearchField
          label="양식 이름 검색"
          placeholder="양식 이름 검색"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      <fieldset className="biz-pick">
        <legend className="msw-sr">양식</legend>
        {general && (
          <label>
            <IconTile icon={FileText} />
            <span className="biz-grow">
              <strong>일반 기안</strong>
              <small>제목과 내용을 자유롭게 작성해요.</small>
            </span>
            <input type="radio" name="biz-form" checked={chosen === ''} onChange={() => choose('')} />
          </label>
        )}
        {visible.map((form, index) => (
          <label key={form.id}>
            <IconTile icon={formIcon(form)} tone={formTone(index)} />
            <span className="biz-grow">
              <strong>{form.name}</strong>
              {form.description && <small>{form.description}</small>}
            </span>
            <input
              type="radio"
              name="biz-form"
              checked={chosen === form.id}
              onChange={() => choose(form.id)}
            />
          </label>
        ))}
      </fieldset>
      {!general && !visible.length && <p className="biz-muted">검색 결과가 없어요.</p>}
    </>
  )
}

function Label({ field }: { field: FormField }) {
  return (
    <>
      {field.label}
      {field.required ? (
        <span className="biz-required" aria-hidden>
          *
        </span>
      ) : (
        ' (선택)'
      )}
    </>
  )
}

export function FormInputs({
  form,
  values,
  set,
  fields,
  files,
  existingFiles,
  disabled,
  directory,
  refusedFiles = [],
  dismissRefused,
  addFiles,
  removeFile,
  follow,
  notes,
}: {
  form: FormDef
  /** What was set right on the user's behalf, shown under the item as plain help, not an error. */
  notes?: Record<string, string>
  values: Values
  set: (id: string, value: Values[string]) => void
  /** Fills the departments that follow the chosen person. Defaults to set. */
  follow?: (changes: Values) => void
  fields: FieldErrors
  files: File[]
  existingFiles: ReactNode
  disabled: boolean
  directory: DirectoryState
  /** Picked files that cannot be attached. They stay in the list with the reason until taken out. */
  refusedFiles?: RefusedFile[]
  dismissRefused?: (key: string) => void
  addFiles: (files: File[]) => void
  removeFile: (index: number) => void
}) {
  const columns = useFormColumns()
  // A typed item settles its own error. Choices and tables have none, so a new value takes theirs away.
  const put = (id: string, value: Values[string]) => {
    set(id, value)
    fields.clear(id)
  }
  // Cells marked when saving was refused stay marked until each one is fixed, even after editing
  // another cell clears the item's error. A fixed cell is forgotten, so typing in it again stays quiet.
  const cellKey = (field: string, r: number, c: string) => JSON.stringify([field, r, c])
  const [flagged, setFlagged] = useState<Record<string, true>>({})
  const refused = form.fields.filter((f) => f.kind === 'table' && fields.errors[f.id] === cellsIssue)
  useEffect(() => {
    if (!refused.length) return
    const next: Record<string, true> = {}
    for (const field of refused)
      rowsOf(values[field.id]).forEach((row, r) => {
        for (const c of field.columns ?? [])
          if (cellIssue(c.kind, row[c.id])) next[cellKey(field.id, r, c.id)] = true
      })
    setFlagged((current) => ({ ...current, ...next }))
    // biome-ignore lint/correctness/useExhaustiveDependencies: recorded when saving is refused
  }, [refused.length])
  useEffect(() => {
    setFlagged((current) => {
      const keep = Object.keys(current).filter((key) => {
        const [field, r, c] = JSON.parse(key) as [string, number, string]
        const kind = form.fields.find((f) => f.id === field)?.columns?.find((x) => x.id === c)?.kind
        return !!kind && !!cellIssue(kind, rowsOf(values[field])[r]?.[c])
      })
      return keep.length === Object.keys(current).length
        ? current
        : Object.fromEntries(keep.map((key) => [key, true as const]))
    })
  }, [values])
  const followed = JSON.stringify(followedValues(form.fields, values, directory.data))
  useEffect(() => {
    const changes = JSON.parse(followed) as Values
    if (!Object.keys(changes).length) return
    if (follow) follow(changes)
    else for (const [id, value] of Object.entries(changes)) put(id, value)
    // Only a different result needs filling in again.
    // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the result
  }, [followed])
  function draw(field: FormField) {
    const id = 'biz-value-' + field.id
    const ordered: FieldRule<never> = {
      parts: field.kind === 'period' && field.time,
      late: () => {
        const { start, end } = periodOf(values[field.id])
        if (field.time && !(wholeWhen(start) && wholeWhen(end))) return
        return !!end && isLate(field, start, end) && lateMessage(field)
      },
    }
    const mark = fields.field(field.id, field.kind === 'period' ? ordered : inputRules[field.kind])
    // A wrong cell also points at the item's error, so a refused save moves the focus to it.
    const cellMark = (wrong: boolean, cell: string) =>
      wrong
        ? {
            'aria-invalid': true,
            'aria-describedby': [`${cell}-error`, mark['aria-describedby']].filter(Boolean).join(' '),
          }
        : {}
    const value = values[field.id]
    const text = typeof value === 'string' || typeof value === 'number' ? String(value) : ''
    // Required items are checked on save, which marks every gap at once.
    const common = { id, 'aria-required': field.required, ...mark }
    const note = fields.message(field.id)
    if (field.kind === 'notice')
      return (
        <div key={field.id} className="biz-form-note">
          <Info size={17} aria-hidden />
          <p>{field.text}</p>
        </div>
      )
    if (field.kind === 'divider')
      return (
        <h3 key={field.id} className="biz-form-divider">
          {field.label}
        </h3>
      )
    if (field.kind === 'multiChoice') {
      const chosen = listOf(value)
      return (
        <fieldset key={field.id} className="biz-form-checks" data-invalid={mark['aria-invalid']}>
          <legend className="biz-form-label">
            <Label field={field} />
          </legend>
          {field.options?.map((option) => (
            <Checkbox
              key={option}
              label={option}
              checked={chosen.includes(option)}
              {...mark}
              onChange={() => put(field.id, toggle(chosen, option))}
            />
          ))}
          {note}
        </fieldset>
      )
    }
    if (follows(field, form.fields)) {
      const leader = leaderOf(form.fields) as FormField
      const person = listOf(values[leader.id])[0]
      const own = departmentsOf(person, directory.data)
      const nameOf = (team: string) => referenceName('department', team, directory.data)
      return (
        <div key={field.id} className="biz-form-cell">
          <span className="biz-form-label" aria-hidden>
            <Label field={field} />
          </span>
          <div className="biz-reference">
            {directory.error ? (
              <Loading error={directory.error} reload={directory.reload} />
            ) : own && own.length > 1 ? (
              <Select
                {...common}
                aria-label={field.label}
                value={listOf(value)[0] ?? ''}
                onChange={(e) => put(field.id, e.target.value ? [e.target.value] : [])}
              >
                <option value="">부서를 골라 주세요</option>
                {own.map((team) => (
                  <option key={team} value={team}>
                    {nameOf(team)}
                  </option>
                ))}
              </Select>
            ) : (
              <Input
                {...common}
                readOnly
                aria-label={field.label}
                value={
                  !own
                    ? '불러오는 중…'
                    : !person
                      ? `${withObject(leader.label)} 고르면 채워져요`
                      : own.length
                        ? nameOf(own[0])
                        : '소속 부서 없음'
                }
                aria-describedby={
                  [common['aria-describedby'], notes?.[field.id] && `${id}-note`].filter(Boolean).join(' ') ||
                  undefined
                }
              />
            )}
          </div>
          {note}
          {notes?.[field.id] && (
            <small id={`${id}-note`} className="biz-field-note">
              {notes[field.id]}
            </small>
          )}
        </div>
      )
    }
    if (field.kind === 'member')
      return (
        <div key={field.id} className="biz-form-cell">
          <PeopleField
            label={<Label field={field} />}
            name={field.label}
            multiple={field.multiple}
            none={field.required || field.multiple ? undefined : '선택 안 함'}
            directory={directory.data}
            value={listOf(value)}
            placeholder={field.required ? '구성원을 선택해 주세요' : undefined}
            onChange={(ids) => {
              put(field.id, ids)
              // Another person starts their departments over.
              if (field === leaderOf(form.fields) && ids[0] !== listOf(value)[0])
                for (const other of form.fields) if (follows(other, form.fields)) put(other.id, [])
            }}
            mark={mark}
          />
          {directory.error && <Loading error={directory.error} reload={directory.reload} />}
          {note}
        </div>
      )
    if (field.kind === 'department')
      return (
        <div key={field.id} className="biz-form-cell">
          <span className="biz-form-label" aria-hidden>
            <Label field={field} />
          </span>
          <DepartmentPicker
            id={id}
            field={field}
            value={listOf(value)}
            change={(ids) => put(field.id, ids)}
            directory={directory}
            mark={mark}
          />
          {note}
        </div>
      )
    if (field.kind === 'period') {
      const { start, end } = periodOf(value)
      if (field.time) {
        const side = (title: string) => ({
          label: <Label field={{ ...field, label: title }} />,
          title,
          mark,
          misread: fields.misread(field.id),
        })
        return (
          <div key={field.id} className="biz-form-cell" {...cellShape(field)}>
            <WhenPair
              from={{ ...side(`${field.label} 시작`), value: start }}
              to={{ ...side(`${field.label} 종료`), value: end }}
              ordered
              required={field.required}
              onChange={(from, until) => put(field.id, joinPeriod(from, until))}
            />
            {note}
          </div>
        )
      }
      return (
        <div key={field.id} className="biz-form-cell" {...cellShape(field)}>
          <span className="biz-form-label" aria-hidden>
            <Label field={field} />
          </span>
          <div className="biz-period">
            <Input
              {...common}
              type="date"
              aria-label={`${field.label} 시작일`}
              value={start}
              onChange={(e) => put(field.id, joinPeriod(e.target.value, end))}
            />
            <span aria-hidden>~</span>
            <Input
              {...common}
              id={id + '-end'}
              type="date"
              min={start || undefined}
              aria-label={`${field.label} 종료일`}
              value={end}
              onChange={(e) => put(field.id, joinPeriod(start, e.target.value))}
            />
          </div>
          {note}
        </div>
      )
    }
    if (field.kind === 'table') {
      const rows = rowsOf(value)
      const columns = field.columns ?? []
      const update = (next: Row[]) => put(field.id, next)
      // Once saving is refused, wrong amounts are marked in their own cells and the first takes the focus.
      // Editing the table clears them, like any other item; the total says at once that it cannot add up.
      const cells = fields.errors[field.id] === cellsIssue
      const table: Partial<typeof mark> = cells ? {} : mark
      const wrong = (r: number, c: { id: string; kind: string }) =>
        (cells || flagged[cellKey(field.id, r, c.id)] ? cellIssue : typingIssue)(c.kind, rows[r]?.[c.id])
      const removeRow = (gone: number) => {
        // Marks belong to their rows, so the rows below take theirs along.
        setFlagged((current) =>
          Object.fromEntries(
            Object.keys(current).flatMap((key) => {
              const [id, r, c] = JSON.parse(key) as [string, number, string]
              if (id !== field.id || r < gone) return [[key, true as const]]
              return r === gone ? [] : [[cellKey(id, r - 1, c), true as const]]
            }),
          ),
        )
        update(rows.filter((_, i) => i !== gone))
      }
      return (
        <div key={field.id} className="biz-stack" data-invalid={table['aria-invalid']}>
          <div className="biz-between">
            <strong id={id}>
              <Label field={field} />
            </strong>
            <Button
              {...table}
              size="sm"
              variant="ghost"
              disabled={rows.length >= 50}
              onClick={() => update([...rows, {}])}
            >
              <Plus size={15} />행 추가
            </Button>
          </div>
          <div className="biz-table">
            <table aria-labelledby={id}>
              <thead>
                <tr>
                  {columns.map((c) => (
                    <th key={c.id} className={numeric(c.kind) ? 'biz-number' : undefined}>
                      {c.label}
                    </th>
                  ))}
                  <th>
                    <span className="msw-sr">삭제</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, r) => (
                  // Rows have no identity beyond their position while editing.
                  // biome-ignore lint/suspicious/noArrayIndexKey: positional rows
                  <tr key={r}>
                    {columns.map((c) => {
                      const write = (next: string) =>
                        update(rows.map((x, i) => (i === r ? { ...x, [c.id]: next } : x)))
                      const cell = {
                        'aria-label': `${r + 1}행 ${c.label}`,
                        value: row[c.id] === undefined ? '' : String(row[c.id]),
                        ...cellMark(!!wrong(r, c), `${id}-${r}-${c.id}`),
                      }
                      return (
                        <td key={c.id}>
                          {c.kind === 'choice' ? (
                            <Select {...cell} onChange={(e) => write(e.target.value)}>
                              <option value="">선택</option>
                              {c.options?.map((o) => (
                                <option key={o} value={o}>
                                  {o}
                                </option>
                              ))}
                            </Select>
                          ) : (
                            <>
                              {c.kind === 'amount' || c.kind === 'number' ? (
                                <NumberInput {...cell} kind={c.kind} className="biz-number" change={write} />
                              ) : (
                                <Input {...cell} onChange={(e) => write(e.target.value)} />
                              )}
                              {wrong(r, c) && (
                                <FieldError id={`${id}-${r}-${c.id}-error`}>{wrong(r, c)}</FieldError>
                              )}
                            </>
                          )}
                        </td>
                      )
                    })}
                    <td>
                      <IconButton label={`${r + 1}행 삭제`} onClick={() => removeRow(r)}>
                        <X size={15} />
                      </IconButton>
                    </td>
                  </tr>
                ))}
                {!rows.length && (
                  <tr>
                    <td colSpan={columns.length + 1}>
                      <small className="biz-muted">행 추가를 눌러 내용을 입력해 주세요.</small>
                    </td>
                  </tr>
                )}
              </tbody>
              <TableSum field={field} rows={rows} trailing />
            </table>
          </div>
          {!cells && note}
        </div>
      )
    }
    if (field.kind === 'file') {
      return (
        <div key={field.id} className="biz-stack">
          <strong>
            <Label field={field} />
          </strong>
          <FilePicker
            hint={attachmentHint}
            multiple
            disabled={disabled}
            invalid={mark['aria-invalid']}
            describedBy={mark['aria-describedby']}
            onFiles={addFiles}
          />
          {existingFiles}
          {files.length + refusedFiles.length > 0 && (
            <div className="mg-attachment-list">
              {files.map((file, index) => (
                <AttachmentRow
                  key={file.name + index}
                  name={file.name}
                  sizeBytes={file.size}
                  onRemove={() => removeFile(index)}
                />
              ))}
              <RefusedFiles files={refusedFiles} onRemove={(key) => dismissRefused?.(key)} />
            </div>
          )}
          {note}
        </div>
      )
    }
    const current = parse('amount', text)
    const totals =
      field.kind === 'amount' ? tableTotals(form.fields, values).filter((total) => total !== current) : []
    const input = (
      <label key={field.id} htmlFor={id}>
        <span>
          <Label field={field} />
        </span>
        {field.kind === 'longText' ? (
          <Textarea {...common} rows={4} value={text} onChange={(e) => set(field.id, e.target.value)} />
        ) : field.kind === 'choice' ? (
          <Select {...common} value={text} onChange={(e) => set(field.id, e.target.value)}>
            <option value="">선택해 주세요</option>
            {field.options?.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </Select>
        ) : field.kind === 'amount' ? (
          <span className="biz-suffix">
            <NumberInput {...common} kind="amount" value={text} change={(next) => set(field.id, next)} />
            <small className="biz-unit">원</small>
          </span>
        ) : field.kind === 'number' ? (
          <NumberInput {...common} kind="number" value={text} change={(next) => set(field.id, next)} />
        ) : (
          <Input
            {...common}
            type={field.kind === 'date' ? 'date' : 'text'}
            value={text}
            onChange={(e) => set(field.id, e.target.value)}
          />
        )}
        {note}
      </label>
    )
    // Wrapped even while there is nothing to fill in, so the input keeps the focus when the button comes.
    if (field.kind !== 'amount') return input
    return (
      <div key={field.id} className="biz-form-cell">
        {input}
        {totals.length > 0 && (
          <div className="biz-total-fill">
            {totals.map((total) => (
              <Button
                key={total}
                size="sm"
                variant="secondary"
                disabled={disabled}
                onClick={() => put(field.id, written('amount', total))}
              >
                표 합계 {won(total)} 넣기
              </Button>
            ))}
          </div>
        )}
      </div>
    )
  }
  return formRows(form.fields, columns).map((row) => (
    <div key={row[0].id} className="biz-form-row" {...rowShape(row)}>
      {row.map(draw)}
    </div>
  ))
}

const columnTotal = (rows: Row[], id: string) =>
  rows.reduce((sum, row) => {
    const n = parse('amount', row[id] ?? '')
    return typeof n === 'number' ? sum + n : sum
  }, 0)
const won = (value: number) => value.toLocaleString('ko-KR') + '원'
/** Totals of every amount column, when the form asks for them. */
export function TableSum({ field, rows, trailing }: { field: FormField; rows: Row[]; trailing?: boolean }) {
  const columns = field.columns ?? []
  if (!field.sum || !columns.some((c) => c.kind === 'amount')) return null
  const title = columns.findIndex((c) => c.kind !== 'amount')
  return (
    <tfoot>
      <tr>
        {columns.map((c, i) => (
          <td key={c.id} className={numeric(c.kind) ? 'biz-number' : undefined}>
            {c.kind === 'amount'
              ? (title < 0 && !i ? '합계 ' : '') +
                (rows.some((row) => badAmount(row[c.id]))
                  ? '금액을 확인해 주세요'
                  : won(columnTotal(rows, c.id)))
              : i === title && '합계'}
          </td>
        ))}
        {trailing && <td />}
      </tr>
    </tfoot>
  )
}

function show(field: FormField, value: unknown, directory?: FormDirectory, empty = '') {
  if (field.kind === 'department' && !listOf(value).length) return <span className="mx-muted">{empty}</span>
  if (field.kind === 'member' || field.kind === 'department')
    return listOf(value)
      .map((id) => referenceName(field.kind, id, directory))
      .join(', ')
  if (field.kind === 'multiChoice') return listOf(value).join(', ')
  if (field.kind === 'date' && typeof value === 'string') return dayLabel(value)
  if (field.kind === 'period') {
    // A draft may hold only one of the two days.
    const { start, end } = periodOf(value)
    if (field.time) {
      if (!start || !end) return `${start.replace('T', ' ')} ~ ${end.replace('T', ' ')}`.trim()
      return (start.slice(0, 10) === end.slice(0, 10) ? `${dayLabel(start)} ` : '') + periodLabel(start, end)
    }
    const full = !!start && !!end && start.slice(0, 4) !== end.slice(0, 4)
    return `${start && dayLabel(start, full)} ~ ${end && dayLabel(end, full)}`.trim()
  }
  if (field.kind === 'amount' && typeof value === 'number') return won(value)
  if (typeof value === 'number') return value.toLocaleString('ko-KR')
  return String(value)
}

/** Read-only view of a filed or saved form document. */
export function FormValuesView({
  form,
  values,
  directory,
  draft = false,
}: {
  form: FormDef
  values?: Values
  directory?: FormDirectory
  draft?: boolean
}) {
  const leader = leaderOf(form.fields)
  const chosen = !!leader && listOf(values?.[leader.id]).length > 0
  // A filed document has an empty department only when the person had none, whatever teams they join
  // later. In a draft it may also be not chosen yet; someone no longer listed cannot be looked up, so
  // their empty department reads as not chosen.
  const person = leader && listOf(values?.[leader.id])[0]
  const own = departmentsOf(person, directory)
  const listed = !!directory?.people.some((p) => p.id === person)
  const none = !draft || (listed && own?.length === 0)
  const empty = none ? '소속 부서 없음' : own ? '선택하지 않음' : ''
  // A department that follows someone without one still says so.
  const rows = form.fields.filter(
    (f) => f.kind !== 'file' && (values?.[f.id] !== undefined || (chosen && follows(f, form.fields))),
  )
  if (!rows.length) return null
  return (
    <dl className="biz-values">
      {rows.map((field) => {
        const value = values?.[field.id]
        return (
          <div key={field.id}>
            <dt>{field.label}</dt>
            <dd>
              {field.kind === 'table' && Array.isArray(value) ? (
                <div className="biz-table">
                  <table>
                    <thead>
                      <tr>
                        {field.columns?.map((c) => (
                          <th key={c.id} className={numeric(c.kind) ? 'biz-number' : undefined}>
                            {c.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rowsOf(value).map((row, r) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: filed rows never reorder
                        <tr key={r}>
                          {field.columns?.map((c) => (
                            <td key={c.id} className={numeric(c.kind) ? 'biz-number' : undefined}>
                              {row[c.id] === undefined
                                ? ''
                                : c.kind === 'amount' && typeof row[c.id] === 'number'
                                  ? won(row[c.id] as number)
                                  : String(row[c.id])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                    <TableSum field={field} rows={rowsOf(value)} />
                  </table>
                </div>
              ) : (
                show(field, value, directory, empty)
              )}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}
