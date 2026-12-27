import { Button, IconButton } from '@mingle/ui'
import { ChevronDown, Copy, GripVertical, Info, Paperclip, Search, Trash2 } from 'lucide-react'
import type { PointerEvent, ReactNode } from 'react'
import type { ItemIssue } from './business-form-draft'
import type { DragSource, DropTarget } from './business-form-drag'
import { TableSum } from './business-form-fields'
import {
  cellShape,
  type FormField,
  type FormKind,
  formKinds,
  formRows,
  isNumeric,
  longKinds,
  rowShape,
  shortKinds,
  useFormColumns,
} from './business-form-kinds'

export const itemName = (field: FormField) =>
  field.kind === 'notice' ? formKinds.notice.label : field.label.trim() || '이름 없는 항목'

/** The two groups of item kinds, beside the canvas on wide screens and in a dialog on narrow ones. */
export function KindPalette({
  used,
  full,
  short = '짧은 항목',
  long = '긴 항목',
  add,
  onPointerDown,
}: {
  used: boolean
  full: boolean
  short?: string
  long?: string
  add: (kind: FormKind) => void
  onPointerDown?: (event: PointerEvent<HTMLButtonElement>, kind: FormKind) => void
}) {
  return [
    { title: short, kinds: shortKinds },
    { title: long, kinds: longKinds },
  ].map(({ title, kinds }) => (
    <fieldset key={title} className="bfe-kinds">
      <legend>{title}</legend>
      {kinds.map((kind) => {
        const { label, icon: Icon } = formKinds[kind]
        const spent = kind === 'file' && used
        return (
          <Button
            key={kind}
            variant="secondary"
            disabled={spent || full}
            onPointerDown={(e) => onPointerDown?.(e, kind)}
            onClick={() => add(kind)}
          >
            <Icon size={17} aria-hidden />
            <span>
              {label}
              {spent && <small>1개만</small>}
            </span>
          </Button>
        )
      })}
    </fieldset>
  ))
}

// A picture of the control. The real one is in the preview, so nothing here takes input or focus.
function Sketch({ field }: { field: FormField }) {
  if (field.kind === 'notice')
    return (
      <div className="biz-form-note">
        <Info size={17} aria-hidden />
        <p>{field.text}</p>
      </div>
    )
  if (field.kind === 'divider') return <div className="biz-form-divider">{itemName(field)}</div>
  const box = (text: ReactNode, end?: ReactNode) => (
    <div className="mg-field bfe-sketch">
      <span>{text}</span>
      {end}
    </div>
  )
  const { icon: Icon } = formKinds[field.kind]
  const control = () => {
    switch (field.kind) {
      case 'number':
        return box('0')
      case 'amount':
        return box('0', <small>원</small>)
      case 'date':
        return box('날짜 선택', <Icon size={17} />)
      case 'period':
        return box(field.time ? '시작 시간 ~ 종료 시간' : '시작일 ~ 종료일', <Icon size={17} />)
      case 'choice':
        return box('선택', <ChevronDown size={16} />)
      case 'member':
        return box('이름으로 검색', <Search size={16} />)
      case 'department':
        return box('부서 이름으로 검색', <Icon size={16} />)
      case 'multiChoice':
        return (
          <div className="bfe-checks">
            {field.options?.map((option, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: positional options
              <span key={i}>
                <i />
                {option}
              </span>
            ))}
          </div>
        )
      case 'file':
        return (
          <div className="bfe-file">
            <Paperclip size={17} />
            파일 첨부
          </div>
        )
      case 'table':
        return (
          <div className="biz-table">
            <table>
              <thead>
                <tr>
                  {field.columns?.map((c) => (
                    <th key={c.id} className={isNumeric(c.kind) ? 'biz-number' : undefined}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  {field.columns?.map((c) => (
                    <td key={c.id} className={isNumeric(c.kind) ? 'biz-number' : undefined}>
                      {{ amount: '0원', number: '0', choice: '선택', text: '입력' }[c.kind]}
                    </td>
                  ))}
                </tr>
              </tbody>
              <TableSum field={field} rows={[]} />
            </table>
          </div>
        )
      default:
        return box('입력해 주세요')
    }
  }
  return (
    <>
      <span className="biz-form-label">
        <span>{itemName(field)}</span>
        {field.required && <span className="biz-required">*</span>}
      </span>
      {control()}
    </>
  )
}

/** The form as members will see it. Each item is one button; copy and delete appear on the chosen one. */
export function FormCanvas({
  fields,
  selected,
  issues,
  drag,
  canFit,
  select,
  copy,
  remove,
  grab,
}: {
  fields: FormField[]
  selected?: string
  issues: Record<string, ItemIssue>
  drag?: { source: DragSource; target?: DropTarget }
  canFit: boolean
  select: (id: string) => void
  copy: (field: FormField) => void
  remove: (field: FormField) => void
  grab: (event: PointerEvent<HTMLElement>, field: FormField) => void
}) {
  const columns = useFormColumns()
  return (
    <div className="bfe-rows" data-end={drag?.target?.before === null || undefined}>
      {formRows(fields, columns).map((row) => (
        <div key={row[0].id} className="biz-form-row" {...rowShape(row)}>
          {row.map((field) => {
            const chosen = field.id === selected
            const issue = issues[field.id]
            return (
              <div
                key={field.id}
                className="bfe-item"
                data-form-item={field.id}
                data-beside={row.length > 1 || undefined}
                data-chosen={chosen || undefined}
                data-invalid={!!issue || undefined}
                data-moving={(drag && 'id' in drag.source && drag.source.id === field.id) || undefined}
                data-before={drag?.target?.before === field.id || undefined}
                {...cellShape(field)}
              >
                <Button
                  variant="ghost"
                  className="bfe-select"
                  aria-label={`${itemName(field)} · ${formKinds[field.kind].label}${issue ? ` · ${issue.message}` : ''}`}
                  aria-pressed={chosen}
                  onPointerDown={(e) => grab(e, field)}
                  onClick={() => select(field.id)}
                />
                <GripVertical size={16} className="bfe-grip" aria-hidden />
                <div className="bfe-picture" aria-hidden>
                  <Sketch field={field} />
                  {issue && <small className="mg-field-error">{issue.message}</small>}
                </div>
                {chosen && (
                  <div className="bfe-actions">
                    {field.kind !== 'file' && (
                      <IconButton
                        label={`${itemName(field)} 복사`}
                        disabled={!canFit}
                        onClick={() => copy(field)}
                      >
                        <Copy size={15} />
                      </IconButton>
                    )}
                    <IconButton label={`${itemName(field)} 삭제`} onClick={() => remove(field)}>
                      <Trash2 size={15} />
                    </IconButton>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}
