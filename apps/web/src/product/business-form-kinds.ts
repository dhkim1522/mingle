import type { Schema } from '@mingle/contracts'
import {
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  CalendarOff,
  CalendarRange,
  CreditCard,
  FileCheck2,
  Files,
  FileText,
  Hash,
  Heading,
  Info,
  List,
  ListChecks,
  type LucideIcon,
  MessageSquareText,
  Minus,
  Paperclip,
  Sheet,
  TextQuote,
  UserRound,
  UserRoundMinus,
} from 'lucide-react'
import { useSyncExternalStore } from 'react'

export type ApprovalForm = Schema['ApprovalForm']
export type FormField = Schema['FormField']
export type FormKind = Schema['FormFieldKind']
export type FormColumn = Schema['FormColumn']

export const formKinds: Record<FormKind, { label: string; icon: LucideIcon }> = {
  text: { label: '짧은 글', icon: Heading },
  number: { label: '숫자', icon: Hash },
  amount: { label: '금액', icon: Hash },
  date: { label: '날짜', icon: CalendarDays },
  period: { label: '기간', icon: CalendarRange },
  choice: { label: '선택 목록', icon: List },
  member: { label: '구성원', icon: UserRound },
  department: { label: '부서', icon: Building2 },
  longText: { label: '긴 글', icon: TextQuote },
  multiChoice: { label: '여러 개 선택', icon: ListChecks },
  table: { label: '표', icon: Sheet },
  file: { label: '첨부 파일', icon: Paperclip },
  notice: { label: '안내 문구', icon: Info },
  divider: { label: '구분선', icon: Minus },
}
export const shortKinds: FormKind[] = [
  'text',
  'number',
  'amount',
  'date',
  'period',
  'choice',
  'member',
  'department',
]
export const longKinds: FormKind[] = ['longText', 'multiChoice', 'table', 'file', 'notice', 'divider']
export const columnLabels: Record<FormColumn['kind'], string> = {
  text: '글',
  number: '숫자',
  amount: '금액',
  choice: '선택 목록',
}
export const isShort = (kind: FormKind) => shortKinds.includes(kind)
/** Shown while writing only. They hold no value and cannot be required. */
export const isDecoration = (kind: FormKind) => kind === 'notice' || kind === 'divider'
export const isNumeric = (kind: string) => kind === 'number' || kind === 'amount'
const weight = (field: FormField) => (field.kind !== 'period' ? 1 : field.time ? 3 : 2)

const tones = ['lilac', 'mint', 'blue', 'peach', 'rose'] as const
export function formIcon(form: { name: string; fields: FormField[] }): LucideIcon {
  if (/(^|\s)이체/.test(form.name)) return CreditCard
  if (/^부재/.test(form.name)) return CalendarOff
  if (/^사유/.test(form.name)) return MessageSquareText
  if (/^사직/.test(form.name)) return UserRoundMinus
  if (/^서약/.test(form.name)) return FileCheck2
  if (form.fields.some((f) => f.kind === 'table')) return Sheet
  if (/출장/.test(form.name)) return BriefcaseBusiness
  if (form.fields.some((f) => f.kind === 'file')) return Files
  return FileText
}
export function formTone(index: number) {
  return tones[index % tones.length]
}

/**
 * Lines up consecutive short items, up to three units in a row where a period takes two, or all three
 * with times. A lone last item borrows one from a full row, so four become 2+2. Long items take a row
 * of their own. The editor, the preview and the compose dialog all use this, and phones stack every
 * row with CSS.
 */
export function formRows(fields: FormField[], columns: number): FormField[][] {
  const rows: FormField[][] = []
  let run: FormField[] = []
  function flush() {
    const lines: FormField[][] = []
    let used = columns
    for (const field of run) {
      if (used + weight(field) > columns) {
        lines.push([])
        used = 0
      }
      lines[lines.length - 1].push(field)
      used += weight(field)
    }
    const last = lines.at(-1)
    const before = lines.at(-2)
    if (last?.length === 1 && weight(last[0]) === 1 && before?.length === 3)
      last.unshift(...before.splice(2, 1))
    rows.push(...lines)
    run = []
  }
  // A form that opens with a person and their department keeps the two in a row of their own.
  const [first, second] = fields
  const opening =
    first?.kind === 'member' && !first.multiple && second?.kind === 'department' && !second.multiple
  if (opening) rows.push([first, second])
  for (const field of opening ? fields.slice(2) : fields) {
    if (field.id === 'method' && fields.some((f) => f.documentAmount)) flush()
    if (isShort(field.kind)) run.push(field)
    else {
      flush()
      rows.push([field])
    }
  }
  flush()
  return rows
}
/** Attributes for one row and its cells, read by the shared .biz-form-row styles. */
export const rowShape = (row: FormField[]) => ({
  'data-lone': (row.length === 1 && isShort(row[0].kind) && weight(row[0]) === 1) || undefined,
})
export const cellShape = (field: FormField) => ({ 'data-wide': weight(field) === 2 || undefined })

function watchTextSize(notify: () => void) {
  const observer = new MutationObserver(notify)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-text-size'] })
  return () => observer.disconnect()
}
/** Large text leaves room for two short items in a row instead of three. */
export function useFormColumns() {
  return useSyncExternalStore(watchTextSize, () =>
    document.documentElement.dataset.textSize === 'large' ? 2 : 3,
  )
}

/** The reviewed templates already contain their own details. Never hide text from an older draft. */
export function hasOwnDetails(fields: FormField[]) {
  return (
    fields.some((f) => f.documentAmount) ||
    (fields.some((f) => f.id === 'action') && fields.some((f) => f.id === 'plan')) ||
    (fields.some((f) => f.id === 'lastDay' && f.label === '퇴사 희망일') &&
      fields.some((f) => f.id === 'reason'))
  )
}
