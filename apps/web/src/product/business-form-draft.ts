import type { Schema } from '@mingle/contracts'
import { useEffect, useState } from 'react'
import { columnLabels, type FormField, type FormKind, formKinds, isDecoration } from './business-form-kinds'
import { exceeds, tooLong } from './field-rules'

export type FormDraft = Schema['ApprovalFormInput']
type Column = Schema['FormColumn']

export const newKey = () => crypto.randomUUID().replaceAll('-', '').slice(0, 12)
export const emptyDraft: FormDraft = {
  name: '',
  description: '',
  fields: [],
  approverIds: [],
  referenceIds: [],
  active: true,
}
export function draftOf(form: Schema['ApprovalForm']): FormDraft {
  const { name, description = '', fields, approverIds, referenceIds, active } = form
  return { name, description, fields, approverIds, referenceIds, active, routing: form.routing }
}
export const newOptions = () => ['선택지 1', '선택지 2']
export function newField(kind: FormKind): FormField {
  const field: FormField = {
    id: newKey(),
    label: formKinds[kind].label,
    kind,
    required: kind === 'department',
  }
  if (kind === 'choice' || kind === 'multiChoice') field.options = newOptions()
  if (kind === 'notice') field.text = '작성 전에 확인해 주세요.'
  if (kind === 'table') {
    field.sum = true
    field.columns = [
      { id: newKey(), label: '항목', kind: 'text' },
      { id: newKey(), label: '금액', kind: 'amount' },
    ]
  }
  return field
}
export function copyField(field: FormField): FormField {
  const suffix = ' 복사본'
  const label = field.label && field.label.slice(0, 40 - suffix.length) + suffix
  const columns = field.columns?.map((c) => ({ ...c, id: newKey() }))
  return { ...field, id: newKey(), label, ...(columns ? { columns } : {}) }
}

/** Where the problem of an item sits in its settings, and how to fix it. */
export type ItemIssue = { part: 'label' | 'options' | 'columns' | 'text'; message: string }
/** Longest texts the server accepts in a form. */
export const formLimits = { name: 60, description: 200, text: 500, label: 40 }
const long = (value: string) => exceeds(value, formLimits.label)
/** The problems shown while typing: a text longer than the server accepts. */
export function lengthIssue({ kind, label, text = '', options, columns }: FormField): ItemIssue | undefined {
  const message = tooLong(formLimits.label)
  if (kind === 'notice')
    return exceeds(text, formLimits.text) ? { part: 'text', message: tooLong(formLimits.text) } : undefined
  if (long(label)) return { part: 'label', message }
  if (options?.some(long)) return { part: 'options', message }
  if (columns?.some((c) => long(c.label) || c.options?.some(long))) return { part: 'columns', message }
}
/** Whether this option is the one to fix: empty, too long or a repeat of an earlier one. */
export const optionInvalid = (options: string[], i: number) =>
  !options[i].trim() || long(options[i]) || options.findIndex((o) => o.trim() === options[i].trim()) < i
export const columnInvalid = (label: string) => !label.trim() || long(label)
function optionIssue(options: string[] = []) {
  const names = options.map((o) => o.trim())
  if (!names.length) return '선택지를 하나 이상 입력해 주세요.'
  if (names.some((o) => !o)) return '비어 있는 선택지를 채우거나 지워 주세요.'
  if (new Set(names).size !== names.length) return '같은 선택지를 하나만 남겨 주세요.'
}
function itemIssue(field: FormField): ItemIssue | undefined {
  const tooLongPart = lengthIssue(field)
  if (tooLongPart) return tooLongPart
  if (field.kind === 'notice')
    return field.text?.trim() ? undefined : { part: 'text', message: '안내 문구를 입력해 주세요.' }
  if (!field.label.trim()) return { part: 'label', message: '항목 이름을 입력해 주세요.' }
  if (field.kind === 'choice' || field.kind === 'multiChoice') {
    const message = optionIssue(field.options)
    return message ? { part: 'options', message } : undefined
  }
  if (field.kind === 'table') {
    if (!field.columns?.length || field.columns.some((c) => !c.label.trim()))
      return { part: 'columns', message: '표의 열 이름을 입력해 주세요.' }
    for (const column of field.columns) {
      const problem = column.kind === 'choice' && optionIssue(column.options)
      if (problem) return { part: 'columns', message: `${column.label.trim()} 열 · ${problem}` }
    }
  }
}
export type DraftIssues = {
  name?: string
  description?: string
  fields?: string
  items: Record<string, ItemIssue>
}
export const nameLength = (name: string) =>
  exceeds(name, formLimits.name) ? tooLong(formLimits.name) : undefined
