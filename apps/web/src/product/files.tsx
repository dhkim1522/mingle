import type { Schema } from '@mingle/contracts'
import { AttachmentRow, FilePicker } from '@mingle/ui'
import { Download, FileText, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { findProgram } from '../../../server/src/executable'
import type { Client } from './api'
import { errorMessage } from './controls'
import { saveFile } from './device'
import './file.css'

export type Parent =
  | { parentType: 'approval' | 'contractVersion' | 'message'; parentId: string }
  | { parentType: 'messageDraft'; roomId: string; clientMessageId: string }
export const attachmentLimit = 20 * 1024 * 1024
export const attachmentHint = '파일당 최대 20MB'
/** 올리기 전에 알 수 있는 첨부 불가 이유. 첨부할 수 있으면 빈 문자열이다. */
export async function attachmentProblem(file: File) {
  if (file.size === 0) return '빈 파일은 첨부할 수 없어요'
  if (file.size > attachmentLimit) return '20MB까지 첨부할 수 있어요'
  const read = async (start: number, end: number) =>
    new Uint8Array(await file.slice(start, end).arrayBuffer())
  // 읽지 못한 파일은 올릴 때 서버가 같은 기준으로 다시 확인한다.
  const found = await findProgram(file.name, file.size, read).catch(() => undefined)
  if (found === 'zip') return '압축 안에 실행 파일이 있어요'
  return found ? '실행 파일은 첨부할 수 없어요' : ''
}
export type RefusedFile = { key: string; name: string; sizeBytes: number; problem: string }
/** 고른 파일을 첨부할 수 있는 것과 없는 것으로 나눈다. 없는 것도 이유와 함께 목록에 남긴다. */
export async function sortPicked(
  picked: File[],
  problemOf: (file: File) => Promise<string> = attachmentProblem,
) {
  const valid: File[] = []
  const refused: RefusedFile[] = []
  for (const file of picked) {
    const problem = await problemOf(file)
    if (problem) refused.push({ key: crypto.randomUUID(), name: file.name, sizeBytes: file.size, problem })
    else valid.push(file)
  }
  return { valid, refused }
}
function Remove({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={name + ' 제거'} onClick={onClick}>
      <X size={16} />
    </button>
  )
}
export function RefusedFiles({
  files,
  onRemove,
  compact,
}: {
  files: RefusedFile[]
  onRemove: (key: string) => void
  compact?: boolean
}) {
  return files.map(({ key, name, sizeBytes, problem }) =>
    compact ? (
      <span key={key} className="mf-refused">
        <FileText size={16} aria-hidden />
        <b title={name}>{name}</b>
        <small role="alert">{problem}</small>
        <Remove name={name} onClick={() => onRemove(key)} />
      </span>
    ) : (
      <AttachmentRow
        key={key}
        name={name}
        sizeBytes={sizeBytes}
        problem={problem}
        onRemove={() => onRemove(key)}
      />
    ),
  )
}
type FileItem = Schema['Attachment']
type Props = {
  client: Client
  ids: string[]
  upload?: Parent
  onUploaded?: (file: FileItem) => void
  onRemove?: (id: string) => void
  onBusy?: (active: boolean) => void
  /** 첨부하지 못한 파일을 다른 곳에 보여 줄 때 쓴다. 없으면 이 목록에 보여 준다. */
  onRefused?: (files: RefusedFile[]) => void
  /** 파일 정보를 알게 되면 부른다. 불러오지 못하면 file 없이 부른다. */
  onFile?: (id: string, file?: FileItem) => void
  compact?: boolean
  block?: boolean
}
export async function downloadFile(client: Client, file: FileItem, scope?: string) {
  const bytes = await client.request<Blob>(
    (scope ? '/platform' : '') + '/attachments/' + file.id + '/content',
    { scope },
  )
  await saveFile(bytes, file.name)
}
/** 내 PC 첨부와 같은 크기 제한·서버 검사를 거쳐 올린다. 실패하면 안내 문구를 돌려준다. */
export async function uploadAttachment(
  client: Client,
  parent: Parent,
  file: File,
): Promise<{ item: FileItem; error?: undefined } | { item?: undefined; error: string }> {
  const problem = await attachmentProblem(file)
  if (problem) return { error: problem + '.' }
  const data = new FormData()
  for (const [k, v] of Object.entries(parent)) data.append(k, v)
  data.append('file', file)
  try {
    const item = await client.request<FileItem>('/attachments', { method: 'POST', body: data })
    if (item.state !== 'clean') return { error: '안전 여부를 확인하지 못했어요. 다른 파일을 선택해 주세요.' }
    return { item }
  } catch (e) {
    return { error: errorMessage(e) }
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
  onFile,
  block,
}: {
  client: Client
  id: string
  index: number
  onRemove?: Props['onRemove']
  onFile?: Props['onFile']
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
        if (signal.aborted) return
        setRow(item)
        onFile?.(id, item)
      })
      .catch(() => {
        if (signal.aborted) return
        report(`첨부파일 ${index + 1}을 불러오지 못했어요.`)
        onFile?.(id)
      })
    return () => controller.abort()
  }, [client, id, index, attempt, onFile])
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
  if (!row && !error && !onRemove) return null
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
          다시 시도
        </button>
      )}
      {onRemove && <Remove name={row?.name ?? `첨부파일 ${index + 1}`} onClick={() => onRemove(id)} />}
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
  onRefused,
  onFile,
  compact,
  block = !!upload && !compact,
}: Props) {
  const [active, setActive] = useState(false)
  const [error, report] = useState('')
  const [refused, setRefused] = useState<RefusedFile[]>([])
  async function send(file: File) {
    if (!upload || active) return
    setActive(true)
    onBusy?.(true)
    report('')
    try {
      const picked = await sortPicked([file])
      if (picked.refused.length) {
        if (onRefused) onRefused(picked.refused)
        else setRefused((old) => [...old, ...picked.refused])
        return
      }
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
          hint={attachmentHint}
          busy={active}
          compact={compact}
          onFiles={([file]) => {
            if (file) void send(file)
          }}
        />
      )}
      {ids.map((id, index) => (
        <Attachment
          key={id}
          id={id}
          index={index}
          client={client}
          onRemove={onRemove}
          onFile={onFile}
          block={block}
        />
      ))}
      {upload && (
        <RefusedFiles
          files={refused}
          compact={!block}
          onRemove={(key) => setRefused((old) => old.filter((f) => f.key !== key))}
        />
      )}
      {error && <small role="alert">{error}</small>}
    </div>
  )
}
