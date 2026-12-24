import type { Schema } from '@mingle/contracts'
import { Badge, Button, FieldError, IconButton, Input, Modal } from '@mingle/ui'
import {
  ArrowLeft,
  ChevronRight,
  CircleAlert,
  Eye,
  GripVertical,
  Plus,
  RotateCcw,
  Settings,
  X,
} from 'lucide-react'
import { Dialog } from 'radix-ui'
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ApiError, type Client } from './api'
import { type Person, problem, useWrite } from './business-common'
import { FormCanvas, itemName, KindPalette } from './business-form-canvas'
import {
  copyField,
  countIssues,
  type DraftIssues,
  descriptionLength,
  type FormDraft,
  issuesOf,
  lengthIssue,
  nameLength,
  newField,
  normalize,
  useFormDraft,
} from './business-form-draft'
import { type DragSource, type DropTarget, useFormDrag } from './business-form-drag'
import { type ApprovalForm, type FormField, type FormKind, formKinds } from './business-form-kinds'
import { FormPreview } from './business-form-preview'
import { FormSettings, ItemSettings } from './business-form-settings'
import { alertFor, stamp, useAction } from './controls'
import './business-form-editor.css'

const MAX_FIELDS = 30
const quickKinds: FormKind[] = ['date', 'amount', 'file']
// The canvas needs about 530px between the two panels. Narrower screens use the list layout.
const narrowQuery = window.matchMedia('(max-width: 1120px)')
const watchNarrow = (notify: () => void) => {
  narrowQuery.addEventListener('change', notify)
  return () => narrowQuery.removeEventListener('change', notify)
}
export const useNarrow = () => useSyncExternalStore(watchNarrow, () => narrowQuery.matches)
const noIssues: DraftIssues = { items: {} }

