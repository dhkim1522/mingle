import { modes } from '@mingle/design-tokens'
import { Slider } from '@mingle/ui'
import { Minus, Plus } from 'lucide-react'
import { type CSSProperties, type KeyboardEvent, type PointerEvent, useRef } from 'react'

/** Where the square sits on the logo: the point at its centre, from 0 to 1, and the zoom from 0 to 100. */
export type Placement = { x: number; y: number; zoom: number }
/** The whole logo inside the square, which is how every logo starts. */
export const whole: Placement = { x: 0.5, y: 0.5, zoom: 0 }

// Icons show at 48px or less. 480px stays sharp and even raw pixels fit the 1MB limit.
const largest = 480
const smallest = 128
const step = 4
const arrows: Record<string, [number, number]> = {
  ArrowLeft: [-step, 0],
  ArrowRight: [step, 0],
  ArrowUp: [0, -step],
  ArrowDown: [0, step],
}
const clamp = (value: number) => Math.min(1, Math.max(0, value))

export async function openImage(file: File) {
  const image = new Image()
  image.src = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
  await image.decode()
  return image
}

/** The logo's box in units of the square's side. */
function box({ naturalWidth, naturalHeight }: HTMLImageElement, { x, y, zoom }: Placement) {
  const long = Math.max(naturalWidth, naturalHeight)
  // Even a long, thin logo can grow until its short side is twice the square.
  const most = Math.max(4, (2 * long) / Math.min(naturalWidth, naturalHeight))
  const scale = most ** (zoom / 100) / long
  const width = naturalWidth * scale
  const height = naturalHeight * scale
  return { left: 0.5 - x * width, top: 0.5 - y * height, width, height }
}

/** Draws exactly what the square shows, on the light surface, as a PNG. */
export function drawIcon(image: HTMLImageElement, placement: Placement) {
  const { left, top, width, height } = box(image, placement)
  const side = Math.round(Math.min(largest, Math.max(smallest, image.naturalWidth / width)))
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = side
  const context = canvas.getContext('2d')
  return new Promise<Blob>((resolve, reject) => {
    if (!context) return reject(new Error('canvas'))
    context.fillStyle = modes.light.surface
    context.fillRect(0, 0, side, side)
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, left * side, top * side, width * side, height * side)
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('png'))), 'image/png')
  })
}

/** Moves the image inside a square with a pointer or the arrow keys. */
export function useDrag({
  value,
  place,
  disabled,
  onChange,
}: {
  value: Placement
  place: { width: number; height: number }
  disabled: boolean
  onChange: (value: Placement) => void
}) {
  const square = useRef<HTMLSpanElement>(null)
  const grab = useRef<{ x: number; y: number; from: Placement }>(undefined)
  const move = (dx: number, dy: number, from = value) => {
    const side = square.current?.offsetWidth
    if (!side || disabled) return
    onChange({
      ...value,
      x: clamp(from.x - dx / side / place.width),
      y: clamp(from.y - dy / side / place.height),
    })
  }
  const drop = () => {
    grab.current = undefined
  }
  const stage = {
    onKeyDown(e: KeyboardEvent) {
      const by = arrows[e.key]
      if (!by) return
      e.preventDefault()
      move(...by)
    },
    onPointerDown(e: PointerEvent) {
      if (!e.isPrimary || e.button) return
      e.currentTarget.setPointerCapture(e.pointerId)
      grab.current = { x: e.clientX, y: e.clientY, from: value }
    },
    onPointerMove(e: PointerEvent) {
      if (!grab.current) return
      // Measured from where the drag began, so moves that arrive between two renders all count.
      const { x, y, from } = grab.current
      move(e.clientX - x, e.clientY - y, from)
    },
    onPointerUp: drop,
    onPointerCancel: drop,
  }
  return { square, stage }
}

export function LogoCrop({
  image,
  company,
  value,
  onChange,
  disabled,
}: {
  image: HTMLImageElement
  company: string
  value: Placement
  onChange: (value: Placement) => void
  disabled: boolean
}) {
  const place = box(image, value)
  const { square, stage } = useDrag({ value, place, disabled, onChange })
  const percent = (n: number) => n * 100 + '%'
  const style: CSSProperties = {
    left: percent(place.left),
    top: percent(place.top),
    width: percent(place.width),
    height: percent(place.height),
  }
  const icon = (
    <span className="mg-company-logo">
      <img src={image.src} alt={company + ' 로고'} style={style} />
    </span>
  )
  return (
    <div className="ma-logo-crop">
      <div
        className="ma-logo-stage"
        role="application"
        aria-label="로고 위치. 화살표 키로 옮기기"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys move the logo here.
        tabIndex={0}
        {...stage}
      >
        <span ref={square}>
          <img src={image.src} alt="" style={style} draggable={false} />
        </span>
        <span className="mg-company-logo">
          <img src={image.src} alt="" style={style} draggable={false} />
        </span>
      </div>
      <div className="ma-logo-zoom">
        <Minus size={18} aria-hidden />
        <Slider
          label="로고 확대"
          value={value.zoom}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, zoom: e.currentTarget.valueAsNumber })}
        />
        <Plus size={18} aria-hidden />
      </div>
      <div className="ma-logo-shells">
        {(['PC', '모바일'] as const).map((device) => (
          <figure key={device} data-device={device === 'PC' ? 'pc' : 'mobile'}>
            <figcaption>{device}</figcaption>
            <div>
              {icon}
              <b>{company}</b>
            </div>
          </figure>
        ))}
      </div>
    </div>
  )
}
