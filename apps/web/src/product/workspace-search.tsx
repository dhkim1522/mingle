import type { Schema } from '@mingle/contracts'
import { Button, IconButton } from '@mingle/ui'
import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { errorMessage, Loading } from './controls'
import { type Directory, memberLabel, type Room, wallClock } from './workspace-data'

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
}: {
  clear: () => void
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
          { method: 'POST', body: { keyword }, signal },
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
  }, [keyword, client, pages, revision, retry])
  const names = new Map(rooms.map((room) => [room.id, room.name]))
  const items = data?.items.filter((hit) => names.has(hit.roomId))
  // Invitees never see earlier history. Say so without counting hidden hits.
  const invited = rooms.some((room) => room.joinedAt)
  return (
    <section className="msw-hits" aria-label="메시지 검색 결과" aria-busy={busy}>
      <header className="msw-between">
        <strong>메시지 {items && `${items.length}건${data?.nextCursor ? ' 이상' : ''}`}</strong>
        <IconButton label="검색 지우기" onClick={clear}>
          <X size={19} />
        </IconButton>
      </header>
      {invited && <p>참여 이후의 메시지에서만 찾아요</p>}
      {!items ? (
        <Loading
          error={error}
          reload={() => {
            setPages(1)
            reload((n) => n + 1)
          }}
        />
      ) : !items.length ? (
        <p role="status">일치하는 메시지가 없어요.</p>
      ) : (
        items.map((hit) => (
          <button
            key={hit.roomId + ':' + hit.seq}
            type="button"
            aria-current={selected?.room === hit.roomId && selected?.seq === hit.seq ? 'location' : undefined}
            onClick={() => jump(hit.roomId, hit.seq)}
          >
            <b>{names.get(hit.roomId)}</b>
            <small>
              {memberLabel(directory, hit.senderId)} ·{' '}
              <time dateTime={hit.createdAt}>
                {wallClock(hit.createdAt, directory.session.timeZone).replace('T', ' ')}
              </time>
            </small>
            <span>
              <Excerpt text={hit.excerpt} keyword={keyword} />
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
            메시지 더 보기
          </Button>
        </div>
      )}
    </section>
  )
}
