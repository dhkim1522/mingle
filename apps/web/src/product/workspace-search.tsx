import type { Schema } from '@mingle/contracts'
import { Avatar, Button, IconButton } from '@mingle/ui'
import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { errorMessage, Loading, stamp } from './controls'
import { avatarTone, type Directory, isOnDuty, memberLabel, type Room } from './workspace-data'

type Results = Schema['MessageSearchPage']

function Excerpt({ text, keyword }: { text: string; keyword: string }) {
  const start = text.toLowerCase().indexOf(keyword.toLowerCase())
  if (start < 0) return text
  const end = start + keyword.length
  return (
    <>
      {text.slice(0, start)}
      <mark>{text.slice(start, end)}</mark>
      {text.slice(end)}
    </>
  )
}

// A different keyword or login mounts a new result list. Never persist
// query text, cursor or previews in local storage or the browser URL.
export function MessageSearch({
  directory,
  rooms,
  keyword,
  revision,
  jump,
  clear,
  selected,
  roomId,
}: {
  /** Search one open conversation; its name and the clear button are already on screen. */
  roomId?: string
  clear?: () => void
  selected?: { room: string; seq?: number }
  directory: Directory
  rooms: Room[]
  keyword: string
  revision: number
  jump: (roomId: string, seq: number) => void
}) {
  const [data, setData] = useState<Results>()
  const [error, setError] = useState('')
  const [retry, reload] = useState(0)
  const [pages, setPages] = useState(1)
  const loaded = useRef<{ revision: number; pages: number; results: Results }>(undefined)
  const [busy, setBusy] = useState(true)
  const { client } = directory
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setBusy(true)
    setError('')
    // Opening a hit, acknowledging reads or deleting messages can refresh
    // the room list. Recheck all expanded pages instead of losing page two.
    const previous = loaded.current
    async function load() {
      const append = previous?.revision === revision && pages === previous.pages + 1
      let results: Results = append ? previous.results : { items: [], nextCursor: null }
      let count = append ? previous.pages : 0
      do {
        const cursor = results.nextCursor
        const next = await client.request<Results>(
          '/messages/search?limit=20' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
          { method: 'POST', body: { keyword, roomId }, signal },
        )
        if (signal.aborted) return
        results = { items: [...results.items, ...next.items], nextCursor: next.nextCursor }
        count++
      } while (count < pages && results.nextCursor)
      loaded.current = { revision, pages, results }
      setData(results)
    }
    const timer = window.setTimeout(
      () => {
        void load()
          .catch((e) => {
            if (signal.aborted) return
            loaded.current = undefined
            setData(undefined)
            setError(errorMessage(e))
          })
          .finally(() => {
            if (!signal.aborted) setBusy(false)
          })
      },
      previous || retry ? 0 : 260,
    )
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [keyword, roomId, client, pages, revision, retry])
  const names = new Map(rooms.map((room) => [room.id, room.name]))
  const items = data?.items.filter((hit) => names.has(hit.roomId))
  return (
    <section className="msw-hits" aria-label="메시지 검색 결과" aria-busy={busy}>
      <header className="msw-between">
        <strong>메시지 {items && `${items.length}건${data?.nextCursor ? ' 이상' : ''}`}</strong>
        {clear && (
          <IconButton label="검색 지우기" onClick={clear}>
            <X size={19} />
          </IconButton>
        )}
      </header>
      {!items ? (
        <Loading
          error={error}
          reload={() => {
            setPages(1)
            reload((n) => n + 1)
          }}
        />
      ) : !items.length ? (
        <p role="status">검색 결과가 없어요.</p>
      ) : (
        items.map((hit) => (
          <button
            key={hit.roomId + ':' + hit.seq}
            type="button"
            aria-current={selected?.room === hit.roomId && selected?.seq === hit.seq ? 'location' : undefined}
            onClick={() => jump(hit.roomId, hit.seq)}
          >
            <Avatar
              name={memberLabel(directory, hit.senderId)}
              tone={avatarTone(hit.senderId)}
              onDuty={isOnDuty(directory, hit.senderId)}
            />
            <span>
              {!roomId && <b>{names.get(hit.roomId)}</b>}
              <small>
                {memberLabel(directory, hit.senderId)} ·{' '}
                <time dateTime={hit.createdAt}>{stamp(hit.createdAt, directory.session.timeZone)}</time>
              </small>
              <span className="msw-hit-text">
                <Excerpt text={hit.excerpt} keyword={keyword} />
              </span>
            </span>
          </button>
        ))
      )}
      {data?.nextCursor && (
        <div>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setPages((n) => n + 1)
            }}
          >
            더 보기
          </Button>
        </div>
      )}
    </section>
  )
}
