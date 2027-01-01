import { Download, FileText, Paperclip, X } from 'lucide-react'
import { useId, useState } from 'react'
import { IconButton } from './primitives'

type FilePickerProps = {
  accept?: string
  describedBy?: string
  hint?: string
  invalid?: boolean
  disabled?: boolean
  multiple?: boolean
  compact?: boolean
  busy?: boolean
  /** The screen around it takes the dropped files itself and says when they are over it. */
  over?: boolean
  onFiles: (files: File[]) => void
}

export function FilePicker({
  accept,
  describedBy,
  hint,
  invalid,
  disabled,
  multiple,
  compact,
  busy,
  over,
  onFiles,
}: FilePickerProps) {
  const [inside, setDragging] = useState(false)
  const dragging = over ?? inside
  const hintId = useId()
  const label = busy ? '파일 확인 중…' : '파일 첨부'
  const blocked = disabled || busy
  return (
    <div className="mg-file-field" data-compact={compact || undefined}>
      <label
        className="mg-file-picker"
        data-compact={compact || undefined}
        data-dragging={!compact && !blocked && dragging ? '' : undefined}
        data-invalid={invalid || undefined}
        data-disabled={blocked || undefined}
        onDragOver={(event) => {
          if (compact || over !== undefined || !event.dataTransfer.types.includes('Files')) return
          event.preventDefault()
          event.dataTransfer.dropEffect = blocked ? 'none' : 'copy'
          if (!blocked) setDragging(true)
        }}
        onDragLeave={(event) => {
          if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)))
            setDragging(false)
        }}
        onDrop={(event) => {
          if (compact || over !== undefined || !event.dataTransfer.types.includes('Files')) return
          event.preventDefault()
          setDragging(false)
          if (blocked) return
          const files = Array.from(event.dataTransfer.files)
          if (files.length) onFiles(multiple ? files : files.slice(0, 1))
        }}
      >
        <Paperclip size={17} aria-hidden />
        {!compact && (
          <span className="mg-file-picker-copy">
            <strong>{label}</strong>
            {dragging && !blocked ? (
              <small>여기에 파일을 놓아 주세요.</small>
            ) : (
              <>
                <small className="mg-file-picker-pc">파일을 끌어 놓거나 눌러서 선택해 주세요.</small>
                <small className="mg-file-picker-mobile">눌러서 파일을 선택해 주세요.</small>
              </>
            )}
          </span>
        )}
        <input
          type="file"
          aria-label={label}
          aria-describedby={[hint ? hintId : undefined, describedBy].filter(Boolean).join(' ') || undefined}
          aria-invalid={invalid || undefined}
          accept={accept}
          disabled={blocked}
          multiple={multiple}
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? [])
            event.currentTarget.value = ''
            if (files.length) onFiles(files)
          }}
        />
      </label>
      {hint && (
        <small id={hintId} hidden={compact} className="mg-file-hint">
          {hint}
        </small>
      )}
    </div>
  )
}

/** 88KB, 3.4MB, 38GB. One decimal while it still tells sizes apart. */
export function fileSize(bytes: number) {
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1023.95 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  const shown = unit === 0 ? Math.ceil(value) : value < 10 ? Math.round(value * 10) / 10 : Math.round(value)
  return shown + units[unit]
}

export function AttachmentRow({
  name,
  sizeBytes,
  onDownload,
  onRemove,
  disabled,
  problem,
}: {
  name: string
  sizeBytes: number
  onDownload?: () => void
  onRemove?: () => void
  disabled?: boolean
  /** 첨부하지 못한 이유. 크기 자리에 보여 준다. */
  problem?: string
}) {
  const content = (
    <>
      {onDownload ? <Download size={16} aria-hidden /> : <FileText size={16} aria-hidden />}
      <b title={name}>{name}</b>
      {problem ? <small role="alert">{problem}</small> : <small>{fileSize(sizeBytes)}</small>}
    </>
  )
  return (
    <div className="mg-attachment-row">
      {onDownload ? (
        <button type="button" className="mg-attachment-file" disabled={disabled} onClick={onDownload}>
          {content}
        </button>
      ) : (
        <span className="mg-attachment-file">{content}</span>
      )}
      {onRemove && (
        <IconButton label={`${name} 제거`} onClick={onRemove}>
          <X size={16} />
        </IconButton>
      )}
    </div>
  )
}
