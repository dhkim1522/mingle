import { modes } from '@mingle/design-tokens'
import { Slider } from '@mingle/ui'
import { Minus, Plus } from 'lucide-react'
import { type Placement, useDrag } from './logo-crop'

// Avatars show at 96px or less, and the server keeps 320px.
const side = 480
const most = 4

/** The photo's box in units of the circle's width. The photo always fills the circle. */
function box({ naturalWidth, naturalHeight }: HTMLImageElement, { zoom }: Placement) {
  const scale = most ** (zoom / 100) / Math.min(naturalWidth, naturalHeight)
  return { width: naturalWidth * scale, height: naturalHeight * scale }
}
function within(size: number, at: number) {
  const edge = 0.5 / size
  return Math.min(1 - edge, Math.max(edge, at))
}
/** The nearest placement that leaves no part of the circle empty. */
function filled(image: HTMLImageElement, value: Placement): Placement {
  const { width, height } = box(image, value)
  return { ...value, x: within(width, value.x), y: within(height, value.y) }
}

/** Draws what the circle shows as a small JPEG, on the light surface where the picture is transparent. */
export function drawPhoto(image: HTMLImageElement, placement: Placement) {
  const { width, height } = box(image, placement)
  const { x, y } = filled(image, placement)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = side
  const context = canvas.getContext('2d')
  return new Promise<Blob>((resolve, reject) => {
    if (!context) return reject(new Error('canvas'))
    context.fillStyle = modes.light.surface
    context.fillRect(0, 0, side, side)
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, (0.5 - x * width) * side, (0.5 - y * height) * side, width * side, height * side)
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('jpeg'))), 'image/jpeg', 0.9)
  })
}

export function PhotoCrop({
  image,
  value,
  onChange,
  disabled,
}: {
  image: HTMLImageElement
  value: Placement
  onChange: (value: Placement) => void
  disabled: boolean
}) {
  const place = box(image, value)
  const { x, y } = filled(image, value)
  const { square, stage } = useDrag({
    value: { ...value, x, y },
    place,
    disabled,
    onChange: (next) => onChange(filled(image, next)),
  })
  const percent = (n: number) => n * 100 + '%'
  return (
    <div className="msw-photo-crop">
      <div
        className="msw-photo-stage"
        role="application"
        aria-label="사진 위치. 화살표 키로 옮기기"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys move the photo here.
        tabIndex={0}
        {...stage}
      >
        <span ref={square}>
          <img
            src={image.src}
            alt=""
            draggable={false}
            style={{
              left: percent(0.5 - x * place.width),
              top: percent(0.5 - y * place.height),
              width: percent(place.width),
              height: percent(place.height),
            }}
          />
        </span>
      </div>
      <div className="msw-photo-zoom">
        <Minus size={18} aria-hidden />
        <Slider
          label="사진 확대"
          value={value.zoom}
          disabled={disabled}
          onChange={(e) => onChange(filled(image, { ...value, x, y, zoom: e.currentTarget.valueAsNumber }))}
        />
        <Plus size={18} aria-hidden />
      </div>
    </div>
  )
}
