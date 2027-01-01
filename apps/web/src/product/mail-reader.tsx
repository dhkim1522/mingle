import type { Schema } from '@mingle/contracts'
import { Button, fileSize, IconButton, Notice } from '@mingle/ui'
import {
  ArrowLeft,
  ChevronDown,
  CircleAlert,
  Download,
  File as FileIcon,
  FileImage,
  FileText,
  FolderInput,
  Forward,
  Mail as Envelope,
  Reply,
  ReplyAll,
  Trash2,
} from 'lucide-react'
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import { alertFor, errorMessage, Loading, stamp, useAction, useLoad } from './controls'
import { saveFile } from './device'
import { LinkedText } from './linked-text'
import { MailHtml } from './mail-html'
import type { Compose } from './mail-compose'
import { MoveMenu } from './mail-move'
import { hasOthers, startFrom, type Way } from './mail-start'
import { MemberAvatar } from './photos'
import { avatarTone, type Directory, todayIn, wallClock } from './workspace-data'

type Change = Schema['MailChange']['action']
type Person = Schema['MailPerson']

const names = (people: Person[]) =>
  people.length > 3
    ? `${people
        .slice(0, 3)
        .map((p) => p.name)
        .join(', ')} 외 ${people.length - 3}명`
    : people.map((p) => p.name).join(', ')

export function MailReader({
  id,
  directory,
  revision,
  from,
  change,
  apply,
  write,
  back,
}: {
  id: string
  directory: Directory
  revision: number
  /** The list this mail was opened from. */
  from: string
  change: (ids: string[], action: Change) => Promise<void>
  apply: (ids: string[], action: Change) => Promise<void>
  /** Opens a mail to write that begins with this one. */
  write: (compose: Omit<Compose, 'key'>) => void
  back: () => void
}) {
  const { client, session } = directory
  const load = useCallback(
    (signal: AbortSignal) => client.request<Schema['Mail']>('/mail/' + id, { signal }),
    [client, id],
  )
  const {
    data: mail,
    error,
    reload,
  } = useLoad(load, {
    keepOnReload: true,
    keepOnError: true,
    revision: String(revision),
  })
  const action = useAction()
  const heading = useRef<HTMLHeadingElement>(null)
  // Opening marks it read once. If another tab marks it unread meanwhile, that stays.
  const marked = useRef(false)
  const opened = useEffectEvent((read: boolean) => {
    if (marked.current) return
    marked.current = true
    heading.current?.focus({ preventScroll: true })
    // The mail is already readable; a lost mark only leaves it bold in the list.
    if (!read) void change([id], 'read').catch(() => {})
  })
  const read = mail?.read
  useEffect(() => {
    if (read !== undefined) opened(read)
  }, [read])
  const leave = (next: Change) =>
    void action.run(async () => {
      if (next === 'unread') await change([id], next)
      else await apply([id], next)
      // The reader may have left already, and going back again would leave another screen.
      if (heading.current) back()
    })
  const answer = (way: Way) => mail && write({ start: startFrom(mail, way, directory.me, session.timeZone) })
  return (
    <main className="msw-mail-pane">
      <header className="msw-mail-bar">
        <IconButton label="목록으로" onClick={back}>
          <ArrowLeft />
        </IconButton>
        <span className="msw-mail-from">{from}</span>
        {mail && (
          <div className="msw-mail-tools">
            <IconButton label="안 읽음으로 표시" disabled={action.busy} onClick={() => leave('unread')}>
              <Envelope />
            </IconButton>
            <MoveMenu items={[mail]} move={leave}>
              <IconButton label="이동">
                <FolderInput />
              </IconButton>
            </MoveMenu>
            <IconButton
              label="삭제"
              disabled={action.busy || mail.folder === 'trash'}
              onClick={() => leave('trash')}
            >
              <Trash2 />
            </IconButton>
          </div>
        )}
      </header>
      <div className="msw-mail-scroll">
        {action.error && <div className="msw-mail-alert">{alertFor(action.error)}</div>}
        {!!mail?.failures?.length && <Failures failures={mail.failures} retry={() => answer('resend')} />}
        {!mail ? (
          <Loading error={error} reload={reload} />
        ) : (
          <article className="msw-mail-read">
            <h1 ref={heading} tabIndex={-1}>
              {mail.subject || '제목 없음'}
            </h1>
            <People mail={mail} zone={session.timeZone} />
            {mail.html === undefined ? (
              <div className="msw-mail-text">
                <LinkedText text={mail.body} />
              </div>
            ) : (
              <MailHtml html={mail.html} text={mail.body} />
            )}
            {mail.quote !== undefined && <MailHtml html={mail.quote} title="원문" />}
            {mail.files.length > 0 && (
              <ul className="msw-mail-files" aria-label="첨부파일">
                {mail.files.map((file) => (
                  <MailFile key={file.id} mail={id} file={file} client={client} />
                ))}
              </ul>
            )}
            {mail.folder !== 'trash' && reached(mail) && (
              <div className="msw-mail-answer">
                <Button variant="secondary" onClick={() => answer('reply')}>
                  <Reply aria-hidden />
                  답장
                </Button>
                {hasOthers(mail, directory.me) && (
                  <Button variant="secondary" onClick={() => answer('replyAll')}>
                    <ReplyAll aria-hidden />
                    전체 답장
                  </Button>
                )}
                <Button variant="secondary" onClick={() => answer('forward')}>
                  <Forward aria-hidden />
                  전달
                </Button>
              </div>
            )}
          </article>
        )}
      </div>
    </main>
  )
}