/** Full-screen editor for one approval form. The only work screen that leaves the shared dialog. */
export function FormEditor({
  client,
  session,
  people,
  teams,
  form,
  close,
  saved,
}: {
  client: Client
  session: Schema['Session']
  people: Person[]
  teams: Schema['Team'][]
  form?: ApprovalForm
  close: () => void
  saved: (message: string) => void
}) {
  const kept = useFormDraft(session, form)
  const { draft, setDraft } = kept
  const narrow = useNarrow()
  const [selected, select] = useState<string>()
  // Narrow screens open the same settings in a dialog: the form, one item, or the list of kinds.
  const [sheet, openSheet] = useState<'form' | 'add' | 'item'>()
  const [preview, setPreview] = useState(false)
  const [issues, setIssues] = useState<DraftIssues>(noIssues)
  // A too long text is marked while typing. Only a refused save says that saving failed.
  const [refused, setRefused] = useState(false)
  const [focusIssue, setFocusIssue] = useState(0)
  const action = useAction()
  const write = useWrite(client)
  const nameField = useRef<HTMLInputElement>(null)
  const settings = useRef<HTMLElement>(null)
  const jump = useRef<HTMLButtonElement>(null)
  const { fields } = draft
  const index = fields.findIndex((f) => f.id === selected)
  const field: FormField | undefined = fields[index]
  const full = fields.length >= MAX_FIELDS
  const used = fields.some((f) => f.kind === 'file')
  const problems = countIssues(issues)
  if (refused && !problems) setRefused(false)
  const locked = !!kept.found || action.busy
  const change = (patch: Partial<FormDraft>) => setDraft((current) => ({ ...current, ...patch }))
  const clear = (id: string) =>
    setIssues((current) => {
      const { [id]: _, ...items } = current.items
      return { ...current, items }
    })

  // Moves focus to the control behind the chosen problem once its settings are on screen.
  useEffect(() => {
    if (!focusIssue) return
    // On narrow screens the settings dialog is not in the page yet, and it takes the focus as it opens.
    const frame = requestAnimationFrame(() => {
      const scope = document.querySelector<HTMLElement>('.bfe-sheet') ?? settings.current
      scope?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [focusIssue])
  useEffect(() => {
    if (selected)
      document
        .querySelector(`[data-form-item="${CSS.escape(selected)}"]`)
        ?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  function insert(kind: FormKind, target?: DropTarget) {
    if (full || (kind === 'file' && used)) return
    const added = newField(kind)
    let at = index < 0 ? fields.length : index + 1
    if (target) at = target.before ? fields.findIndex((f) => f.id === target.before) : fields.length
    change({ fields: fields.toSpliced(at, 0, added) })
    setIssues((current) => ({ ...current, fields: undefined }))
    select(added.id)
    if (narrow) openSheet('item')
  }
  function drop(source: DragSource, target: DropTarget) {
    if ('kind' in source) return insert(source.kind, target)
    const moving = fields.find((f) => f.id === source.id)
    if (!moving) return
    const rest = fields.filter((f) => f.id !== source.id)
    const at = target.before ? rest.findIndex((f) => f.id === target.before) : rest.length
    change({ fields: rest.toSpliced(at, 0, moving) })
    if (!narrow) select(source.id)
  }
  const { canvas, drag, start, justDragged } = useFormDrag(drop)
  const move = (step: number) =>
    change({ fields: fields.toSpliced(index, 1).toSpliced(index + step, 0, fields[index]) })
  function remove(gone: FormField) {
    change({ fields: fields.filter((f) => f.id !== gone.id) })
    clear(gone.id)
    if (gone.id === selected) select(undefined)
    if (sheet === 'item') openSheet(undefined)
  }
  function copy(original: FormField) {
    if (full) return
    const twin = copyField(original)
    change({ fields: fields.toSpliced(fields.indexOf(original) + 1, 0, twin) })
    select(twin.id)
  }
  function show(found: DraftIssues) {
    setIssues(found)
    setRefused(true)
    canvas.current?.scrollTo({ top: 0 })
    requestAnimationFrame(() => jump.current?.focus())
  }
  function goToFirst() {
    if (issues.name) return nameField.current?.focus()
    if (issues.description) {
      select(undefined)
      if (narrow) openSheet('form')
      return setFocusIssue((n) => n + 1)
    }
    if (issues.fields)
      return canvas.current?.querySelector<HTMLElement>('.bfe-empty button, [data-form-item] button')?.focus()
    const bad = fields.find((f) => issues.items[f.id])
    if (!bad) return
    select(bad.id)
    if (narrow) openSheet('item')
    setFocusIssue((n) => n + 1)
  }
  function save() {
    const found = issuesOf(draft)
    action.setError('')
    if (countIssues(found)) return show(found)
    setIssues(noIssues)
    void action.run(async () => {
      try {
        const body = normalize(draft)
        if (form) await write(`/admin/approval-forms/${form.id}`, body, kept.etag, 'PUT')
        else await write('/admin/approval-forms', body)
        kept.forget()
        saved(form ? `${body.name} 양식을 저장했어요.` : `${body.name} 양식을 만들었어요.`)
      } catch (e) {
        if (e instanceof ApiError && e.code === 'DUPLICATE_ENTRY')
          return show({ name: '같은 이름의 양식이 있어요. 다른 이름을 입력해 주세요.', items: {} })
        if (e instanceof ApiError && e.status === 412) {
          kept.drop()
          return action.setError('다른 곳에서 이 양식을 먼저 변경했어요. 닫고 다시 열어 주세요.')
        }
        // The shared message for 413 is about attachments; a form is only this large with many items.
        if (e instanceof ApiError && e.status === 413)
          return action.setError('양식이 너무 커서 저장하지 못했어요. 입력 항목이나 선택지를 줄여 주세요.')
        action.setError(problem(e))
      }
    })
  }

  let status = ''
  if (kept.keptAt) {
    const time = new Date(kept.keptAt).toLocaleTimeString('ko-KR', {
      timeStyle: 'short',
      timeZone: session.timeZone,
    })
    status = `이 기기에 임시 보관됨 · ${time}`
  } else if (form && !kept.changed && !kept.found) status = '모든 변경 저장됨'

  const nameInput = (
    <>
      <Input
        ref={nameField}
        id="bfe-name"
        aria-label="양식 이름"
        placeholder={form ? '양식 이름' : '양식 이름 (예: 출장 신청서)'}
        value={draft.name}
        disabled={locked}
        aria-invalid={!!issues.name || undefined}
        aria-describedby={issues.name ? 'bfe-name-error' : undefined}
        onChange={(e) => {
          change({ name: e.target.value })
          setIssues((current) => ({ ...current, name: nameLength(e.target.value) }))
        }}
      />
      <FieldError id="bfe-name-error">{issues.name}</FieldError>
    </>
  )
  let banner: ReactNode = alertFor(action.error)
  if (kept.found && kept.stale)
    banner = (
      <div className="bfe-bar" role="status">
        <CircleAlert size={18} aria-hidden />
        <p>
          <b>보관한 수정을 이어서 할 수 없어요.</b>
          <span>
            {stamp(kept.found.savedAt, session.timeZone)}에 보관한 뒤 다른 곳에서 이 양식을 먼저 변경했어요.
          </span>
        </p>
        <Button variant="secondary" onClick={kept.discard}>
          확인
        </Button>
      </div>
    )
  else if (kept.found)
    banner = (
      <div className="bfe-bar" role="status">
        <RotateCcw size={18} aria-hidden />
        <p>
          <b>저장하지 않은 수정이 있어요.</b>
          <span>{stamp(kept.found.savedAt, session.timeZone)}</span>
        </p>
        <Button variant="secondary" onClick={kept.discard}>
          버리기
        </Button>
        <Button onClick={kept.resume}>이어서 하기</Button>
      </div>
    )
  else if (refused && problems)
    banner = (
      <div className="bfe-bar" data-tone="danger" role="alert">
        <CircleAlert size={18} aria-hidden />
        <p>
          <b>저장하지 못했어요.</b>
          <span>고칠 곳 {problems}개를 빨간색으로 표시했어요.</span>
        </p>
        <Button ref={jump} variant="secondary" onClick={goToFirst}>
          첫 번째로 이동
        </Button>
      </div>
    )
  const itemSettings = field && (
    <ItemSettings
      key={field.id}
      field={field}
      issue={issues.items[field.id]}
      change={(patch) => {
        change({ fields: fields.map((f) => (f.id === field.id ? { ...f, ...patch } : f)) })
        const long = lengthIssue({ ...field, ...patch })
        if (!long) return clear(field.id)
        setIssues((current) => ({ ...current, items: { ...current.items, [field.id]: long } }))
      }}
      up={index > 0 ? () => move(-1) : undefined}
      down={index < fields.length - 1 ? () => move(1) : undefined}
      remove={() => remove(field)}
    />
  )
  const formSettings = (
    <FormSettings
      draft={draft}
      issue={issues.description}
      people={people}
      change={(patch) => {
        change(patch)
        if ('description' in patch)
          setIssues((current) => ({ ...current, description: descriptionLength(patch.description) }))
      }}
    />
  )
  const fieldsError = issues.fields && <small className="mg-field-error">{issues.fields}</small>
  const empty = (text: ReactNode) => (
    <div className="bfe-empty" data-invalid={!!issues.fields || undefined}>
      <p>{text}</p>
      <div>
        {quickKinds.map((kind) => {
          const { icon: Icon, label } = formKinds[kind]
          return (
            <Button key={kind} variant="secondary" onClick={() => insert(kind)}>
              <Icon size={16} aria-hidden />
              {label}
            </Button>
          )
        })}
      </div>
      {fieldsError}
    </div>
  )
  const card = (item: FormField) => {
    const { icon: Icon, label } = formKinds[item.kind]
    const issue = issues.items[item.id]
    return (
      <li
        key={item.id}
        data-form-item={item.id}
        data-invalid={!!issue || undefined}
        data-moving={(drag && 'id' in drag.source && drag.source.id === item.id) || undefined}
        data-before={drag?.target?.before === item.id || undefined}
      >
        {/* The order also changes with 위로·아래로 in the item's settings. */}
        <span
          className="bfe-grip"
          aria-hidden
          onPointerDown={(e) => start(e, { id: item.id }, itemName(item))}
        >
          <GripVertical size={16} />
        </span>
        <Button
          variant="ghost"
          onClick={() => {
            select(item.id)
            openSheet('item')
          }}
        >
          <span>
            <b>{itemName(item)}</b>
            {item.required && <Badge tone="rose">필수</Badge>}
          </span>
          <small>
            <Icon size={15} aria-hidden />
            {label}
            {item.sum && ' · 합계'}
          </small>
        </Button>
        <IconButton label={`${itemName(item)} 삭제`} onClick={() => remove(item)}>
          <X size={17} />
        </IconButton>
        {issue && <small className="mg-field-error">{issue.message}</small>}
      </li>
    )
  }
  const dropAtEnd = drag?.target?.before === null || undefined

  return (
    <Dialog.Root open onOpenChange={() => !action.busy && close()}>
      <Dialog.Portal>
        <Dialog.Content
          className="bfe"
          data-narrow={narrow || undefined}
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            // A new form starts by naming it. Otherwise nothing is chosen until the user moves.
            e.preventDefault()
            if (!form && !kept.found) nameField.current?.focus()
            else (e.currentTarget as HTMLElement).focus()
          }}
          onInteractOutside={(e) => e.preventDefault()}
        >
          <header className="bfe-top">
            <Dialog.Close asChild>
              <IconButton label="뒤로" disabled={action.busy}>
                <ArrowLeft size={20} />
              </IconButton>
            </Dialog.Close>
            <Dialog.Title>{form ? '양식 편집' : '새 양식'}</Dialog.Title>
            {!narrow && (
              <>
                <div className="bfe-name">{nameInput}</div>
                <small className="bfe-status" role="status">
                  {status}
                </small>
              </>
            )}
            <Button variant="secondary" disabled={locked} onClick={() => setPreview(true)}>
              {!narrow && <Eye size={17} aria-hidden />}
              미리 보기
            </Button>
            {!narrow && (
              <Button variant="secondary" disabled={action.busy} onClick={close}>
                취소
              </Button>
            )}
            <Button loading={action.busy} disabled={locked} onClick={save}>
              저장
            </Button>
          </header>
          {narrow ? (
            <>
              <div className="bfe-body" ref={canvas}>
                {banner}
                <div className="bfe-stack" inert={locked}>
                  <div className="biz-form">
                    <label htmlFor="bfe-name">
                      양식 이름
                      {nameInput}
                    </label>
                  </div>
                  <Button variant="secondary" className="bfe-form-row" onClick={() => openSheet('form')}>
                    <Settings size={18} aria-hidden />
                    <b>양식 설정</b>
                    <small>설명 · 결재선 · 사용</small>
                    <ChevronRight size={16} aria-hidden />
                  </Button>
                  <strong className="biz-form-label">입력 항목</strong>
                  {fields.length ? (
                    <>
                      <ul className="bfe-list" data-end={dropAtEnd}>
                        {fields.map(card)}
                      </ul>
                      {fieldsError}
                    </>
                  ) : (
                    empty('아래 [항목 추가]를 누르거나 자주 쓰는 항목부터 넣어 보세요.')
                  )}
                </div>
              </div>
              <footer className="bfe-foot">
                <Button variant="secondary" disabled={locked || full} onClick={() => openSheet('add')}>
                  <Plus size={17} aria-hidden />
                  항목 추가
                </Button>
              </footer>
            </>
          ) : (
            <div className="bfe-main">
              <aside className="bfe-palette" aria-label="항목 추가" inert={locked}>
                <KindPalette
                  used={used}
                  full={full}
                  short="짧은 항목 · 자동 3칸"
                  long="긴 항목 · 한 줄 전체"
                  add={(kind) => {
                    if (!justDragged()) insert(kind)
                  }}
                  onPointerDown={(e, kind) => start(e, { kind }, formKinds[kind].label)}
                />
              </aside>
              {/* biome-ignore lint/a11y/noStaticElementInteractions: a shortcut for pointers */}
              {/* biome-ignore lint/a11y/useKeyWithClickEvents: pressing the chosen item again does the same */}
              <div
                className="bfe-canvas"
                ref={canvas}
                onClick={(e) => {
                  // A click beside the items goes back to the form's own settings.
                  if (
                    !justDragged() &&
                    !(e.target as Element).closest('.bfe-item, .bfe-bar, .mg-notice, .bfe-empty')
                  )
                    select(undefined)
                }}
              >
                {banner}
                <section className="bfe-doc" aria-label="양식 문서" inert={locked}>
                  <p className="bfe-fixed">문서 제목과 내용은 모든 양식에 기본으로 들어가요.</p>
                  {fields.length ? (
                    <>
                      <FormCanvas
                        fields={fields}
                        selected={selected}
                        issues={issues.items}
                        drag={drag}
                        canFit={!full}
                        select={(id) => {
                          if (!justDragged()) select(id === selected ? undefined : id)
                        }}
                        copy={copy}
                        remove={remove}
                        grab={(e, item) => start(e, { id: item.id }, itemName(item))}
                      />
                      {fieldsError}
                    </>
                  ) : (
                    empty(
                      <>
                        왼쪽에서 항목을 누르거나 끌어다 놓아 추가해요.
                        <br />
                        자주 쓰는 항목부터 넣어 볼까요?
                      </>,
                    )
                  )}
                </section>
              </div>
              <aside className="bfe-settings" aria-label="설정" ref={settings} inert={locked}>
                <h2>{field ? itemName(field) : '양식 설정'}</h2>
                {field && <small>{formKinds[field.kind].label}</small>}
                {itemSettings ?? formSettings}
              </aside>
            </div>
          )}
          {narrow && sheet === 'add' && (
            <Modal open title="항목 추가" onOpenChange={() => openSheet(undefined)}>
              <div className="bfe-sheet">
                <KindPalette used={used} full={full} add={insert} />
              </div>
            </Modal>
          )}
          {narrow && sheet && sheet !== 'add' && (sheet === 'form' || field) && (
            <Modal
              open
              title={sheet === 'form' ? '양식 설정' : itemName(field)}
              onOpenChange={() => openSheet(undefined)}
            >
              <div className="bfe-sheet">
                {sheet === 'item' && <small>{formKinds[field.kind].label}</small>}
                {sheet === 'form' ? formSettings : itemSettings}
                <div className="mx-actions">
                  <Button onClick={() => openSheet(undefined)}>완료</Button>
                </div>
              </div>
            </Modal>
          )}
          {preview && (
            <FormPreview
              draft={draft}
              directory={{ people, teams }}
              me={session.membership.membershipId}
              narrow={narrow}
              close={() => setPreview(false)}
            />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