export const descriptionLength = (description = '') =>
  exceeds(description, formLimits.description) ? tooLong(formLimits.description) : undefined
export function issuesOf(draft: FormDraft): DraftIssues {
  const items: DraftIssues['items'] = {}
  const r = draft.routing
  const issue = r?.rules?.some((rule) => !rule.target.trim() || !rule.ids.length)
    ? '조건별 결재선의 대상과 승인 순서를 선택해 주세요.'
    : r && !r.editable && !r.managers && !draft.approverIds.length
      ? '기본 결재자를 선택하거나 신청자의 결재선 변경을 허용해 주세요.'
      : draft.fields.some((f) => f.documentAmount && f.sum) &&
          (draft.fields.filter((f) => f.kind === 'amount' || (f.documentAmount && f.sum)).length !== 1 ||
            draft.fields.some(
              (f) => f.documentAmount && f.sum && f.columns?.filter((c) => c.kind === 'amount').length !== 1,
            ))
        ? '문서 금액은 금액 열이 하나인 표 한 개에만 지정해 주세요.'
        : undefined
  for (const field of draft.fields) {
    const issue = itemIssue(field)
    if (issue) items[field.id] = issue
  }
  return {
    name: draft.name.trim() ? nameLength(draft.name) : '양식 이름을 입력해 주세요.',
    description: issue ?? descriptionLength(draft.description),
    ...(draft.fields.some((f) => !isDecoration(f.kind))
      ? {}
      : { fields: '입력 항목을 하나 이상 추가해 주세요.' }),
    items,
  }
}
export const countIssues = ({ name, description, fields, items }: DraftIssues) =>
  Number(!!name) + Number(!!description) + Number(!!fields) + Object.keys(items).length

const trimmed = (options?: string[]) => options?.map((o) => o.trim()).filter(Boolean)
function normalizeColumn({ id, label, kind, options }: Column): Column {
  return { id, label: label.trim(), kind, ...(kind === 'choice' ? { options: trimmed(options) } : {}) }
}
/** The request body. Settings that belong to another kind are dropped. */
export function normalize(draft: FormDraft): FormDraft {
  const description = draft.description?.trim()
  return {
    name: draft.name.trim(),
    ...(description ? { description } : {}),
    fields: draft.fields.map((f) => ({
      id: f.id,
      label: f.label.trim(),
      kind: f.kind,
      required: f.kind === 'department' || (f.required && !isDecoration(f.kind)),
      ...(f.kind === 'period' && f.time ? { time: true } : {}),
      ...(f.kind === 'choice' || f.kind === 'multiChoice' ? { options: trimmed(f.options) } : {}),
      ...(f.kind === 'table' ? { columns: f.columns?.map(normalizeColumn) } : {}),
      ...(f.kind === 'table' && f.sum
        ? { sum: true, ...(f.documentAmount ? { documentAmount: true } : {}) }
        : {}),
      ...((f.kind === 'member' || f.kind === 'department') && f.multiple ? { multiple: true } : {}),
      ...(f.kind === 'notice' ? { text: f.text?.trim() } : {}),
    })),
    routing: draft.routing,
    approverIds: draft.approverIds,
    referenceIds: draft.referenceIds,
    active: draft.active,
  }
}
const same = (a: FormDraft, b: FormDraft) => JSON.stringify(normalize(a)) === JSON.stringify(normalize(b))

