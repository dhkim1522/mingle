import type { Schema } from '@mingle/contracts'
import { toast } from '@mingle/ui'
import { ImageViewer, MessageImages } from '@mingle/ui/patterns/images'
import { MessageBubble, type MessageBubbleProps } from '@mingle/ui/patterns/work'
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import type { Client } from './api'
import { errorMessage } from './controls'
import { saveFile } from './device'
import { Files } from './files'

type FileItem = Schema['Attachment']
type Picture = { src: string; width: number; height: number }
type Store = {
  files: Map<string, FileItem>
  pictures: Map<string, Picture>
  loading: Map<string, Promise<Picture>>
  /** 이름만 이미지이고 그림으로 열 수 없는 파일. 다른 파일처럼 내려받게 한다. */
  unreadable: Set<string>
}
// 보내는 중 → 보낸 메시지로 바뀌거나 대화방을 다시 열 때 그림이 깜빡이지 않게 축소본만 기억한다.
// 로그인·회사마다 새로 만드는 client에 묶여 있어 로그아웃하거나 회사를 바꾸면 함께 사라진다.
const stores = new WeakMap<Client, Store>()
const KEEP = 80
function storeOf(client: Client) {
  let store = stores.get(client)
  if (!store) {
    store = { files: new Map(), pictures: new Map(), loading: new Map(), unreadable: new Set() }
    stores.set(client, store)
  }
  return store
}

const imageType = (name: string) =>
  /\.png$/i.test(name) ? 'image/png' : /\.jpe?g$/i.test(name) ? 'image/jpeg' : undefined
const isImage = (file: FileItem) => file.state === 'clean' && !!imageType(file.name)

async function original(client: Client, file: FileItem, signal?: AbortSignal) {
  const bytes = await client.request<Blob>(`/attachments/${file.id}/content`, { signal })
  return new Blob([bytes], { type: imageType(file.name) })
}
// 보안 정책(img-src)이 data:만 허용하므로 blob: 주소를 쓰지 않는다.
function dataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}
// 작은 파일이라도 화소가 지나치게 많으면 여는 사람의 기기가 멈출 수 있어 그리지 않는다.
const maxPixels = 40000000
class Unreadable extends Error {}
async function shrink(blob: Blob): Promise<Picture> {
  // 브라우저는 이름과 관계없이 내용대로 열므로 PNG인지도 내용으로 확인한다.
  const head = new DataView(await blob.slice(0, 24).arrayBuffer())
  if (head.byteLength < 24) throw new Unreadable()
  if (head.getUint32(0) === 0x89504e47 && head.getUint32(16) * head.getUint32(20) > maxPixels)
    throw new Unreadable()
  const image = await createImageBitmap(blob).catch(() => {
    throw new Unreadable()
  })
  try {
    const { width, height } = image
    const long = Math.max(width, height)
    // 묶음 칸은 짧은 변을 채우므로 긴 화면 캡처도 짧은 변이 흐려지지 않게 남긴다.
    const ratio = Math.min(1, Math.max(640 / long, 320 / Math.min(width, height)), 4096 / long)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * ratio))
    canvas.height = Math.max(1, Math.round(height * ratio))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('canvas')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    return { src: canvas.toDataURL('image/webp', 0.9), width, height }
  } finally {
    image.close()
  }
}
function loadPicture(client: Client, file: FileItem) {
  const { pictures, loading, unreadable } = storeOf(client)
  const known = pictures.get(file.id)
  if (known) return Promise.resolve(known)
  let task = loading.get(file.id)
  if (!task) {
    task = original(client, file)
      .then(shrink)
      .then((picture) => {
        pictures.set(file.id, picture)
        for (const id of pictures.keys()) {
          if (pictures.size <= KEEP) break
          pictures.delete(id)
        }
        return picture
      })
      .catch((e) => {
        if (e instanceof Unreadable) unreadable.add(file.id)
        throw e
      })
      .finally(() => loading.delete(file.id))
    loading.set(file.id, task)
  }
  return task
}

function Viewer({
  client,
  files,
  start,
  close,
}: {
  client: Client
  files: FileItem[]
  start: string
  close: () => void
}) {
  const [index, move] = useState(() =>
    Math.max(
      0,
      files.findIndex((file) => file.id === start),
    ),
  )
  const file = files[index]
  const [attempt, retry] = useState(0)
  const [full, setFull] = useState<{ id: string; blob?: Blob; src?: string; error?: string }>()
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setFull(undefined)
    // 열 때마다 원본을 다시 요청해 서버가 볼 수 있는지 확인한다.
    void original(client, file, signal)
      .then(async (blob) => {
        const src = await dataUrl(blob)
        if (!signal.aborted) setFull({ id: file.id, blob, src })
      })
      .catch((e) => {
        if (!signal.aborted) setFull({ id: file.id, error: errorMessage(e) })
      })
    return () => controller.abort()
  }, [client, file, attempt])
  const shown = full?.id === file.id ? full : undefined
  const blob = shown?.blob
  const step = (by: number) => () => move((index + by + files.length) % files.length)
  const many = files.length > 1
  return (
    <ImageViewer
      name={file.name}
      src={shown?.src ?? storeOf(client).pictures.get(file.id)?.src}
      failed={shown?.error}
      position={many ? `${index + 1} / ${files.length}` : undefined}
      onClose={close}
      onDownload={blob && (() => void saveFile(blob, file.name).catch((e) => toast.error(errorMessage(e))))}
      onRetry={() => retry((n) => n + 1)}
      onPrevious={many ? step(-1) : undefined}
      onNext={many ? step(1) : undefined}
    />
  )
}

