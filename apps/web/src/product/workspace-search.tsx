import type { Schema } from '@mingle/contracts'
import { Button } from '@mingle/ui'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { MemberAvatar } from './photos'
import { errorMessage, Loading, stamp } from './controls'
import {
  avatarTone,
  type Directory,
  groupsOf,
  isOnDuty,
  type Member,
  memberLabel,
  type Room,
} from './workspace-data'

type Results = Schema['MessageSearchPage']
export type RoomHit = Schema['MessageSearchRooms']['items'][number]

export function Excerpt({ text, keyword }: { text: string; keyword: string }) {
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

/** A colleague to start talking to: the avatar and whatever names them. */
export function PersonButton({
  person,
  onClick,
  children,
}: {
  person: Member
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button type="button" onClick={onClick}>
      <MemberAvatar
        memberId={person.id}
        name={person.displayName}
        tone={avatarTone(person.id)}
        onDuty={person.presence?.onDuty}
      />
      {children}
    </button>
  )
}

const PEOPLE_FIRST = 3

// What the conversation list becomes while there is a keyword: colleagues whose name
// matches, then every conversation whose name or messages match, one line each.
// A different keyword or login mounts a new result list. Never persist
// query text, cursor or previews in local storage or the browser URL.
export function ChatSearch({
  directory,
  rooms,
  keyword,
  revision,
  openPerson,
  row,
}: {
  directory: Directory
  /** Every room of mine, hidden ones included, most recent first. */
  rooms: Room[]
  keyword: string
  revision: number
  openPerson: (person: Member) => void
  row: (room: Room, hit?: RoomHit) => ReactNode
}) {
  const { client, me } = directory
  const [hits, setHits] = useState<Map<string, RoomHit>>()
  const [error, setError] = useState('')
  const [retry, reload] = useState(0)
  const [everyone, showEveryone] = useState(false)
  const loaded = useRef(false)
  // biome-ignore lint/correctness/useExhaustiveDependencies: a refreshed room list or a retry reads the hits again.
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const timer = window.setTimeout(
      () => {
        client
          .request<Schema['MessageSearchRooms']>('/messages/search/rooms', {
            method: 'POST',
            body: { keyword },
            signal,
          })
          .then(({ items }) => {
            if (signal.aborted) return
            loaded.current = true
            setError('')
            setHits(new Map(items.map((hit) => [hit.roomId, hit])))
          })
          .catch((e) => {
            if (signal.aborted) return
            loaded.current = false
            setHits(undefined)
            setError(errorMessage(e))
          })
      },
      loaded.current || retry ? 0 : 260,
    )
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [client, keyword, revision, retry])
  const named = (name: string) => name.toLowerCase().includes(keyword.toLowerCase())
  const people = directory.members.filter((member) => member.id !== me && named(member.displayName))
  const listed = new Set(people.map((member) => member.id))
  const found = rooms.filter(
    (room) =>
      // The colleague's own line above already opens this conversation.
      !(room.kind === 'direct' && room.memberIds.some((id) => listed.has(id))) &&
      (hits?.has(room.id) || named(room.name)),
  )
  found.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))
  return (
    <section className="msw-results" aria-label="검색 결과" aria-busy={!hits && !error}>
      {people.length > 0 && (
        <section>
          <h3>구성원</h3>
          {(everyone ? people : people.slice(0, PEOPLE_FIRST)).map((person) => (
            <PersonButton key={person.id} person={person} onClick={() => openPerson(person)}>
              <span className="msw-room-copy">
                <b>
                  <Excerpt text={person.displayName} keyword={keyword} />
                </b>
                <small>
                  {[groupsOf(directory, person) || '소속 팀 없음', person.title].filter(Boolean).join(' · ')}
                </small>
              </span>
            </PersonButton>
          ))}
          {!everyone && people.length > PEOPLE_FIRST && (
            <Button size="sm" variant="ghost" onClick={() => showEveryone(true)}>
              더 보기
            </Button>
          )}
        </section>
      )}
      {/* Wait for the messages, so lines never move under the pointer. */}
      {(hits || error) && found.length > 0 && (
        <section>
          <h3>대화방</h3>
          {found.map((room) => row(room, hits?.get(room.id)))}
        </section>
      )}
      {!hits ? (
        <Loading error={error} reload={() => reload((n) => n + 1)} />
      ) : (
        !people.length && !found.length && <p role="status">검색 결과가 없어요.</p>
      )}
    </section>
  )
}

// Messages of one open conversation. Remounts for a different keyword or login too.
export function MessageSearch({
  directory,
  keyword,
  revision,
  jump,
  selected,
  roomId,
}: {
  roomId: string
  /** The message now open in the conversation. */
  selected?: number
  directory: Directory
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
  const items = data?.items
  return (
    <section className="msw-hits" aria-label="메시지 검색 결과" aria-busy={busy}>
      <header className="msw-between">
        <strong>메시지 {items && `${items.length}건${data?.nextCursor ? ' 이상' : ''}`}</strong>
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
            aria-current={selected === hit.seq ? 'location' : undefined}
            onClick={() => jump(hit.roomId, hit.seq)}
          >
            <MemberAvatar
              memberId={hit.senderId}
              name={memberLabel(directory, hit.senderId)}
              tone={avatarTone(hit.senderId)}
              onDuty={isOnDuty(directory, hit.senderId)}
            />
            <span>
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
