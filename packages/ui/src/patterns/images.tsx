import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { type CSSProperties, useRef } from 'react'
import { Button, IconButton } from '../primitives'
import './images.css'

export interface MessageImage {
  id: string
  name: string
  /** 아직 불러오지 않았으면 비워 둔다. */
  src?: string
  width?: number
  height?: number
  failed?: boolean
}

/** 대화 속 이미지. 한 장은 비율을 지키고, 여러 장은 두 칸 묶음으로 모은다. */
export function MessageImages({
  images,
  onOpen,
  onRetry,
}: {
  images: MessageImage[]
  onOpen: (id: string) => void
  onRetry: (id: string) => void
}) {
  const album = images.length > 1
  return (
    <div className="mg-images" data-album={album || undefined}>
      {images.map(({ id, name, src, width = 320, height = 200, failed }) => {
        const size = { '--w': width, '--h': height } as CSSProperties
        return failed ? (
          <div key={id} className="mg-image" style={size}>
            {!album && <span>이미지를 불러오지 못했어요</span>}
            <Button
              size="sm"
              variant="secondary"
              aria-label={`${name} 다시 시도`}
              onClick={() => onRetry(id)}
            >
              다시 시도
            </Button>
          </div>
        ) : (
          <button
            key={id}
            type="button"
            className="mg-image"
            style={size}
            aria-label={`${name} 크게 보기`}
            aria-busy={!src || undefined}
            disabled={!src}
            onClick={() => onOpen(id)}
          >
            {src ? <img src={src} alt="" /> : <span className="mg-image-wait" />}
          </button>
        )
      })}
    </div>
  )
}

export function ImageViewer({
  name,
  src,
  failed,
  position,
  onClose,
  onDownload,
  onRetry,
  onPrevious,
  onNext,
}: {
  name: string
  src?: string
  failed?: string
  /** 여러 장일 때 "1 / 3" */
  position?: string
  onClose: () => void
  /** 원본을 받은 뒤에만 넘긴다. */
  onDownload?: () => void
  onRetry: () => void
  onPrevious?: () => void
  onNext?: () => void
}) {
  const opener = useRef<HTMLElement | null>(null)
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Content
          className="mg-viewer"
          data-mode="dark"
          aria-describedby={undefined}
          onOpenAutoFocus={() => {
            opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            if (opener.current?.isConnected) opener.current.focus({ preventScroll: true })
          }}
          onInteractOutside={(e) => {
            if (e.target instanceof Element && e.target.closest('.mg-toaster')) e.preventDefault()
          }}
          onClick={(e) => {
            // 그림 바깥을 누르면 닫는다. 키보드는 Esc와 닫기 버튼을 쓴다.
            if (e.target instanceof Element && e.target.matches('.mg-viewer-stage, .mg-viewer-picture'))
              onClose()
          }}
          onKeyDown={(e) => {
            const move = e.key === 'ArrowLeft' ? onPrevious : e.key === 'ArrowRight' ? onNext : undefined
            if (!move) return
            e.preventDefault()
            move()
          }}
        >
          <header>
            <Dialog.Title title={name}>{name}</Dialog.Title>
            {position && <span role="status">{position}</span>}
            <IconButton label="내려받기" disabled={!onDownload} onClick={onDownload}>
              <Download size={20} />
            </IconButton>
            <IconButton label="닫기" onClick={onClose}>
              <X size={20} />
            </IconButton>
          </header>
          <div className="mg-viewer-stage">
            {onPrevious && (
              <IconButton label="이전 이미지" onClick={onPrevious}>
                <ChevronLeft size={22} />
              </IconButton>
            )}
            <div className="mg-viewer-picture">
              {failed ? (
                <div role="alert">
                  {failed}
                  <Button size="sm" variant="secondary" onClick={onRetry}>
                    다시 시도
                  </Button>
                </div>
              ) : src ? (
                <img src={src} alt={name} />
              ) : (
                <span className="mg-viewer-wait" role="status" aria-label="이미지 불러오는 중" />
              )}
            </div>
            {onNext && (
              <IconButton label="다음 이미지" onClick={onNext}>
                <ChevronRight size={22} />
              </IconButton>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