type Kept = { draft: FormDraft; etag?: string; version?: number; savedAt: string }
const strings = (value: unknown) => Array.isArray(value) && value.every((v) => typeof v === 'string')
// Browser storage can hold anything, so only a complete draft of known kinds is offered back.
function isDraft(value: unknown): value is FormDraft {
  const d = value as FormDraft | undefined
  return (
    !!d &&
    typeof d === 'object' &&
    typeof d.name === 'string' &&
    typeof d.active === 'boolean' &&
    strings(d.approverIds) &&
    strings(d.referenceIds) &&
    Array.isArray(d.fields) &&
    d.fields.every(
      (f) =>
        typeof f?.id === 'string' &&
        typeof f.label === 'string' &&
        typeof f.required === 'boolean' &&
        Object.hasOwn(formKinds, f.kind) &&
        (f.options === undefined || strings(f.options)) &&
        (f.text === undefined || typeof f.text === 'string') &&
        (f.columns === undefined ||
          (Array.isArray(f.columns) &&
            f.columns.every(
              (c) =>
                typeof c?.id === 'string' &&
                typeof c.label === 'string' &&
                Object.hasOwn(columnLabels, c.kind),
            ))),
    )
  )
}
function read(key: string): Kept | undefined {
  try {
    const kept = JSON.parse(localStorage.getItem(key) ?? 'null') as Kept | null
    if (kept && isDraft(kept.draft) && !Number.isNaN(Date.parse(kept.savedAt))) return kept
  } catch {}
}
function remove(key: string) {
  try {
    localStorage.removeItem(key)
  } catch {}
}

/**
 * Keeps the edit in this browser until it is saved or thrown away. The key holds the company, the member and
 * the form, so a shared computer never offers one company's or person's edit to another.
 */
export function useFormDraft(session: Schema['Session'], form?: Schema['ApprovalForm']) {
  const { tenantId, membershipId } = session.membership
  const key = `mingle.approvalForm.${tenantId}.${membershipId}.${form?.id ?? 'new'}`
  const [base] = useState(() => (form ? draftOf(form) : emptyDraft))
  const [draft, setDraft] = useState(base)
  // The version this edit began from. A resumed edit keeps its own, so a newer save is never overwritten.
  const [from, setFrom] = useState({ etag: form?.etag, version: form?.version })
  const [found, setFound] = useState(() => {
    const kept = read(key)
    return kept && !same(kept.draft, base) ? kept : undefined
  })
  const [keptAt, setKeptAt] = useState<string>()
  // Set once a newer save wins. The edit is no longer kept, so reopening starts from the latest form.
  const [dropped, setDropped] = useState(false)
  const changed = !same(draft, base)
  useEffect(() => {
    // Until the user decides about the earlier edit, nothing may overwrite it.
    if (found || dropped) return
    if (!changed) {
      remove(key)
      setKeptAt(undefined)
      return
    }
    const savedAt = new Date().toISOString()
    try {
      localStorage.setItem(key, JSON.stringify({ draft, ...from, savedAt } satisfies Kept))
      setKeptAt(savedAt)
    } catch {
      setKeptAt(undefined)
    }
  }, [draft, from, changed, found, dropped, key])
  return {
    draft,
    setDraft,
    etag: from.etag,
    changed,
    keptAt,
    found,
    /**
     * Someone saved the form after this edit was kept, so resuming could never be saved. An edit newer than
     * the form on screen comes from another tab and can still be saved, so only an older one counts.
     */
    stale: (found?.version ?? Infinity) < (from.version ?? 0),
    resume() {
      if (!found) return
      setDraft(found.draft)
      setFrom({ etag: found.etag, version: found.version })
      setFound(undefined)
    },
    discard() {
      remove(key)
      setFound(undefined)
    },
    /** After a save there is nothing left to bring back. */
    forget: () => remove(key),
    /** Someone saved the form first: this edit can never be saved, so it is not kept either. */
    drop() {
      remove(key)
      setDropped(true)
      setKeptAt(undefined)
    },
  }
}
