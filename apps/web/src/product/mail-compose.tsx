import type { Schema } from '@mingle/contracts'
import { AttachmentRow, Button, FilePicker, IconButton, Input, Notice, Textarea, toast } from '@mingle/ui'
import { ArrowLeft, SendHorizontal, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { hasMacro } from '../../../server/src/executable'
import { alertFor, errorMessage, Loading, useAction, useCommand, useLoad } from './controls'
import { useFileDrop } from './file-drop'
import { attachmentProblem, type RefusedFile, sortPicked } from './files'
import { type Unsaved, useDraft } from './mail-draft'
import { MailHtml } from './mail-html'
import { type MailPerson, Recipients, readRecipients } from './mail-recipients'
import { bodyLimit, isAddress, type Recipient } from './mail-start'
import { type Directory, wallClock } from './workspace-data'

/** A mail being written: a saved draft, or what a new one begins with. */
export type Compose = { key: string; draft?: string; start?: Unsaved }
type Kind = 'to' | 'cc' | 'bcc'

async function problemOf(file: File) {
  const problem = await attachmentProblem(file)
  if (problem) return problem
  const read = async (start: number, end: number) =>
    new Uint8Array(await file.slice(start, end).arrayBuffer())
  const macro = await hasMacro(file.name, file.size, read).catch(() => false)
  return macro ? '매크로가 든 문서는 첨부할 수 없어요' : ''
}

export function MailCompose({
  compose,
  directory,
  revision,
  apply,
  write,
  created,
  sent,
  back,
}: {
  compose: Compose
  directory: Directory
  revision: number
  apply: (ids: string[], action: 'trash') => Promise<void>
  /** Opens another mail to write. */
  write: (compose: Omit<Compose, 'key'>) => void
  created: (id: string) => void
  sent: (id: string) => void
  back: () => void
}) {
  const { client, session } = directory
  const draft = useDraft(client, compose, revision, {
    created,
    lost: (left) =>
      toast.error('메일을 저장하지 못했어요.', {
        action: { label: '다시 열기', onClick: () => write({ start: left }) },
      }),
  })
  const { content, files, state } = draft
  const loadPeople = useCallback(
    (signal: AbortSignal) => client.request<Schema['MailPeople']>('/mail/people', { signal }),
    [client],
  )
  const people: MailPerson[] = useLoad(loadPeople).data?.items ?? []
  const [typed, setTyped] = useState({ to: '', cc: '', bcc: '' })
  const [wide, widen] = useState(false)
  const [problem, setProblem] = useState('')
  const [refused, refuse] = useState<RefusedFile[]>([])
  const [uploading, setUploading] = useState<File[]>([])
  const action = useAction()
  const command = useCommand()
  const first = useRef<HTMLInputElement>(null)
  const text = useRef<HTMLTextAreaElement>(null)
  const id = useId()
  const here = useRef(true)
  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
    }
  }, [])

  // An answer starts in the text, above the original. Anything else starts with who it goes to.
  const { loaded } = draft
  useEffect(() => {
    if (!loaded) return
    if (first.current?.closest('form')?.querySelector('[data-filled="true"]')) {
      text.current?.focus({ preventScroll: true })
      text.current?.setSelectionRange(0, 0)
    } else first.current?.focus({ preventScroll: true })
  }, [loaded])

  const copies = wide || content.cc.length > 0 || content.bcc.length > 0
  const everyone = [...content.to, ...content.cc, ...content.bcc]
  const line = (kind: Kind, label: string) => ({
    label,
    value: content[kind],
    taken: everyone,
    people,
    directory,
    text: typed[kind],
    setText: (next: string) => setTyped((old) => ({ ...old, [kind]: next })),
    onChange: (next: Recipient[]) => {
      setProblem('')
      draft.edit({ [kind]: next })
    },
  })

  async function attach(picked: File[]) {
    setUploading(picked)
    try {
      const sorted = await sortPicked(picked, problemOf)
      refuse((old) => [...old, ...sorted.refused])
      for (const file of sorted.valid) {
        try {
          const target = await draft.ensure()
          const form = new FormData()
          form.append('file', file)
          const added = await client.request<Schema['MailFile']>(`/mail/drafts/${target}/files`, {
            method: 'POST',
            body: form,
          })
          draft.setFiles((old) => [...old.filter((f) => f.id !== added.id), added])
        } catch (error) {
          refuse((old) => [
            ...old,
            { key: crypto.randomUUID(), name: file.name, sizeBytes: file.size, problem: errorMessage(error) },
          ])
        }
        setUploading((old) => old.filter((f) => f !== file))
      }
    } finally {
      setUploading([])
    }
  }
  const detach = (file: Schema['MailFile']) =>
    void action.run(async () => {
      const at = files.indexOf(file)
      const saved = !!draft.id()
      const target = await draft.ensure()
      // Files that come along with a forwarded mail get their own ids once the draft exists.
      const own = saved
        ? file
        : (await client.request<Schema['MailDraft']>(`/mail/drafts/${target}?quote=false`)).files[at]
      await client.request(`/mail/drafts/${target}/files/${own.id}`, { method: 'DELETE' })
      draft.setFiles((old) => old.filter((f) => f.id !== own.id))
    })

  const send = () =>
    void action.run(async () => {
      const left = (['to', 'cc', 'bcc'] as const).filter((kind) => typed[kind].trim())
      if (left.length) {
        draft.edit(
          Object.fromEntries(
            left.map((kind) => [kind, [...content[kind], ...readRecipients(typed[kind], people)]]),
          ),
        )
        setTyped({ to: '', cc: '', bcc: '' })
      }
      const all = [...everyone, ...left.flatMap((kind) => readRecipients(typed[kind], people))]
      if (!all.length || !all.every((p) => isAddress(p.address))) {
        setProblem(all.length ? '메일 주소를 확인해 주세요.' : '받는 사람을 입력해 주세요.')
        first.current?.focus()
        return
      }
      const target = await draft.ensure()
      const path = `/mail/drafts/${target}/send`
      const etag = draft.etag()
      draft.finish()
      try {
        await client.request(path, { method: 'POST', etag, key: command(path, null, etag) })
      } catch (error) {
        draft.finish(false)
        throw error
      }
      sent(target)
      if (here.current) back()
    })
  const discard = () =>
    void action.run(async () => {
      if (draft.touched()) {
        // What the server refuses can still be thrown away, as it was saved last.
        const target = state === 'refused' ? draft.id() : await draft.ensure()
        draft.finish()
        try {
          if (target) await apply([target], 'trash')
        } catch (error) {
          draft.finish(false)
          throw error
        }
      }
      if (here.current) back()
    })
  const time = draft.savedAt ? wallClock(draft.savedAt, session.timeZone).slice(11) : ''
  const stopped = state === 'conflict' || state === 'gone'
  const drop = useFileDrop(
    stopped || action.busy || uploading.length ? undefined : (picked) => void attach(picked),
  )
  return (
    <main className="msw-mail-pane">
      <header className="msw-mail-bar">
        <IconButton label="쓰기 닫기" onClick={back}>
          <ArrowLeft />
        </IconButton>
        <h1 className="msw-mail-title">메일 쓰기</h1>
      </header>
      {state === 'gone' || draft.error || !loaded ? (
        <div className="msw-mail-scroll">
          {state === 'gone' ? (
            <div className="msw-mail-alert">
              <Notice tone="warning">이미 전송했거나 삭제한 메일이에요.</Notice>
            </div>
          ) : (
            <Loading error={draft.error} reload={draft.reload} />
          )}
        </div>
      ) : (
        <form
          className="msw-mail-write"
          inert={action.busy}
          {...drop.area}
          onSubmit={(event) => {
            event.preventDefault()
            send()
          }}
        >
          <div className="msw-mail-scroll">
            {(action.error || draft.reason) && (
              <div className="msw-mail-alert">{alertFor(action.error || draft.reason)}</div>
            )}
            {state === 'conflict' && (
              <div className="msw-mail-alert">
                <Notice tone="danger">
                  <span>다른 창에서 이 메일을 고쳤어요. 여기서 쓴 내용은 저장되지 않아요.</span>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void action.run(() => draft.takeLatest())}
                  >
                    최신 내용 불러오기
                  </Button>
                </Notice>
              </div>
            )}
            <div className="msw-mail-fields" data-filled={content.to.length > 0}>
              <Recipients {...line('to', '받는 사람')} input={first} problem={problem}>
                {!copies && (
                  <Button size="sm" variant="ghost" onClick={() => widen(true)}>
                    참조 · 숨은 참조
                  </Button>
                )}
              </Recipients>
              {copies && (
                <>
                  <Recipients {...line('cc', '참조')} />
                  <Recipients {...line('bcc', '숨은 참조')} />
                </>
              )}
              <div className="msw-mail-field">
                <label htmlFor={id + 'subject'}>제목</label>
                <Input
                  id={id + 'subject'}
                  autoComplete="off"
                  maxLength={200}
                  value={content.subject}
                  onKeyDown={(event) => {
                    // Enter in a one-line field must not send the mail.
                    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                    event.preventDefault()
                    text.current?.focus()
                  }}
                  onChange={(event) => draft.edit({ subject: event.target.value })}
                />
              </div>
            </div>
            <div className="msw-mail-attach">
              <FilePicker
                multiple
                over={drop.over}
                busy={uploading.length > 0}
                disabled={stopped}
                onFiles={(picked) => void attach(picked)}
              />
              {files.length + refused.length + uploading.length > 0 && (
                <div className="msw-mail-attached">
                  {files.map((file) => (
                    <AttachmentRow
                      key={file.id}
                      name={file.name}
                      sizeBytes={file.sizeBytes}
                      onRemove={() => detach(file)}
                    />
                  ))}
                  {uploading.map((file) => (
                    <AttachmentRow
                      key={file.name + file.lastModified}
                      name={file.name}
                      sizeBytes={file.size}
                    />
                  ))}
                  {refused.map((file) => (
                    <div key={file.key} data-refused>
                      <AttachmentRow
                        name={file.name}
                        sizeBytes={file.sizeBytes}
                        problem={file.problem}
                        onRemove={() => refuse((old) => old.filter((f) => f !== file))}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
            <Textarea
              ref={text}
              aria-label="내용"
              className="msw-mail-body"
              maxLength={bodyLimit}
              value={content.body}
              onChange={(event) => draft.edit({ body: event.target.value })}
            />
            {draft.quote !== undefined && (
              <div className="msw-mail-quote">
                <MailHtml html={draft.quote} title="원문" />
              </div>
            )}
          </div>
          <footer className="msw-mail-send">
            <Button type="submit" loading={action.busy} disabled={uploading.length > 0 || stopped}>
              <SendHorizontal aria-hidden />
              전송
            </Button>
            {state === 'failed' || state === 'refused' ? (
              <small role="alert">저장하지 못했어요</small>
            ) : (
              <small>
                {uploading.length
                  ? '첨부 올리는 중…'
                  : state === 'saving'
                    ? '저장 중…'
                    : time && `${time} 저장됨`}
              </small>
            )}
            <IconButton label="삭제" disabled={stopped || uploading.length > 0} onClick={discard}>
              <Trash2 />
            </IconButton>
          </footer>
        </form>
      )}
    </main>
  )
}