/** 첨부가 있을 수 있는 메시지. 이미지는 그림으로, 다른 파일은 파일로 말풍선 아래에 보여 준다. */
export function AttachedMessage({
  client,
  ids = [],
  automatic,
  quote,
  children,
  onResize,
  ...bubble
}: Omit<MessageBubbleProps, 'media'> & {
  client: Client
  ids?: string[]
  /** 글 없이 보내 본문이 ‘첨부파일 N개’로 채워진 메시지 */
  automatic: boolean
  quote?: ReactNode
  /** 그림 크기를 알게 되어 메시지 높이가 바뀐 직후 부른다. */
  onResize: () => void
}) {
  const store = storeOf(client)
  const [changes, refresh] = useReducer((n: number) => n + 1, 0)
  const [unknown, setUnknown] = useState<ReadonlySet<string>>(new Set())
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set())
  const [open, setOpen] = useState<string>()
  const [near, setNear] = useState(false)
  const media = useRef<HTMLDivElement>(null)
  // 기억하는 장수를 넘겨 저장소에서 빠져도 이미 보여 준 그림은 그대로 둔다.
  const kept = useRef(new Map<string, Picture>())
  const pictureOf = (id: string) => store.pictures.get(id) ?? kept.current.get(id)

  const images = ids.flatMap((id) => {
    const file = store.files.get(id)
    return file && isImage(file) && !store.unreadable.has(id) ? [file] : []
  })
  const rest = ids.filter((id) => !images.some((file) => file.id === id))
  // 파일 종류를 알기 전에는 글 없이 보낸 메시지만 그림 자리를 먼저 잡아 둔다.
  const waiting = automatic ? rest.filter((id) => !store.files.has(id) && !unknown.has(id)) : []
  const silent = automatic
  const pictured = images.length + waiting.length > 0

  const onFile = useCallback(
    (id: string, file?: FileItem) => {
      if (file) store.files.set(id, file)
      setUnknown((old) => {
        if (old.has(id) === !file) return old
        const next = new Set(old)
        if (file) next.delete(id)
        else next.add(id)
        return next
      })
      refresh()
    },
    [store],
  )
  // 화면에 가까워진 그림만 불러온다.
  useEffect(() => {
    const node = media.current
    if (!pictured || near || !node) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setNear(true)
      },
      { root: node.closest('.msw-history'), rootMargin: '600px 0px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [pictured, near])
  const load = useCallback(
    (file: FileItem) => {
      setFailed((old) => (old.has(file.id) ? new Set([...old].filter((id) => id !== file.id)) : old))
      void loadPicture(client, file).then(
        (picture) => {
          kept.current.set(file.id, picture)
          refresh()
        },
        () => {
          // 그림으로 열 수 없는 파일은 파일 줄로 바뀌어 메시지 높이가 달라진다.
          if (store.unreadable.has(file.id)) refresh()
          else setFailed((old) => new Set(old).add(file.id))
        },
      )
    },
    [client, store],
  )
  const wanted = images.map((file) => file.id).join()
  useEffect(() => {
    if (!near) return
    for (const id of wanted.split(',')) {
      const file = store.files.get(id)
      if (file && !kept.current.has(id)) load(file)
    }
  }, [near, wanted, store, load])
  useEffect(() => {
    if (!failed.size) return
    const again = () => {
      for (const id of failed) {
        const file = store.files.get(id)
        if (file) load(file)
      }
    }
    window.addEventListener('online', again)
    return () => window.removeEventListener('online', again)
  }, [failed, store, load])

  // 파일 정보나 그림 크기가 들어올 때마다 메시지 높이가 달라질 수 있다.
  const resized = useRef(onResize)
  useLayoutEffect(() => {
    resized.current = onResize
  })
  useLayoutEffect(() => {
    if (changes) resized.current()
  }, [changes])

  return (
    <>
      <MessageBubble
        {...bubble}
        media={
          <>
            {pictured && (
              <div ref={media} className="msw-images">
                <MessageImages
                  images={[
                    ...images.map(({ id, name }) => ({
                      id,
                      name,
                      ...pictureOf(id),
                      failed: failed.has(id),
                    })),
                    ...waiting.map((id) => ({ id, name: '첨부파일' })),
                  ]}
                  onOpen={setOpen}
                  onRetry={(id) => {
                    const file = store.files.get(id)
                    if (file) load(file)
                  }}
                />
              </div>
            )}
            {rest.length > 0 && <Files client={client} ids={rest} onFile={onFile} />}
          </>
        }
      >
        {silent ? (
          quote
        ) : (
          <>
            {quote}
            {children}
          </>
        )}
      </MessageBubble>
      {open && images.length ? (
        <Viewer client={client} files={images} start={open} close={() => setOpen(undefined)} />
      ) : null}
    </>
  )
}
