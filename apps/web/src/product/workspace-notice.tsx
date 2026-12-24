import type { Schema } from '@mingle/contracts'
import { Button, Drawer, IconButton, IconTile, Modal, Textarea } from '@mingle/ui'
import { ChevronDown, ChevronRight, ChevronUp, History, Megaphone, Pencil, Plus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { alertFor, errorMessage, Loading, useAction, useCommand } from './controls'
import { useFieldErrors } from './field-errors'
import { type Directory, memberLabel, type Room, wallClock } from './workspace-data'
import './workspace-notice.css'

export type RoomNotice = Schema['RoomNotice']
type NoticeList = Schema['RoomNoticeList']
export const NOTICE_LIMIT = 1000

function timeLabel(local: string) {
  const hour = Number(local.slice(11, 13))
  return `${Number(local.slice(5, 7))}월 ${Number(local.slice(8, 10))}일 ${hour < 12 ? '오전' : '오후'} ${hour % 12 || 12}${local.slice(13)}`
}

// One line under the room header. The text opens the room information; the
// chevron only unfolds the text in place.
export function NoticeBar({ notice, open }: { notice: RoomNotice; open: () => void }) {
  const [expanded, expand] = useState(false)
  const toggle = (
    <IconButton
      className="msw-room-notice-toggle"
      label={expanded ? '공지 접기' : '공지 펼치기'}
      aria-expanded={expanded}
      onClick={() => expand(!expanded)}
    >
      {expanded ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
    </IconButton>
  )
  return (
    <section className="msw-room-notice" aria-label="공지" data-expanded={expanded}>
      <button type="button" className="msw-room-notice-line" aria-haspopup="dialog" onClick={open}>
        <Megaphone size={18} aria-hidden />
        <span>
          <b>공지</b>
          {notice.body}
        </span>
      </button>
      {toggle}
    </section>
  )
}

export type NoticePanel = { kind: 'info' } | { kind: 'past' } | { kind: 'write'; notice?: RoomNotice }

// The room information holds only notices: the current one with edit and take
// down, a new notice, and the read-only past notices.
export function RoomNotices({
  directory,
  room,
  panel,
  narrow,
  show,
  done,
}: {
  directory: Directory
  room: Room
  panel: NoticePanel
  narrow: boolean
  show: (panel?: NoticePanel) => void
  done: (message: string) => void
}) {
  const { client } = directory
  const [list, setList] = useState<NoticeList>()
  const [error, setError] = useState('')
  const [retry, again] = useState(0)
  const [more, setMore] = useState<{ cursor: string; busy?: boolean; error?: boolean }>()
  const [loaded, setLoaded] = useState('')
  // The end of the list is remounted when the window crosses the phone width.
  const [end, setEnd] = useState<HTMLDivElement | null>(null)
  const generation = useRef(0)
  const ending = useAction()
  const command = useCommand()
  const path = `/rooms/${room.id}/notices`
  // Any notice change leaves a line in the room, so the last sequence moves.
  // biome-ignore lint/correctness/useExhaustiveDependencies: lastSeq and retry trigger a reload.
  useEffect(() => {
    const controller = new AbortController()
    generation.current += 1
    setError('')
    client
      .request<NoticeList>(path, { signal: controller.signal })
      .then((result) => {
        setList(result)
        setMore(result.nextCursor ? { cursor: result.nextCursor } : undefined)
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorMessage(e))
      })
    return () => controller.abort()
  }, [client, path, room.lastSeq, retry])
  async function loadMore() {
    if (!more || more.busy || !list) return
    const reload = generation.current
    setMore({ ...more, busy: true, error: false })
    try {
      const page = await client.request<NoticeList>(`${path}?cursor=${encodeURIComponent(more.cursor)}`)
      // A change in the room reloaded the first page meanwhile; this page belongs to the old list.
      if (reload !== generation.current) return
      setList({ ...list, items: [...list.items, ...page.items] })
      setMore(page.nextCursor ? { cursor: page.nextCursor } : undefined)
      setLoaded(`지난 공지 ${page.items.length}개를 더 불러왔어요.`)
    } catch {
      if (reload === generation.current) setMore({ ...more, busy: false, error: true })
    }
  }
  // Reaching the end of the past notices loads the next page. A new observer for
  // each cursor fires at once while the end is still in view, so a tall window fills up.
  // After a failure it waits for the retry button.
  const cursor = panel.kind === 'past' && more && !more.busy && !more.error ? more.cursor : undefined
  useEffect(() => {
    const node = end
    if (!cursor || !node) return
    const watch = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void loadMore()
    })
    watch.observe(node)
    return () => watch.disconnect()
  }, [cursor, end])
  const close = () => show(undefined)
  if (panel.kind === 'write')
    return (
      <NoticeEditor
        directory={directory}
        room={room}
        notice={panel.notice}
        close={() => show({ kind: 'info' })}
        done={done}
      />
    )
  const meta = (notice: RoomNotice, suffix = '') =>
    `${memberLabel(directory, notice.authorId)} · ${timeLabel(wallClock(notice.postedAt, directory.session.timeZone))}${suffix}`
  const Overlay = narrow ? Drawer : Modal
  const current = list?.current
  const body = !list ? (
    <Loading error={error} reload={() => again((n) => n + 1)} />
  ) : panel.kind === 'past' ? (
    <div className="msw-room-notice-past">
      {list.items.length ? (
        <ul>
          {list.items.map((notice) => (
            <li key={notice.id}>
              <p>{notice.body}</p>
              <small>{meta(notice, ' 등록')}</small>
            </li>
          ))}
        </ul>
      ) : (
        <p className="msw-room-notice-empty">지난 공지가 없어요.</p>
      )}
      {more && (
        <div className="msw-room-notice-more" ref={setEnd}>
          {more.error ? (
            <>
              <span role="alert">불러오지 못했어요.</span>
              <Button variant="secondary" size="sm" onClick={() => void loadMore()}>
                다시 시도
              </Button>
            </>
          ) : (
            more.busy && (
              <span className="msw-room-notice-loading" role="status">
                불러오는 중…
              </span>
            )
          )}
        </div>
      )}
      <span className="msw-sr" role="status">
        {loaded}
      </span>
    </div>
  ) : (
    <div className="msw-room-notice-info">
      {alertFor(error)}
      <h3>현재 공지</h3>
      <div className="msw-room-notice-card">
        {current ? (
          <>
            <p>{current.body}</p>
            <small>{meta(current, current.editedAt ? ' · 수정됨' : '')}</small>
            {alertFor(ending.error)}
            <div className="msw-row">
              <Button
                variant="secondary"
                size="sm"
                disabled={ending.busy}
                onClick={() => show({ kind: 'write', notice: current })}
              >
                <Pencil size={16} aria-hidden />
                수정
              </Button>
              <Button
                variant="secondary"
                size="sm"
                className="msw-room-notice-end"
                loading={ending.busy}
                onClick={() =>
                  ending.run(async () => {
                    const target = `${path}/${current.id}/end`
                    await client.request<RoomNotice>(target, { method: 'POST', key: command(target, null) })
                    done('공지를 내렸어요.')
                  })
                }
              >
                내리기
              </Button>
            </div>
          </>
        ) : (
          <p className="msw-room-notice-empty">등록된 공지가 없어요.</p>
        )}
      </div>
      <button
        type="button"
        className="msw-room-notice-row msw-room-notice-new"
        onClick={() => show({ kind: 'write' })}
      >
        <IconTile icon={Plus} />
        <b>새 공지 작성</b>
      </button>
      <button type="button" className="msw-room-notice-row" onClick={() => show({ kind: 'past' })}>
        <IconTile icon={History} />
        <b>지난 공지</b>
        <small>{list.pastCount}</small>
        <ChevronRight size={18} aria-hidden />
      </button>
    </div>
  )
  return (
    <Overlay
      open
      title={panel.kind === 'past' ? '지난 공지' : '대화방 정보'}
      onOpenChange={() => !ending.busy && close()}
      back={
        panel.kind === 'past' ? { label: '대화방 정보', onClick: () => show({ kind: 'info' }) } : undefined
      }
    >
      {body}
    </Overlay>
  )
}

