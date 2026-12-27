import type { Schema } from '@mingle/contracts'
import { Button, EmptyState, IconButton, Input, SearchField, Tabs, toast } from '@mingle/ui'
import {
  ArrowLeft,
  ChevronRight,
  Download,
  FolderClosed,
  FolderInput,
  FolderPlus,
  HardDrive,
  LayoutGrid,
  List,
  Pencil,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Client } from './api'
import { errorMessage, Loading, useLoad, useReturnRefresh } from './controls'
import { saveFile } from './device'
import { type DriveItem, sizeText } from './drive-data'
import { EmptyTrashDialog, MoveDialog, NameDialog } from './drive-dialogs'
import { DriveCards, DriveList, type ItemAction } from './drive-list'
import { type DriveUploads, UploadBox } from './drive-upload'
import { useRows } from './workspace-data'
import './workspace-room-menu.css'
import './drive.css'

type Place = 'mine' | 'trash'
const places = [
  { id: 'mine', text: '내 드라이브', icon: FolderClosed },
  { id: 'trash', text: '휴지통', icon: Trash2 },
] as const
const storedView = 'mingle.driveView'
type Dialog = { kind: 'folder' | 'empty' } | { kind: 'rename' | 'move'; item: DriveItem }

export function Drive({
  client,
  session,
  uploads,
}: {
  client: Client
  session: Schema['Session']
  uploads: DriveUploads
}) {
  const { timeZone } = session
  const [place, setPlace] = useState<Place>('mine')
  const [folderId, setFolder] = useState<string>()
  const [query, setQuery] = useState('')
  const [searching, search] = useState(false)
  const [cards, showCards] = useState(() => localStorage.getItem(storedView) === 'cards')
  const [dialog, open] = useState<Dialog>()
  const [changes, changed] = useState(0)
  const picker = useRef<HTMLInputElement>(null)
  const refresh = () => changed((n) => n + 1)
  useReturnRefresh(refresh)
  const revision = changes + uploads.finished

  const term = useDelayed(query.trim())
  const path =
    place === 'trash'
      ? '/drive/trash?limit=100'
      : '/drive/items?limit=100' + (folderId ? '&folderId=' + folderId : '')
  const list = useRows<DriveItem>(client, path, revision)
  const found = useLoad(
    useCallback(
      async (signal) =>
        term
          ? client.request<Schema['DriveResults']>('/drive/search', {
              method: 'POST',
              body: { query: term },
              signal,
            })
          : undefined,
      [client, term],
    ),
    { keepOnReload: true, revision: String(revision) },
  )
  const folder = useLoad(
    useCallback(
      async (signal) =>
        folderId
          ? client.request<Schema['DriveFolder']>('/drive/folders/' + folderId, { signal })
          : undefined,
      [client, folderId],
    ),
    { keepOnReload: true, revision: String(revision) },
  )
  const usage = useLoad(
    useCallback((signal) => client.request<Schema['DriveUsage']>('/drive/usage', { signal }), [client]),
    { keepOnReload: true, keepOnError: true, revision: String(revision) },
  )

  function go(next: Place, id?: string) {
    setPlace(next)
    setFolder(id)
    stopSearch()
  }
  function stopSearch() {
    search(false)
    setQuery('')
  }
  async function run(job: () => Promise<unknown>) {
    try {
      await job()
    } catch (error) {
      toast.error(errorMessage(error))
    }
    refresh()
  }
  const restore = (item: DriveItem) =>
    run(async () => {
      const back = await client.request<DriveItem>(`/drive/items/${item.id}/restore`, { method: 'POST' })
      toast.success(`${back.parentName ?? '내 드라이브'}에 복원했어요`)
    })
  const remove = (item: DriveItem) =>
    run(async () => {
      await client.request('/drive/items/' + item.id, { method: 'DELETE', etag: item.etag })
      toast.success('휴지통으로 옮겼어요', {
        action: { label: '되돌리기', onClick: () => void restore(item) },
      })
    })
  const download = (item: DriveItem) =>
    run(async () => {
      await saveFile(await client.request<Blob>(`/drive/files/${item.id}/content`), item.name)
    })
  const openItem = (item: DriveItem) => (item.kind === 'folder' ? go('mine', item.id) : void download(item))
  const actions = (item: DriveItem): ItemAction[] => [
    ...(item.kind === 'file' ? [{ text: '내려받기', icon: Download, run: () => void download(item) }] : []),
    { text: '이름 변경', icon: Pencil, run: () => open({ kind: 'rename', item }) },
    { text: '이동', icon: FolderInput, run: () => open({ kind: 'move', item }) },
    { text: '삭제', icon: Trash2, danger: true, run: () => void remove(item) },
  ]

  const crumbs: { id?: string; name: string }[] = [
    { name: places.find((one) => one.id === place)?.text ?? '' },
    ...(folder.data?.path ?? []),
  ]
  const here = crumbs[crumbs.length - 1]
  const parent = crumbs[crumbs.length - 2]
  const pick = () => picker.current?.click()
  const uploadButton = (
    <Button className="drive-upload" onClick={pick}>
      <Upload size={17} aria-hidden />
      올리기
    </Button>
  )
  const shared = { client, timeZone, open: openItem, actions }
  const rows = searching ? found.data?.items : list.rows
  const error = searching ? found.error : list.error || folder.error
  const Shown = cards && !searching && place !== 'trash' ? DriveCards : DriveList
  return (
    <>
      <aside className="msw-side drive-side">
        <h2>드라이브</h2>
        {uploadButton}
        <nav aria-label="드라이브">
          {places.map(({ id, text, icon: Icon }) => (
            <Button
              key={id}
              variant="ghost"
              aria-current={place === id ? 'page' : undefined}
              onClick={() => go(id)}
            >
              <Icon size={18} aria-hidden />
              {text}
            </Button>
          ))}
        </nav>
        {usage.data && (
          <div className="drive-usage">
            <progress aria-label="회사 용량" value={usage.data.usedBytes} max={usage.data.limitBytes} />
            <small>
              회사 용량 {usage.data.usedBytes ? sizeText(usage.data.usedBytes) : '0MB'} /{' '}
              {sizeText(usage.data.limitBytes)}
            </small>
          </div>
        )}
      </aside>
      <main className="drive" data-searching={searching}>
        <Input
          ref={picker}
          type="file"
          multiple
          hidden
          aria-label="올릴 파일"
          onChange={(event) => {
            uploads.add(Array.from(event.target.files ?? []), place === 'mine' ? folderId : undefined)
            if (place === 'trash') go('mine')
            event.target.value = ''
          }}
        />
        {searching ? (
          <header className="drive-bar">
            <IconButton label="검색 닫기" onClick={stopSearch}>
              <ArrowLeft size={20} aria-hidden />
            </IconButton>
            <SearchField
              label="파일 이름 검색"
              // biome-ignore lint/a11y/noAutofocus: replaces the search field the person just pressed
              autoFocus
              value={query}
              maxLength={100}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => event.key === 'Escape' && stopSearch()}
              clear={() => setQuery('')}
            />
            {term && found.data && (
              <span role="status" className="drive-count">
                {found.data.total}건
              </span>
            )}
          </header>
        ) : (
          <header className="drive-bar">
            {parent && (
              <IconButton label="상위 폴더" className="drive-back" onClick={() => go(place, parent.id)}>
                <ArrowLeft size={20} aria-hidden />
              </IconButton>
            )}
            <h1>
              {crumbs.slice(0, -1).map((crumb) => (
                <span key={crumb.id ?? 'top'} className="drive-crumb">
                  <Button variant="ghost" onClick={() => go(place, crumb.id)}>
                    {crumb.name}
                  </Button>
                  <ChevronRight size={18} aria-hidden />
                </span>
              ))}
              <span title={here.name}>{here.name}</span>
            </h1>
            {place === 'trash' ? (
              <Button
                variant="secondary"
                disabled={!list.rows?.length}
                onClick={() => open({ kind: 'empty' })}
              >
                비우기
              </Button>
            ) : (
              <div className="drive-tools">
                <div className="drive-wide">
                  <SearchField label="파일 이름 검색" value="" readOnly onFocus={() => search(true)} />
                </div>
                <IconButton label="파일 이름 검색" className="drive-narrow" onClick={() => search(true)}>
                  <Search size={20} aria-hidden />
                </IconButton>
                <fieldset className="drive-views" aria-label="보기">
                  {[
                    { text: '목록', icon: List, on: false },
                    { text: '카드', icon: LayoutGrid, on: true },
                  ].map(({ text, icon: Icon, on }) => (
                    <IconButton
                      key={text}
                      label={text}
                      aria-pressed={cards === on}
                      onClick={() => {
                        showCards(on)
                        localStorage.setItem(storedView, on ? 'cards' : 'list')
                      }}
                    >
                      <Icon size={18} aria-hidden />
                    </IconButton>
                  ))}
                </fieldset>
                <Button variant="secondary" className="drive-new" onClick={() => open({ kind: 'folder' })}>
                  <FolderPlus size={18} aria-hidden />
                  <span>새 폴더</span>
                </Button>
              </div>
            )}
          </header>
        )}
        <div className="drive-body">
          {!searching && (
            <div className="drive-tabs">
              <Tabs
                label="드라이브"
                items={places.map((one) => one.text)}
                active={places.find((one) => one.id === place)?.text ?? ''}
                onChange={(text) => go(places.find((one) => one.text === text)?.id ?? 'mine')}
              />
            </div>
          )}
          {error ? (
            <Loading error={error} reload={refresh} />
          ) : !rows ? (
            (!searching || term) && <Loading />
          ) : rows.length ? (
            <Shown
              {...shared}
              items={rows}
              middle={
                searching || place === 'trash'
                  ? {
                      title: searching ? '위치' : '원래 위치',
                      of: (item) => item.parentName ?? '내 드라이브',
                    }
                  : undefined
              }
              restore={!searching && place === 'trash' ? (item) => void restore(item) : undefined}
            />
          ) : searching ? (
            <EmptyState icon={Search} title="검색 결과가 없어요" />
          ) : place === 'trash' ? (
            <EmptyState icon={Trash2} title="휴지통이 비어 있어요" />
          ) : (
            <EmptyState icon={HardDrive} title="파일이 없어요">
              <Button className="drive-wide" onClick={pick}>
                <Upload size={17} aria-hidden />
                올리기
              </Button>
            </EmptyState>
          )}
        </div>
        {place === 'mine' && !searching && <div className="drive-float">{uploadButton}</div>}
        <UploadBox uploads={uploads} />
      </main>
      {dialog?.kind === 'folder' && (
        <NameDialog client={client} folderId={folderId} close={() => open(undefined)} done={refresh} />
      )}
      {dialog?.kind === 'rename' && (
        <NameDialog client={client} item={dialog.item} close={() => open(undefined)} done={refresh} />
      )}
      {dialog?.kind === 'move' && (
        <MoveDialog client={client} item={dialog.item} close={() => open(undefined)} done={refresh} />
      )}
      {dialog?.kind === 'empty' && (
        <EmptyTrashDialog client={client} close={() => open(undefined)} done={refresh} />
      )}
    </>
  )
}

/** Searches after the typing pauses, not at every letter. */
function useDelayed(value: string) {
  const [settled, settle] = useState(value)
  useEffect(() => {
    const timer = window.setTimeout(() => settle(value), value ? 250 : 0)
    return () => window.clearTimeout(timer)
  }, [value])
  return settled
}
