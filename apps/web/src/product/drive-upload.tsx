import { Button, fileSize, IconButton } from '@mingle/ui'
import { Check, CircleAlert, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ApiError, type Client, isTransient } from './api'
import { errorMessage } from './controls'
import { type DriveItem, lookOf, uploadProblem } from './drive-data'
import { holdPage } from './quiet-update'

type Upload = {
  key: string
  file: File
  folderId?: string
  sent: number
  state: 'waiting' | 'sending' | 'done' | 'failed' | 'refused'
  problem?: string
}

/** Uploads go one after another and continue while another menu is open. */
export function useDriveUploads(client: Client) {
  const [items, setItems] = useState<Upload[]>([])
  const [shown, show] = useState(false)
  const [finished, count] = useState(0)
  const queue = useRef<Upload[]>([])
  const active = useRef<{ key: string; stop: AbortController }>(undefined)
  const patch = (key: string, next: Partial<Upload>) =>
    setItems((all) => all.map((one) => (one.key === key ? { ...one, ...next } : one)))
  const busy = items.some((one) => one.state === 'waiting' || one.state === 'sending')

  /** A closed box opens again: nobody would know that the file is missing. */
  function fail(key: string, state: 'failed' | 'refused', problem: string) {
    patch(key, { state, problem })
    show(true)
  }

  async function send({ key, file, folderId }: Upload, signal: AbortSignal) {
    const problem = await uploadProblem(file)
    if (signal.aborted) return
    if (problem) return fail(key, 'refused', problem)
    const body = new FormData()
    if (folderId) body.append('folderId', folderId)
    body.append('file', file)
    try {
      // The same key on a retry: an upload whose answer was lost is not stored twice.
      const onSent = (bytes: number) => patch(key, { sent: Math.min(bytes, file.size) })
      await client.request<DriveItem>('/drive/files', { method: 'POST', body, key, signal, onSent })
      patch(key, { state: 'done', sent: file.size })
      count((n) => n + 1)
    } catch (error) {
      // It may have been stored before the cancellation arrived. The list shows which.
      if (signal.aborted) return count((n) => n + 1)
      const lost = error instanceof TypeError
      const again = isTransient(error) || (error instanceof ApiError && error.code === 'DRIVE_FULL')
      const gone = error instanceof ApiError && [403, 404].includes(error.status)
      fail(
        key,
        again ? 'failed' : 'refused',
        lost ? '연결이 끊겼어요' : gone ? '이 폴더에 올릴 수 없어요' : errorMessage(error).replace(/\.$/, ''),
      )
    }
  }
  async function run() {
    if (active.current) return
    for (let next = queue.current.shift(); next; next = queue.current.shift()) {
      const stop = new AbortController()
      active.current = { key: next.key, stop }
      patch(next.key, { state: 'sending', sent: 0, problem: undefined })
      await send(next, stop.signal)
      active.current = undefined
    }
  }
  function enqueue(uploads: Upload[]) {
    queue.current.push(...uploads)
    show(true)
    void run()
  }
  // Closing the tab would lose what is still on its way.
  useEffect(() => {
    if (!busy) return
    const ask = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [busy])
  // What could not be stored waits for another try, or at least to be seen.
  const unsettled = items.some((one) => one.state !== 'done')
  useEffect(() => (unsettled ? holdPage() : undefined), [unsettled])
  return {
    items,
    shown,
    busy,
    /** Grows with every stored file, so lists know to read again. */
    finished,
    add(files: File[], folderId?: string) {
      const uploads = files.map(
        (file): Upload => ({ key: crypto.randomUUID(), file, folderId, sent: 0, state: 'waiting' }),
      )
      if (!uploads.length) return
      setItems((all) => [...(busy ? all : all.filter((one) => one.state === 'failed')), ...uploads])
      enqueue(uploads)
    },
    retry(upload: Upload) {
      patch(upload.key, { state: 'waiting', problem: undefined })
      enqueue([upload])
    },
    remove(key: string) {
      queue.current = queue.current.filter((one) => one.key !== key)
      if (active.current?.key === key) active.current.stop.abort()
      setItems((all) => all.filter((one) => one.key !== key))
    },
    /** What is still going on continues. */
    close() {
      show(false)
      if (!busy) setItems([])
    },
  }
}
export type DriveUploads = ReturnType<typeof useDriveUploads>

export function UploadBox({ uploads }: { uploads: DriveUploads }) {
  const { items, shown, busy } = uploads
  if (!shown || !items.length) return null
  const done = items.filter((one) => one.state === 'done').length
  const title = busy
    ? `파일 ${items.length}개 올리는 중`
    : done === items.length
      ? `파일 ${done}개 완료`
      : `파일 ${items.length - done}개 실패`
  return (
    <section className="drive-uploads" aria-label="올리기">
      <header>
        <strong role="status">{title}</strong>
        <IconButton label="닫기" onClick={uploads.close}>
          <X size={18} aria-hidden />
        </IconButton>
      </header>
      <ul>
        {items.map((one) => {
          const { file, state, sent, problem } = one
          const Icon = problem ? CircleAlert : lookOf(file.name).icon
          return (
            <li key={one.key} data-problem={!!problem}>
              <Icon size={18} aria-hidden />
              <span>
                <b>{file.name}</b>
                <small role={problem ? 'alert' : undefined}>
                  {problem ??
                    (state === 'done'
                      ? '올렸어요'
                      : state === 'waiting'
                        ? fileSize(file.size)
                        : `${fileSize(sent)} / ${fileSize(file.size)}`)}
                </small>
              </span>
              {state === 'done' ? (
                <Check size={18} aria-hidden />
              ) : state === 'failed' ? (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`${file.name} 다시 시도`}
                  onClick={() => uploads.retry(one)}
                >
                  다시 시도
                </Button>
              ) : (
                <IconButton
                  label={`${file.name} ${problem ? '지우기' : '올리기 취소'}`}
                  onClick={() => uploads.remove(one.key)}
                >
                  <X size={18} aria-hidden />
                </IconButton>
              )}
              {state === 'sending' && (
                <progress aria-label={file.name} value={sent} max={file.size}>
                  {fileSize(sent)}
                </progress>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