function NoticeEditor({
  directory,
  room,
  notice,
  close,
  done,
}: {
  directory: Directory
  room: Room
  notice?: RoomNotice
  close: () => void
  done: (message: string) => void
}) {
  const { client } = directory
  const action = useAction()
  const command = useCommand()
  const fields = useFieldErrors<'body'>('msw-room-notice')
  const [text, setText] = useState(notice?.body ?? '')
  const count = [...text].length
  const path = notice ? `/rooms/${room.id}/notices/${notice.id}` : `/rooms/${room.id}/notices`
  return (
    <Modal title={notice ? '공지 수정' : '공지 작성'} open onOpenChange={() => !action.busy && close()}>
      <form
        className="msw-form msw-room-notice-form"
        onSubmit={(e) => {
          e.preventDefault()
          const value = text.trim()
          if (!value || !fields.check({})) return
          action.run(async () => {
            const body = notice ? { body: value, version: notice.version } : { body: value }
            // When someone else changed or took it down first, the text stays for the writer to keep.
            await client.request<RoomNotice>(path, {
              method: notice ? 'PATCH' : 'POST',
              body,
              key: command(path, body),
            })
            done(notice ? '공지를 수정했어요.' : '공지를 등록했어요.')
          })
        }}
      >
        <Textarea
          aria-label="공지 내용"
          placeholder="공지 내용"
          value={text}
          rows={6}
          autoFocus
          onChange={(e) => setText(e.target.value)}
          {...fields.field('body', { limit: NOTICE_LIMIT, describedBy: 'msw-room-notice-count' })}
        />
        {fields.message('body')}
        <small id="msw-room-notice-count" className="msw-room-notice-count">
          {count.toLocaleString('ko-KR')} / {NOTICE_LIMIT.toLocaleString('ko-KR')}
        </small>
        {alertFor(action.error)}
        <div className="mx-actions">
          <Button variant="secondary" disabled={action.busy} onClick={close}>
            취소
          </Button>
          <Button type="submit" loading={action.busy} disabled={!text.trim()}>
            {notice ? '저장' : '등록'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