const reasons: Record<Schema['MailFailure']['reason'], string> = {
  notFound: '주소를 찾을 수 없어 전달하지 못했어요.',
  externalOff: '회사 밖으로는 아직 메일을 보낼 수 없어 전달하지 못했어요.',
  undelivered: '일시적인 문제로 전달하지 못했어요.',
}
/** Whether anyone has the mail. If nobody does, only sending it again makes sense. */
const reached = ({ to, cc, bcc = [], failures = [] }: Schema['Mail']) =>
  !failures.length || failures.length < to.length + cc.length + bcc.length
/** Every address that got nothing, each reason once. */
function Failures({ failures, retry }: { failures: Schema['MailFailure'][]; retry: () => void }) {
  return (
    <div className="msw-mail-alert">
      <Notice tone="danger" icon={CircleAlert}>
        <div>
          {(['notFound', 'externalOff', 'undelivered'] as const).map((reason) => {
            const missed = failures.filter((f) => f.reason === reason)
            if (!missed.length) return null
            return (
              <p key={reason}>
                <b>{missed.map((f) => f.address).join(', ')}</b> {reasons[reason]}
              </p>
            )
          })}
        </div>
        <Button size="sm" variant="secondary" onClick={retry}>
          {failures.every((f) => f.reason === 'undelivered') ? '재전송' : '주소 고쳐 재전송'}
        </Button>
      </Notice>
    </div>
  )
}

function People({ mail, zone }: { mail: Schema['Mail']; zone: string }) {
  const [open, unfold] = useState(false)
  const { from, to, cc, bcc = [] } = mail
  const visible = to.length ? to : cc
  const today = wallClock(mail.at, zone).slice(0, 10) === todayIn(zone)
  const time = today
    ? new Date(mail.at).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit', timeZone: zone })
    : stamp(mail.at, zone)
  const rows: [string, Person[]][] = [
    ['보낸 사람', [from]],
    ['받는 사람', to],
    ['참조', cc],
    ['숨은 참조', bcc],
  ]
  return (
    <div className="msw-mail-people">
      <MemberAvatar
        memberId={from.memberId ?? ''}
        name={from.name}
        tone={avatarTone(from.memberId ?? from.address)}
        size={39}
      />
      <div>
        <strong>{from.name}</strong>
        <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => unfold(!open)}>
          <span>{visible.length ? names(visible) + '에게' : '숨은 참조'}</span>
          <ChevronDown aria-hidden />
        </Button>
      </div>
      <time dateTime={mail.at}>{time}</time>
      {open && (
        <dl>
          {rows
            .filter(([, people]) => people.length)
            .map(([label, people]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  {people.map((p) => (
                    <span key={p.address}>
                      {p.name === p.address ? p.address : `${p.name} (${p.address})`}
                    </span>
                  ))}
                </dd>
              </div>
            ))}
        </dl>
      )}
    </div>
  )
}

const images = /\.(?:png|jpe?g|gif|webp|bmp|svg|heic|avif)$/i
const documents = /\.(?:pdf|docx?|hwpx?|txt|md|rtf|xlsx?|csv|pptx?)$/i
function MailFile({
  client,
  mail,
  file,
}: {
  client: Directory['client']
  mail: string
  file: Schema['MailFile']
}) {
  const [busy, setBusy] = useState(false)
  const [error, report] = useState('')
  const Icon = images.test(file.name) ? FileImage : documents.test(file.name) ? FileText : FileIcon
  async function download() {
    setBusy(true)
    report('')
    try {
      await saveFile(await client.request<Blob>(`/mail/${mail}/files/${file.id}`), file.name)
    } catch (e) {
      report(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <li>
      <Button variant="secondary" loading={busy} onClick={download}>
        <Icon aria-hidden />
        <span>
          <b title={file.name}>{file.name}</b>
          <small>{fileSize(file.sizeBytes)}</small>
        </span>
        <Download role="img" aria-label="내려받기" />
      </Button>
      {error && <small role="alert">{error}</small>}
    </li>
  )
}
