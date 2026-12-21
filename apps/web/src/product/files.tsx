import type { Schema } from '@mingle/contracts'
import { AttachmentRow, FilePicker } from '@mingle/ui'
import { Download, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ApiError, type Client } from './api'
import { errorMessage } from './controls'
import './file.css'

export type Parent =
  | { parentType: 'approval' | 'contractVersion' | 'message'; parentId: string }
  | { parentType: 'messageDraft'; roomId: string; clientMessageId: string }
export const documentAttachmentAccept = '.pdf,.jpg,.jpeg,.png,.txt'
export const documentAttachmentHint = 'PDF · JPG · PNG · TXT · 파일당 최대 5MB'
type FileItem = Schema['Attachment']
type Props = {
  client: Client
  ids: string[]
  upload?: Parent
  onUploaded?: (file: FileItem) => void
  onRemove?: (id: string) => void
  onBusy?: (active: boolean) => void
  compact?: boolean
  block?: boolean
}
export async function downloadFile(client: Client, file: FileItem, scope?: string) {
  const bytes = await client.request<Blob>(
    (scope ? '/platform' : '') + '/attachments/' + file.id + '/content',
    { scope },
  )
  const url = URL.createObjectURL(bytes)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 30000)
}
/** 올리지 못한 까닭. 까닭마다 다른 안내가 필요한 화면에서 쓴다. */
export type UploadFailure = 'network' | 'server' | 'size' | 'permission' | 'rejected' | 'other'
function uploadFailure(e: unknown): UploadFailure {
  // 요청이 서버에 닿지 못하면 fetch가 TypeError를 낸다.
  if (e instanceof TypeError) return 'network'
  if (!(e instanceof ApiError)) return 'other'
  if (e.status === 413) return 'size'
  // 로그인 확인 값이 맞지 않는 403은 권한 문제가 아니다.
  if (e.code === 'CSRF') return 'other'
  if (e.status === 403 || e.status === 404) return 'permission'
  return e.status >= 500 ? 'server' : 'other'
}
/** 내 PC 첨부와 같은 크기 제한·서버 검사를 거쳐 올린다. 실패하면 안내 문구를 돌려준다. */
export async function uploadAttachment(
  client: Client,
  parent: Parent,
  file: File,
): Promise<
  { item: FileItem; error?: undefined } | { item?: undefined; error: string; failure: UploadFailure }
> {
  if (file.size > 5242880 || file.size === 0)
    return file.size === 0
      ? { error: '빈 파일은 첨부할 수 없습니다.', failure: 'other' }
      : { error: '파일은 5MB까지 첨부할 수 있습니다.', failure: 'size' }
  const data = new FormData()
  for (const [k, v] of Object.entries(parent)) data.append(k, v)
  data.append('file', file)
  try {
    const item = await client.request<FileItem>('/attachments', { method: 'POST', body: data })
    if (item.state !== 'clean')
      return {
        error:
          item.rejectionCode === 'format'
            ? '파일 형식과 내용을 확인해 주세요.'
            : '안전 여부를 확인하지 못했어요. 다른 파일을 선택해 주세요.',
        failure: 'rejected',
      }
    return { item }
  } catch (e) {
    return { error: errorMessage(e), failure: uploadFailure(e) }
  }
}
export function fileSize(bytes: number) {
  return bytes < 1024
    ? bytes + ' B'
    : bytes < 1048576
      ? Math.ceil(bytes / 1024) + ' KB'
      : (bytes / 1048576).toFixed(1) + ' MB'
}
function Attachment({
  client,
  id,
  index,
  onRemove,
  block,
}: {
  client: Client
  id: string
  index: number
  onRemove?: Props['onRemove']
  block: boolean
}) {
  const [row, setRow] = useState<FileItem>()
  const [error, report] = useState('')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    report('')
    void client
      .request<FileItem>('/attachments/' + id, { signal })
      .then((item) => {
        if (!signal.aborted) setRow(item)
      })
      .catch(() => {
        if (!signal.aborted) report(`첨부파일 ${index + 1}을 불러오지 못했어요.`)
      })
    return () => controller.abort()
  }, [client, id, index, attempt])
  useEffect(() => {
    if (!error) return
    const reload = () => retry((n) => n + 1)
    window.addEventListener('online', reload)
    return () => window.removeEventListener('online', reload)
  }, [error])
  const download = () => {
    if (!row) return
    report('')
    void downloadFile(client, row).catch((e) => report(errorMessage(e)))
  }
  if (block && row)
    return (
      <div className="mg-attachment-list">
        <AttachmentRow
          name={row.name}
          sizeBytes={row.sizeBytes}
          disabled={row.state !== 'clean'}
          onDownload={download}
          onRemove={onRemove ? () => onRemove(id) : undefined}
        />
        {error && <small role="alert">{error}</small>}
      </div>
    )
  return (
    <span>
      {row && (
        <button type="button" title={row.name} disabled={row.state !== 'clean'} onClick={download}>
          <Download size={16} />
          <b>{row.name}</b>
          <small>{fileSize(row.sizeBytes)}</small>
        </button>
      )}
      {error && <small role="alert">{error}</small>}
      {error && !row && (
        <button type="button" onClick={() => retry((n) => n + 1)}>
          다시 불러오기
        </button>
      )}
      {onRemove && (
        <button
          type="button"
          aria-label={(row?.name ?? `첨부파일 ${index + 1}`) + ' 제거'}
          onClick={() => onRemove(id)}
        >
          <X size={16} />
        </button>
      )}
    </span>
  )
}
export function Files({
  client,
  ids,
  upload,
  onUploaded,
  onRemove,
  onBusy,
  compact,
  block = !!upload && !compact,
}: Props) {
  const [active, setActive] = useState(false)
  const [error, report] = useState('')
  async function send(file: File) {
    if (!upload || active) return
    if (file.size > 5242880 || file.size === 0) {
      report(file.size === 0 ? '빈 파일은 첨부할 수 없습니다.' : '파일은 5MB까지 첨부할 수 있습니다.')
      return
    }
    setActive(true)
    onBusy?.(true)
    report('')
    try {
      const result = await uploadAttachment(client, upload, file)
      if (result.error !== undefined) report(result.error)
      else onUploaded?.(result.item)
    } finally {
      setActive(false)
      onBusy?.(false)
    }
  }
  if (!upload && !ids.length) return null
  return (
    <div className={block ? 'mg-attachment-list' : 'mf-files'}>
      {upload && (
        <FilePicker
          accept={documentAttachmentAccept}
          hint={documentAttachmentHint}
          busy={active}
          compact={compact}
          onFiles={([file]) => {
            if (file) void send(file)
          }}
        />
      )}
      {ids.map((id, index) => (
        <Attachment key={id} id={id} index={index} client={client} onRemove={onRemove} block={block} />
      ))}
      {error && <small role="alert">{error}</small>}
    </div>
  )
}
