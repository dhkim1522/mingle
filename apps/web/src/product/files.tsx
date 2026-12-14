import type { Schema } from '@mingle/contracts'
import { useEffect, useState } from 'react'
import { Download, Paperclip, X } from 'lucide-react'
import type { Client } from './api'
import './file.css'

type Parent =
  | { parentType: 'approval' | 'contractVersion' | 'message'; parentId: string }
  | { parentType: 'messageDraft'; roomId: string; clientMessageId: string }
type FileItem = Schema['Attachment']
type Props = {
  client: Client
  ids: string[]
  upload?: Parent
  onUploaded?: (file: FileItem) => void
  onRemove?: (id: string) => void
  onBusy?: (active: boolean) => void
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
function fileSize(bytes: number) {
  return bytes < 1024
    ? bytes + ' B'
    : bytes < 1048576
      ? Math.ceil(bytes / 1024) + ' KB'
      : (bytes / 1048576).toFixed(1) + ' MB'
}
export function Files({ client, ids, upload, onUploaded, onRemove, onBusy }: Props) {
  const [rows, setRows] = useState<FileItem[]>([])
  const [active, setActive] = useState(false)
  const [error, report] = useState('')
  const key = ids.join(',')
  useEffect(() => {
    const abort = new AbortController()
    const signal = abort.signal
    setRows([])
    void Promise.all(
      (key ? key.split(',') : []).map((id) => client.request<FileItem>('/attachments/' + id, { signal })),
    )
      .then((values) => {
        if (!signal.aborted) setRows(values)
      })
      .catch((e) => {
        if (!signal.aborted) report(e.message)
      })
    return () => abort.abort()
  }, [client, key])
  async function send(file: File) {
    if (!upload || active) return
    if (file.size > 5242880 || file.size === 0) {
      report(file.size === 0 ? '빈 파일은 첨부할 수 없습니다.' : '파일은 5MB까지 첨부할 수 있습니다.')
      return
    }
    const data = new FormData()
    for (const [k, v] of Object.entries(upload)) data.append(k, v)
    data.append('file', file)
    setActive(true)
    onBusy?.(true)
    report('')
    try {
      const item = await client.request<FileItem>('/attachments', { method: 'POST', body: data })
      if (item.state !== 'clean')
        report(
          item.rejectionCode === 'format'
            ? '파일 형식과 내용을 확인해 주세요.'
            : '안전 여부를 확인하지 못했어요. 다른 파일을 선택해 주세요.',
        )
      else onUploaded?.(item)
    } catch (e) {
      report((e as Error).message)
    } finally {
      setActive(false)
      onBusy?.(false)
    }
  }
  if (!upload && !key) return null
  return (
    <div className="mf-files">
      {rows.map((row) => (
        <span key={row.id}>
          <button
            type="button"
            title={row.name}
            disabled={row.state !== 'clean'}
            onClick={() => downloadFile(client, row).catch((e) => report(e.message))}
          >
            <Download size={16} />
            <b>{row.name}</b>
            <small>{fileSize(row.sizeBytes)}</small>
          </button>
          {onRemove && (
            <button type="button" aria-label={row.name + ' 제거'} onClick={() => onRemove(row.id)}>
              <X size={16} />
            </button>
          )}
        </span>
      ))}
      {upload && (
        <label className="mf-pick">
          <Paperclip size={16} />
          <span>{active ? '파일 확인 중…' : '파일 첨부'}</span>
          <small>PDF · JPG · PNG · TXT · 최대 5MB</small>
          <input
            type="file"
            aria-label="파일 첨부"
            disabled={active}
            accept=".pdf,.jpg,.jpeg,.png,.txt"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0]
              e.currentTarget.value = ''
              if (file) void send(file)
            }}
          />
        </label>
      )}
      {error && <small role="alert">{error}</small>}
    </div>
  )
}
