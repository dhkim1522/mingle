import { Button } from '@mingle/ui'
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Circle,
  Download,
  Pencil,
  Redo2,
  RotateCw,
  Slash,
  Square,
  Type,
  Undo2,
  X,
} from 'lucide-react'
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { saveFile } from './device'
import { maxFileBytes } from '../../../server/src/limits'
import './capture.css'

/** 화면 좌표(CSS px) 기준 사각형 */
type Rect = { x: number; y: number; w: number; h: number }
type Point = [number, number]
type Tool = 'mosaic' | 'shape' | 'text' | 'pen'
type Shape = 'rect' | 'line' | 'arrow' | 'ellipse'
type Mode = 'blur' | 'pixel'
/** angle은 틀 가운데를 중심으로 돌린 각도(라디안)다. */
type Mark = { angle?: number } & (
  | ({ type: 'mosaic'; mode: Mode } & Rect)
  | ({ type: 'rect' | 'ellipse'; color: string; width: number } & Rect)
  | { type: 'line' | 'arrow'; color: string; width: number; from: Point; to: Point }
  | { type: 'pen'; color: string; width: number; points: Point[] }
  | { type: 'text'; color: string; size: number; x: number; y: number; text: string }
)
type Snapshot = { sel: Rect | null; marks: Mark[] }
/** id는 끌기를 시작한 손가락·마우스다. 다른 손가락의 이동·떼기는 받지 않는다. last는 끄는 동안의 마지막 영역이나 그리던 표시다. */
type Drag = { id: number } & (
  | { kind: 'select'; from: Point; previous: Rect | null; last: Rect }
  | { kind: 'move'; from: Point; sel: Rect; last: Rect }
  | { kind: 'resize'; from: Point; sel: Rect; last: Rect; handle: string }
  | { kind: 'draw'; from: Point; last: Mark }
  /** 그린 표시를 옮기거나(grip 없음) 손잡이로 크기·각도를 바꾼다. */
  | { kind: 'mark'; from: Point; index: number; mark: Mark; grip?: string; next?: Mark[] }
)

export const captureColors = [
  ['#D94763', '빨강'],
  ['#222540', '검정'],
  ['#FFFFFF', '흰색'],
] as const
const strokes = [2, 4, 7]
const strokeNames = ['가늘게', '보통', '굵게']
const fontSizes = [15, 20, 28]
const fontNames = ['작게', '보통', '크게']
const shapes = [
  ['rect', '사각형', Square],
  ['line', '선', Slash],
  ['arrow', '화살표', ArrowUpRight],
  ['ellipse', '원', Circle],
] as const
const minimum = 16
const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const
// 같은 탭에서 다시 캡처하면 직전에 고른 색·굵기·모양·가리기 방식을 이어서 쓴다.
const remembered = {
  color: captureColors[0][0] as string,
  level: 1,
  mode: 'blur' as Mode,
  shape: 'rect' as Shape,
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
const inside = ([x, y]: Point, r: Rect) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h
const fontOf = (size: number) =>
  `700 ${size}px "Noto Sans KR Variable", "Noto Sans KR", "Malgun Gothic", sans-serif`

function shrink(
  source: CanvasImageSource,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  tw: number,
  th: number,
) {
  // 한 번에 크게 줄이면 일부 화소만 남으므로 절반씩 줄여 평균을 낸다.
  let canvas = document.createElement('canvas')
  let w = Math.max(1, Math.round(sw))
  let h = Math.max(1, Math.round(sh))
  canvas.width = w
  canvas.height = h
  const first = canvas.getContext('2d')
  if (!first) return null
  first.drawImage(source, sx, sy, sw, sh, 0, 0, w, h)
  while (w > tw * 2 || h > th * 2) {
    const next = document.createElement('canvas')
    w = Math.max(tw, Math.ceil(w / 2))
    h = Math.max(th, Math.ceil(h / 2))
    next.width = w
    next.height = h
    const ctx = next.getContext('2d')
    if (!ctx) return null
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(canvas, 0, 0, w, h)
    canvas = next
  }
  const last = document.createElement('canvas')
  last.width = tw
  last.height = th
  const ctx = last.getContext('2d')
  if (!ctx) return null
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(canvas, 0, 0, tw, th)
  return last
}

// 표시는 바뀔 때마다 새 객체가 되므로, 같은 모자이크는 한 번만 줄여 그린다.
const shrunk = new WeakMap<object, { scale: number; small: HTMLCanvasElement | null }>()

/** 화살촉 한쪽 길이 */
const headOf = (width: number) => 9 + width * 2.4

function overlap(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  const w = Math.min(a.x + a.w, b.x + b.w) - x
  const h = Math.min(a.y + a.h, b.y + b.h) - y
  return w > 0 && h > 0 ? { x, y, w, h } : null
}

const ruler = document.createElement('canvas').getContext('2d')

/** 점 p를 c를 중심으로 돌린다. */
function turn([x, y]: Point, [cx, cy]: Point, angle: number): Point {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  return [cx + (x - cx) * cos - (y - cy) * sin, cy + (x - cx) * sin + (y - cy) * cos]
}

const centerOf = (r: Rect): Point => [r.x + r.w / 2, r.y + r.h / 2]

/** 돌리기 전 표시의 틀(선 굵기 제외) */
function frameOf(m: Mark): Rect {
  if (m.type === 'text') {
    if (ruler) ruler.font = fontOf(m.size)
    const w = ruler?.measureText(m.text).width ?? m.size * m.text.length
    return { x: m.x, y: m.y, w, h: m.size * 1.25 }
  }
  if (!('points' in m) && !('to' in m)) return { x: m.x, y: m.y, w: m.w, h: m.h }
  let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of 'to' in m ? [m.from, m.to] : m.points) {
    l = Math.min(l, x)
    t = Math.min(t, y)
    r = Math.max(r, x)
    b = Math.max(b, y)
  }
  return { x: l, y: t, w: r - l, h: b - t }
}

/** 돌린 뒤 틀의 네 모서리 */
function cornersOf(m: Mark): Point[] {
  const f = frameOf(m)
  const corners: Point[] = [
    [f.x, f.y],
    [f.x + f.w, f.y],
    [f.x + f.w, f.y + f.h],
    [f.x, f.y + f.h],
  ]
  return m.angle ? corners.map((p) => turn(p, centerOf(f), m.angle ?? 0)) : corners
}

/** 크기 조절 점과 선 끝점의 자리 */
function anchorOf(m: Mark, grip: string): Point {
  if ('to' in m) return grip === 'from' ? m.from : m.to
  return cornersOf(m)[['nw', 'ne', 'se', 'sw'].indexOf(grip)] ?? centerOf(frameOf(m))
}

/** 표시가 차지하는 자리(회전과 선 굵기 포함) */
function boundsOf(m: Mark): Rect {
  const xs = cornersOf(m).map(([x]) => x)
  const ys = cornersOf(m).map(([, y]) => y)
  const width = 'width' in m ? m.width : 0
  const pad = width / 2 + (m.type === 'arrow' ? headOf(width) / 2 : 0)
  const x = Math.min(...xs) - pad
  const y = Math.min(...ys) - pad
  return { x, y, w: Math.max(...xs) + pad - x, h: Math.max(...ys) + pad - y }
}

/** 점과 선분 사이 거리 */
function gap(p: Point, a: Point, b: Point) {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const long = dx * dx + dy * dy
  const t = long ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / long, 0, 1) : 0
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
}

/** 선으로 된 표시는 선 가까이, 글자와 모자이크는 안쪽 어디나 잡힌다. */
function touches(m: Mark, at: Point, reach: number) {
  const f = frameOf(m)
  const p = m.angle ? turn(at, centerOf(f), -m.angle) : at
  if (m.type === 'text' || m.type === 'mosaic')
    return inside(p, { x: f.x - 4, y: f.y - 4, w: f.w + 8, h: f.h + 8 })
  let line: Point[]
  if (m.type === 'pen') line = m.points
  else if ('to' in m) line = [m.from, m.to]
  else if (m.type === 'ellipse') {
    const [cx, cy] = centerOf(f)
    line = Array.from({ length: 33 }, (_, n) => [
      cx + (f.w / 2) * Math.cos((n * Math.PI) / 16),
      cy + (f.h / 2) * Math.sin((n * Math.PI) / 16),
    ])
  } else {
    const flat = cornersOf({ ...m, angle: 0 })
    line = [...flat, ...flat.slice(0, 1)]
  }
  return line.some((b, n) => {
    const a = line[n - 1]
    return !!a && gap(p, a, b) <= reach + m.width / 2
  })
}

function shifted(m: Mark, dx: number, dy: number): Mark {
  const by = ([x, y]: Point): Point => [x + dx, y + dy]
  if (m.type === 'pen') return { ...m, points: m.points.map(by) }
  if ('to' in m) return { ...m, from: by(m.from), to: by(m.to) }
  return { ...m, x: m.x + dx, y: m.y + dy }
}

/** 회전 손잡이를 from에서 to로 끌었을 때의 표시. 똑바른 각도 가까이에서는 맞춘다. */
function rotated(m: Mark, from: Point, to: Point, step: boolean): Mark {
  const [cx, cy] = centerOf(frameOf(m))
  const at = ([x, y]: Point) => Math.atan2(y - cy, x - cx)
  const angle = (m.angle ?? 0) + at(to) - at(from)
  const quarter = Math.round(angle / (Math.PI / 2)) * (Math.PI / 2)
  const next = step
    ? Math.round(angle / (Math.PI / 12)) * (Math.PI / 12)
    : Math.abs(angle - quarter) < 0.07
      ? quarter
      : angle
  // 같은 방향은 늘 같은 값으로 저장한다. 제자리로 돌아오면 각도를 지워, 돌리지 않은 표시와 같게 본다.
  const full = Math.PI * 2
  const kept = Number((((next % full) + full) % full).toFixed(9))
  return { ...m, angle: kept && kept < 6.2831853 ? kept : undefined }
}

/** 모서리 손잡이를 p로 끌었을 때의 표시. 반대쪽 모서리는 제자리에 둔다. */
function resized(m: Mark, grip: string, p: Point, area: Rect): Mark {
  if ('to' in m) return grip === 'from' ? { ...m, from: p } : { ...m, to: p }
  const f = frameOf(m)
  const angle = m.angle ?? 0
  const sx = grip.includes('w') ? -1 : 1
  const sy = grip.includes('n') ? -1 : 1
  const [cx, cy] = centerOf(f)
  const fixed = turn([cx - (sx * f.w) / 2, cy - (sy * f.h) / 2], [cx, cy], angle)
  const [vx, vy] = turn([p[0] - fixed[0], p[1] - fixed[1]], [0, 0], -angle)
  // 밑줄처럼 처음부터 얇은 표시는 그 두께를 지킨다.
  let w = Math.max(Math.min(10, f.w), vx * sx)
  let h = Math.max(Math.min(10, f.h), vy * sy)
  // 곧은 펜 선은 두께가 없어 늘려도 점이 그대로다. 두께를 주면 고정한 끝이 밀린다.
  if (m.type === 'pen' && !f.w) w = 0
  if (m.type === 'pen' && !f.h) h = 0
  let size = 0
  if (m.type === 'text') {
    // 글자는 비율을 지키며 10~96px 안에서 바꾸고, 영역 밖으로 더 나가지 않는 크기에서 멈춘다.
    let most = Infinity
    for (const corner of cornersOf(m)) {
      for (const [at, from, start, end] of [
        [corner[0], fixed[0], area.x, area.x + area.w],
        [corner[1], fixed[1], area.y, area.y + area.h],
      ] as const) {
        const limit = at > from ? Math.max(end, at) : Math.min(start, at)
        if (Math.abs(at - from) > 0.01) most = Math.min(most, (limit - from) / (at - from))
      }
    }
    size = clamp(m.size * Math.min(most, Math.max(w / f.w, h / f.h)), 10, 96)
    w = (f.w * size) / m.size
    h = (f.h * size) / m.size
  }
  const center = turn([fixed[0] + (sx * w) / 2, fixed[1] + (sy * h) / 2], fixed, angle)
  const x = center[0] - w / 2
  const y = center[1] - h / 2
  if (m.type === 'text') return { ...m, size, x, y }
  if (m.type !== 'pen') return { ...m, x, y, w, h }
  const kx = f.w ? w / f.w : 1
  const ky = f.h ? h / f.h : 1
  return { ...m, points: m.points.map(([a, b]) => [x + (a - f.x) * kx, y + (b - f.y) * ky]) }
}

function paintMosaic(
  ctx: CanvasRenderingContext2D,
  base: HTMLCanvasElement,
  scale: number,
  mark: Mark & { type: 'mosaic' },
) {
  // 돌린 모자이크는 차지하는 자리를 모두 줄여 그린 뒤 돌린 틀로 잘라 낸다.
  // 이미지 밖까지 줄이면 가장자리 칸이 반투명해져 원문이 비치므로 이미지 안쪽만 쓴다.
  const bounds = boundsOf(mark)
  const image = { x: 0, y: 0, w: base.width / scale, h: base.height / scale }
  const m = { ...(overlap(bounds, image) ?? bounds), mode: mark.mode }
  const cell = m.mode === 'blur' ? 9 : 12
  const tw = Math.max(1, Math.ceil(m.w / cell))
  const th = Math.max(1, Math.ceil(m.h / cell))
  let cached = shrunk.get(mark)
  if (!cached || cached.scale !== scale) {
    cached = { scale, small: shrink(base, m.x * scale, m.y * scale, m.w * scale, m.h * scale, tw, th) }
    shrunk.set(mark, cached)
  }
  const small = cached.small
  ctx.save()
  ctx.beginPath()
  for (const [n, [x, y]] of cornersOf(mark).entries()) n ? ctx.lineTo(x, y) : ctx.moveTo(x, y)
  ctx.closePath()
  ctx.clip()
  if (!small) {
    // 줄인 그림을 만들지 못하면 원문이 드러나지 않도록 단색으로 덮는다.
    ctx.fillStyle = '#8A8FA3'
    ctx.fillRect(m.x, m.y, m.w, m.h)
  } else if (m.mode === 'pixel') {
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(small, m.x, m.y, tw * cell, th * cell)
  } else {
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    // 가장자리까지 흐리게 보이도록 한 칸 넓혀 그린 뒤 잘라 낸다. 흐림 효과는 가장자리가 옅어지므로
    // 원문이 비치지 않게 효과 없이 먼저 덮는다.
    const cover = () => ctx.drawImage(small, m.x - cell / 2, m.y - cell / 2, m.w + cell, m.h + cell)
    cover()
    if ('filter' in ctx) {
      ctx.filter = 'blur(6px)'
      cover()
    }
  }
  ctx.restore()
}

/** 원본 이미지 위에 표시를 그린다. ctx는 원본 화소 단위, 표시는 CSS px 단위다. */
function paint(
  ctx: CanvasRenderingContext2D,
  base: HTMLCanvasElement,
  scale: number,
  marks: Mark[],
  clip?: Rect,
) {
  ctx.drawImage(base, 0, 0)
  ctx.save()
  ctx.scale(scale, scale)
  if (clip) {
    ctx.beginPath()
    ctx.rect(clip.x, clip.y, clip.w, clip.h)
    ctx.clip()
  }
  for (const m of marks) {
    ctx.save()
    if (m.angle && m.type !== 'mosaic') {
      const [cx, cy] = centerOf(frameOf(m))
      ctx.translate(cx, cy)
      ctx.rotate(m.angle)
      ctx.translate(-cx, -cy)
    }
    if (m.type === 'mosaic') paintMosaic(ctx, base, scale, m)
    else if (m.type !== 'text') {
      ctx.strokeStyle = m.color
      ctx.lineWidth = m.width
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.beginPath()
      if (m.type === 'pen')
        for (const [n, [x, y]] of m.points.entries()) n ? ctx.lineTo(x, y) : ctx.moveTo(x, y)
      else if ('to' in m) {
        const [x, y] = m.to
        ctx.moveTo(...m.from)
        ctx.lineTo(x, y)
        if (m.type === 'arrow') {
          const angle = Math.atan2(y - m.from[1], x - m.from[0])
          const head = headOf(m.width)
          ctx.moveTo(x - head * Math.cos(angle - 0.5), y - head * Math.sin(angle - 0.5))
          ctx.lineTo(x, y)
          ctx.lineTo(x - head * Math.cos(angle + 0.5), y - head * Math.sin(angle + 0.5))
        }
      } else if (m.type === 'ellipse')
        ctx.ellipse(m.x + m.w / 2, m.y + m.h / 2, m.w / 2, m.h / 2, 0, 0, Math.PI * 2)
      else ctx.rect(m.x, m.y, m.w, m.h)
      ctx.stroke()
    } else {
      ctx.font = fontOf(m.size)
      ctx.textBaseline = 'top'
      ctx.fillStyle = m.color
      if (m.color === '#FFFFFF') {
        ctx.shadowColor = 'rgba(20, 22, 40, 0.75)'
        ctx.shadowBlur = 3
      }
      ctx.fillText(m.text, m.x, m.y)
    }
    ctx.restore()
  }
  ctx.restore()
}

function renderPng(base: HTMLCanvasElement, scale: number, sel: Rect, marks: Mark[], factor: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(sel.w * scale * factor))
  canvas.height = Math.max(1, Math.round(sel.h * scale * factor))
  const ctx = canvas.getContext('2d')
  if (!ctx) return Promise.reject(new Error('canvas'))
  ctx.scale(factor, factor)
  ctx.translate(-sel.x * scale, -sel.y * scale)
  paint(ctx, base, scale, marks, sel)
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('png'))), 'image/png'),
  )
}

/**
 * 선택 영역만 잘라 PNG로 만든다. 첨부할 때 한도를 넘으면 첫 결과의 크기로 배율을 정해 다시 만든다.
 * 크기는 화소 수에 거의 비례하므로 대개 한 번에 끝나고, 넘치면 조금 더 줄인다.
 */
async function exportPng(base: HTMLCanvasElement, scale: number, sel: Rect, marks: Mark[], fit: boolean) {
  let blob = await renderPng(base, scale, sel, marks, 1)
  let factor = 1
  for (let tries = 0; fit && blob.size > maxFileBytes && tries < 3; tries++) {
    factor *= Math.sqrt(maxFileBytes / blob.size) * 0.9
    blob = await renderPng(base, scale, sel, marks, factor)
  }
  return blob
}

/**
 * 작성창 칩에 쓸 작은 축소 이미지. 서버의 보안 정책은 blob: 이미지를 막으므로 data: URL로 만든다.
 * 만들지 못하면 빈 문자열을 돌려주고, 칩은 이름만 보여 준다.
 */
export async function captureThumb(blob: Blob, size = 192) {
  try {
    const image = await createImageBitmap(blob)
    const ratio = Math.min(1, size / Math.max(image.width, image.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * ratio))
    canvas.height = Math.max(1, Math.round(image.height * ratio))
    const ctx = canvas.getContext('2d')
    if (!ctx) return ''
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    image.close()
    return canvas.toDataURL('image/png')
  } catch {
    return ''
  }
}

export function captureName(at = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0')
  return `캡처-${at.getFullYear()}${p(at.getMonth() + 1)}${p(at.getDate())}-${p(at.getHours())}${p(at.getMinutes())}${p(at.getSeconds())}.png`
}

type SavePicker = (options: {
  suggestedName: string
  types: { description: string; accept: Record<string, string[]> }[]
}) => Promise<{
  createWritable: () => Promise<{
    write: (b: Blob) => Promise<void>
    close: () => Promise<void>
    abort: () => Promise<void>
  }>
}>

/** 저장 위치를 묻고 PNG로 저장한다. 위치 선택을 지원하지 않는 브라우저는 다운로드 설정을 따른다. */
async function savePng(blob: Blob, name: string) {
  const picker = (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker
  if (picker) {
    let handle: Awaited<ReturnType<SavePicker>> | undefined
    try {
      handle = await picker({
        suggestedName: name,
        types: [{ description: 'PNG 이미지', accept: { 'image/png': ['.png'] } }],
      })
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return false
      // 보안 정책 등으로 위치 선택 창을 쓸 수 없을 때만 아래 다운로드로 저장한다.
    }
    if (handle) {
      // 고른 위치에 쓰지 못하면 빈 파일을 남기지 않고 실패로 알린다.
      const writable = await handle.createWritable()
      try {
        await writable.write(blob)
        await writable.close()
      } catch (e) {
        await writable.abort().catch(() => undefined)
        throw e
      }
      return true
    }
  }
  return saveFile(blob, name)
}

const fontFiles = new Map<string, Promise<string>>()

function fontFile(url: string) {
  let file = fontFiles.get(url)
  if (!file) {
    // 응답이 없으면 기존 방식으로 넘어가 준비 중에 멈추지 않게 한다.
    file = fetch(url, { signal: AbortSignal.timeout(10000) })
      .then((response) => {
        if (!response.ok) throw Error('글꼴을 받지 못했습니다')
        return response.blob()
      })
      .then(
        (blob) =>
          new Promise<string>((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(String(reader.result))
            reader.onerror = () => reject(reader.error)
            reader.readAsDataURL(blob)
          }),
      )
    // 실패한 파일은 다음 캡처에서 다시 받는다.
    file.catch(() => fontFiles.delete(url))
    fontFiles.set(url, file)
  }
  return file
}

function fontRules(rules: CSSRuleList): CSSFontFaceRule[] {
  return [...rules].flatMap((rule) => {
    if (rule instanceof CSSFontFaceRule) return [rule]
    return 'cssRules' in rule ? fontRules(rule.cssRules as CSSRuleList) : []
  })
}

const faceKey = (family: string, weight: string, style: string, range: string) =>
  [family.replace(/["']/g, ''), weight || 'normal', style || 'normal', range || 'U+0-10FFFF']
    .join('|')
    .replace(/\s/g, '')
    .toLowerCase()

/** 'U+AC00-AC5F, U+4??' 같은 글자 범위에 주어진 글자가 하나라도 들어 있는지 본다. */
function coversAny(range: string, chars: number[]) {
  return range.split(',').some((part) => {
    const [from, to] = part.trim().replace(/^U\+/i, '').split('-')
    if (!from) return false
    const low = parseInt(from.replace(/\?/g, '0'), 16)
    const high = parseInt((to ?? from).replace(/\?/g, 'F'), 16)
    return chars.some((char) => char >= low && char <= high)
  })
}

/**
 * 화면이 이미 불러온 글꼴 조각만 모은다. 한글 글꼴 120여 조각을 캡처할 때마다 모두 받지 않게 한다.
 * 화면에 쓰인 글자가 든 조각은 아직 불러오지 않았어도 같은 글꼴·굵기라면 함께 모아
 * 드문 글자도 다른 글자와 같은 굵기로 담는다.
 * 하나라도 찾지 못하면 undefined를 돌려주어 그리기 도구가 전체 글꼴을 직접 모으게 한다.
 */
async function screenFonts() {
  try {
    const all = [...document.fonts]
    const style = (face: FontFace) => faceKey(face.family, face.weight, face.style, '')
    const used = new Set(all.filter((face) => face.status === 'loaded').map(style))
    // 화면 글자와 입력칸에 쓰는 중인 글자, 안내 문구, 프로필 머리글자(가상 요소)를 함께 본다.
    const typed = [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')]
      .map((field) => field.value + field.placeholder)
      .join('')
    const initials = [...document.querySelectorAll('[data-initial]')]
      .map((node) => node.getAttribute('data-initial') ?? '')
      .join('')
    const chars = [...new Set(document.body.innerText + typed + initials)].map(
      (char) => char.codePointAt(0) ?? 0,
    )
    const loaded = all.filter(
      (face) => face.status === 'loaded' || (used.has(style(face)) && coversAny(face.unicodeRange, chars)),
    )
    const rules = new Map(
      [...document.styleSheets].flatMap((sheet) =>
        fontRules(sheet.cssRules).map((rule) => {
          const value = (name: string) => rule.style.getPropertyValue(name)
          const key = faceKey(
            value('font-family'),
            value('font-weight'),
            value('font-style'),
            value('unicode-range'),
          )
          return [key, { css: rule.cssText, from: sheet.href ?? document.baseURI }] as const
        }),
      ),
    )
    const faces = await Promise.all(
      loaded.map(async (face) => {
        const rule = rules.get(faceKey(face.family, face.weight, face.style, face.unicodeRange))
        const source = rule?.css.match(/url\("([^"]+)"\)/)
        if (!rule || !source?.[1]) throw Error('글꼴 규칙을 찾지 못했습니다')
        return rule.css.replace(source[0], `url("${await fontFile(new URL(source[1], rule.from).href)}")`)
      }),
    )
    return faces.join('\n') || undefined
  } catch {
    return undefined
  }
}

/** 캡처 버튼에 다가가면 그리기 도구와 글꼴을 미리 받는다. 화면은 누른 순간의 모습을 담는다. */
export function prepareCapture() {
  void import('modern-screenshot').catch(() => undefined)
  void screenFonts()
}

/** 밍글 화면을 그림으로 옮긴다. 화면 공유 권한을 요청하지 않으며 밍글 밖은 담지 않는다. */
export async function snapshotScreen() {
  // 글꼴은 누른 즉시 받기 시작하되, 화면을 복제한 뒤에 기다려 누른 순간의 모습을 담는다.
  void screenFonts()
  const font: { cssText?: string } = {}
  const { domToCanvas } = await import('modern-screenshot')
  // 도구를 불러오는 사이 새로 온 메시지의 글자도 담도록 복제 직전에 다시 모은다. 받은 파일은 다시 쓴다.
  const fonts = screenFonts()
  const scale = Math.min(2, window.devicePixelRatio || 1)
  const width = window.innerWidth
  const height = window.innerHeight
  const style = getComputedStyle(document.body)
  const canvas = await domToCanvas(document.body, {
    scale,
    width,
    height,
    backgroundColor: style.backgroundColor === 'rgba(0, 0, 0, 0)' ? '#ffffff' : style.backgroundColor,
    // 캡처 버튼의 도움말처럼 누르는 순간에만 뜬 요소는 담지 않는다.
    filter: (node) =>
      !(
        node instanceof Element &&
        (node.hasAttribute('data-capture-skip') || node.matches('[role="tooltip"], .mg-tip'))
      ),
    font,
    onCloneNode: async () => {
      font.cssText = await fonts
    },
    features: {
      copyScrollbar: true,
      removeAbnormalAttributes: true,
      removeControlCharacter: true,
      fixSvgXmlDecode: true,
      restoreScrollPosition: true,
    },
  })
  return { canvas, scale }
}

type Props = {
  base: HTMLCanvasElement
  scale: number
  /** 키보드로 열면 미리 골라 둘 영역(화면 좌표). 초점은 이 영역에 둔다. */
  initial?: Rect
  onCancel: () => void
  /**
   * 결과 이미지를 첨부한다. 성공하면 호출한 쪽이 편집 창을 닫고, 실패하면 편집 창은 그대로 남는다.
   * 올리는 중에 취소했으면 cancelled()가 true이고 결과를 첨부하지 않는다.
   */
  onConfirm: (blob: Blob, cancelled: () => boolean) => Promise<boolean>
  /** 닫은 뒤 초점을 돌려줄 버튼 */
  returnFocus?: () => HTMLElement | null
}

/** 키보드로 영역을 옮기거나 크기를 바꿀 때 한 번에 움직이는 거리(px) */
const keyStep = 10

export function CaptureEditor({ base, scale, initial, onCancel, onConfirm, returnFocus }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const view = useRef<HTMLCanvasElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const tools = useRef<HTMLDivElement>(null)
  const sub = useRef<HTMLFieldSetElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLInputElement>(null)
  // 글자 입력을 Esc로 취소하면 초점이 떠날 때 글자를 남기지 않는다.
  const discard = useRef(false)
  const area = useRef<HTMLDivElement>(null)
  const size = useRef<HTMLDivElement>(null)
  const again = useRef<HTMLButtonElement>(null)
  const keysId = useId()
  const drag = useRef<Drag | null>(null)
  // 확인 후 이미지를 만드는 사이 취소하면 첨부하지 않는다.
  const closed = useRef(false)
  const cancel = () => {
    closed.current = true
    onCancel()
  }
  const [sel, setSel] = useState<Rect | null>(initial ?? null)
  const [marks, setMarks] = useState<Mark[]>([])
  const [draft, setDraft] = useState<Mark | null>(null)
  const [tool, setTool] = useState<Tool | null>(null)
  const [style, setStyle] = useState({ ...remembered })
  const [history, setHistory] = useState<{ list: Snapshot[]; at: number }>({
    list: [{ sel: initial ?? null, marks: [] }],
    at: 0,
  })
  const [text, setText] = useState<{ x: number; y: number; value: string } | null>(null)
  const [dragging, setDragging] = useState<Drag['kind'] | null>(null)
  // 눌러서 고른 표시와 마우스를 댄 표시의 순서
  const [held, setHeld] = useState<number | null>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null)
  // 옵션 상자에서 펼친 목록
  const [open, setOpen] = useState<'color' | 'size' | null>(null)
  // 키보드로 바꾼 영역 크기를 화면 읽기 기능에 알린다.
  const [spoken, setSpoken] = useState('')
  const width = base.width / scale
  const height = base.height / scale
  const narrow = width < 600
  // 도구를 고르거나 표시를 그린 뒤에는 영역을 고정해 표시가 영역 밖으로 나가지 않게 한다.
  // 영역을 바꾸려면 '영역 다시 고르기'로 표시를 지운다.
  const locked = tool !== null || marks.length > 0

  useEffect(() => {
    Object.assign(remembered, style)
  }, [style])
  const previous = useRef<Element | null>(null)
  // 화면에 보이기 전에 초점을 옮긴다. 늦으면 뜨자마자 누른 Esc나 Enter를 받지 못한다.
  useLayoutEffect(() => {
    // 편집 화면 뒤의 밍글 화면은 화면 읽기와 Tab 이동에서 제외한다.
    const others = [...document.body.children].filter(
      (node): node is HTMLElement => node instanceof HTMLElement && node !== root.current && !node.inert,
    )
    for (const node of others) node.inert = true
    previous.current = document.activeElement
    ;(area.current ?? root.current)?.focus()
    return () => {
      for (const node of others) node.inert = false
    }
  }, [])
  useEffect(() => {
    const back = returnFocus
    return () => {
      const target = back?.() ?? previous.current
      if (target instanceof HTMLElement) target.focus({ preventScroll: true })
    }
  }, [])
  useEffect(() => {
    // 실패 안내는 다시 시도할 때까지 남긴다.
    if (!note || note.error || busy) return
    const t = window.setTimeout(() => setNote(null), 2800)
    return () => window.clearTimeout(t)
  }, [note, busy])

  useLayoutEffect(() => {
    const ctx = view.current?.getContext('2d')
    if (!ctx) return
    // 모자이크는 끄는 동안 테두리로만 보여 주고 손을 뗀 뒤 그린다.
    const shown = draft && draft.type !== 'mosaic' ? [...marks, draft] : marks
    paint(ctx, base, scale, shown, sel ?? undefined)
  }, [base, scale, marks, draft, sel])

  // 도구 막대: 영역 아래 오른쪽 → 공간이 없으면 위 → 그래도 없으면 안쪽
  useLayoutEffect(() => {
    const tb = bar.current
    if (!tb || !sel) return
    const tw = tb.offsetWidth
    const th = tb.offsetHeight
    const sh = sub.current ? sub.current.offsetHeight + 6 : 0
    const edge = width < 340 ? 4 : 8
    const x = clamp(sel.x + sel.w - tw, edge, width - tw - edge)
    let y = sel.y + sel.h + 8
    let below = true
    if (y + th + sh > height - 4) {
      below = false
      y = sel.y - th - 8
      if (y - sh < 4) {
        below = true
        y = sel.y + sel.h - th - sh - 8
      }
    }
    y = clamp(y, 4, height - th - 4)
    tb.style.left = `${x}px`
    tb.style.top = `${y}px`
    if (sub.current && tools.current) {
      // 옵션 상자의 양 끝을 도구 묶음에 맞춘다.
      sub.current.style.left = `${x + tools.current.offsetLeft}px`
      sub.current.style.width = `${tools.current.offsetWidth}px`
      const top = below ? y + th + 6 : y - sh
      sub.current.style.top = `${top}px`
      // 펼친 목록은 아래에 두고, 자리가 없을 때만 위로 연다.
      const drop = (list.current?.offsetHeight ?? 0) + 6
      const up = top + sub.current.offsetHeight + drop > height - 4 && top - drop >= 4
      sub.current.classList.toggle('up', up)
    }
    if (again.current && size.current) {
      // 크기 표시 옆에 둔다. 오른쪽이 모자라면 왼쪽에, 위가 모자라거나 도구 막대가 있으면 영역 안쪽에 둔다.
      const { offsetWidth: w, offsetHeight: h } = again.current
      const right = sel.x + size.current.offsetWidth + 6
      again.current.style.left = `${right + w > width - 4 ? Math.max(4, sel.x - w - 6) : right}px`
      const top = below && sel.y >= h + 10 ? sel.y - h - 6 : sel.y + 6
      // 화면 위 끝의 아주 낮은 영역에서는 도구 막대와 겹치지 않게 그 아래로 내린다.
      const covered = top + h > y && top < y + th
      again.current.style.top = `${covered ? y + th + sh + 6 : top}px`
    }
    const grip = root.current?.querySelector<HTMLElement>('[data-grip="turn"]')
    const picked = held === null ? undefined : marks[held]
    if (grip && picked) {
      // 회전 손잡이는 위, 아래, 왼쪽, 오른쪽 순서로 화면 안에 들어오고 도구 막대에 가리지 않는 자리에 두고,
      // 없으면 안쪽에 둔다. 돌리는 동안에는 바꾸지 않는다.
      const still = drag.current?.kind === 'mark' ? drag.current.mark : picked
      const g = frameOf(still)
      const covers = [tb, sub.current, again.current].flatMap((n) =>
        n
          ? [{ x: n.offsetLeft - 12, y: n.offsetTop - 12, w: n.offsetWidth + 24, h: n.offsetHeight + 24 }]
          : [],
      )
      // 화면 옆 끝의 작은 표시도 위·아래에 두어 안쪽을 덮지 않게 한다.
      const side = Math.min(18, g.w / 2, g.h / 2)
      const screen = { x: side, y: 18, w: width - side * 2, h: height - 36 }
      const spots: [Point, string, string][] = [
        [[g.w / 2, -26], '50%', '-26px'],
        [[g.w / 2, g.h + 26], '50%', 'calc(100% + 26px)'],
        [[-26, g.h / 2], '-26px', '50%'],
        [[g.w + 26, g.h / 2], 'calc(100% + 26px)', '50%'],
      ]
      const spot = spots.find(([[px, py]]) => {
        const at = turn([g.x + px, g.y + py], centerOf(g), still.angle ?? 0)
        return inside(at, screen) && !covers.some((r) => inside(at, r))
      })
      grip.style.left = spot?.[1] ?? '50%'
      grip.style.top = spot?.[2] ?? `${Math.min(26, frameOf(picked).h / 2)}px`
    }
  })

  const letGo = () => {
    setHeld(null)
    setHover(null)
  }
  function record(next: Snapshot) {
    setHistory((h) => ({ list: [...h.list.slice(0, h.at + 1), next], at: h.at + 1 }))
  }
  function restore(at: number) {
    const s = history.list[at]
    if (!s || drag.current) return
    // 고정이 풀려 [영역 다시 고르기]가 사라지면 초점을 영역으로 옮긴다.
    if (!tool && !s.marks.length && document.activeElement === again.current)
      area.current?.focus({ preventScroll: true })
    setSel(s.sel)
    setMarks(s.marks)
    setText(null)
    letGo()
    setHistory((h) => ({ ...h, at }))
  }
  /** 그린 표시를 지우고 영역을 다시 고를 수 있게 한다. 실행 취소로 표시를 되살린다. */
  function reselect(detail: number) {
    if (!sel || busy || drag.current) return
    // 입력하던 글자도 실행 취소로 되살릴 수 있게 먼저 기록한다.
    const typed = textMark(text)
    if (typed) commitText()
    else setText(null)
    letGo()
    setOpen(null)
    setTool(null)
    // 누른 버튼은 사라지므로 초점을 편집 창이나, 키보드로 눌렀으면 영역에 둔다.
    ;(detail ? root.current : area.current)?.focus({ preventScroll: true })
    if (!marks.length && !typed) return
    setMarks([])
    record({ sel, marks: [] })
  }
  // 처음 고른 영역까지 취소하면 도구 막대도 사라지므로 그 앞에서 멈춘다.
  const canUndo = history.at > (history.list[0]?.sel ? 0 : 1)
  const canRedo = history.at < history.list.length - 1
  const undo = () => canUndo && restore(history.at - 1)
  const redo = () => canRedo && restore(history.at + 1)

  // 입력란의 테두리·여백만큼 옮겨 입력한 자리와 같은 곳에 그린다.
  function textMark(current: typeof text): Mark | null {
    const value = current?.value.trim()
    if (!current || !value) return null
    const size = fontSizes[style.level]
    return {
      type: 'text',
      color: style.color,
      size,
      x: current.x + 3,
      y: current.y + 1 + size * 0.1,
      text: value,
    }
  }

  function commitText(current = text) {
    setText(null)
    const mark = textMark(current)
    if (!mark || !sel) return
    const next = [...marks, mark]
    setMarks(next)
    record({ sel, marks: next })
  }

  function point(e: ReactPointerEvent): Point {
    return [clamp(e.clientX, 0, width), clamp(e.clientY, 0, height)]
  }

  /** 누른 자리에 있는 맨 위 표시 */
  function markAt(p: Point, touch: boolean) {
    if (!sel || !inside(p, sel)) return -1
    return marks.findLastIndex((m) => touches(m, p, touch ? 12 : 6))
  }

  function down(e: ReactPointerEvent<HTMLDivElement>) {
    // 끄는 중 닿은 다른 손가락은 무시한다.
    if (busy || e.button > 0 || drag.current) return
    const target = e.target as HTMLElement
    if (target.closest('[data-capture-ui]')) return
    e.preventDefault()
    if (open) {
      setOpen(null)
      return
    }
    if (text) {
      // 초점을 편집 창에 두어 바로 누른 Ctrl+Z가 듣게 한다. 글자는 onBlur가 남기고, 초점이 이미
      // 옵션 상자로 옮겨 갔으면 여기서 남긴다.
      if (document.activeElement !== field.current) commitText()
      root.current?.focus()
      return
    }
    const p = point(e)
    const edge = target.closest('[data-edge]')
    const handle = target.closest<HTMLElement>('[data-handle]')?.dataset.handle
    const id = e.pointerId
    const start = (d: Drag) => {
      drag.current = d
      setDragging(d.kind)
      e.currentTarget.setPointerCapture(id)
    }
    let grip = target.closest<HTMLElement>('[data-grip]')?.dataset.grip
    const chosen = held === null ? undefined : marks[held]
    if (chosen && grip && grip !== 'turn') {
      // 낮거나 좁은 표시는 점마다 넓힌 자리가 겹치므로 누른 곳에서 가장 가까운 점을 잡는다.
      const away = (name: string) => {
        const [x, y] = anchorOf(chosen, name)
        return Math.hypot(p[0] - x, p[1] - y)
      }
      const near = ('to' in chosen ? ['from', 'to'] : ['nw', 'ne', 'se', 'sw']).reduce((a, b) =>
        away(b) < away(a) ? b : a,
      )
      grip = near
      // 작은 표시는 손잡이가 안쪽을 다 덮으므로, 점에서 벗어난 안쪽을 잡으면 옮긴다.
      const f = frameOf(chosen)
      // 밑줄처럼 얇은 표시는 선으로 보고 길이로 잰다. 두께로 재면 끝의 점을 끌어도 옮겨진다.
      const thin = 'to' in chosen || Math.min(f.w, f.h) < 10
      const short = thin ? Math.hypot(f.w, f.h) : Math.min(f.w, f.h)
      const far = away(near) > Math.min(e.pointerType === 'mouse' ? 6 : 14, short / 4)
      // 틀 바깥은 늘 크기 조절이다. 선으로 된 표시는 틀이 얇아 선 위인지로만 본다.
      const within =
        'to' in chosen || chosen.type === 'pen' || inside(turn(p, centerOf(f), -(chosen.angle ?? 0)), f)
      if (far && within && touches(chosen, p, 0)) grip = undefined
    }
    const index =
      grip || (chosen && target.closest('[data-grip]'))
        ? (held ?? -1)
        : edge || handle
          ? -1
          : tool === 'pen'
            ? -1
            : markAt(p, e.pointerType !== 'mouse')
    const mark = marks[index]
    // 그린 표시를 누르면 고르고, 끌면 옮긴다. 펜은 표시 위에서도 이어 그린다.
    if (mark) {
      setHeld(index)
      setHover(null)
      return start({ id, kind: 'mark', from: p, index, mark, grip })
    }
    letGo()
    if (sel && locked && !tool) return
    if (sel && !locked && handle) return start({ id, kind: 'resize', from: p, sel, last: sel, handle })
    if (sel && !locked && (edge || inside(p, sel)))
      return start({ id, kind: 'move', from: p, sel, last: sel })
    if (sel && tool) {
      if (!inside(p, sel)) return
      if (tool === 'text') {
        const size = fontSizes[style.level]
        setText({ x: p[0], y: clamp(p[1] - size / 2, sel.y, sel.y + sel.h - size), value: '' })
        return
      }
      const { shape } = style
      const line = { color: style.color, width: strokes[style.level] }
      const box = { x: p[0], y: p[1], w: 0, h: 0 }
      const mark: Mark =
        tool === 'mosaic'
          ? { type: 'mosaic', mode: style.mode, ...box }
          : tool === 'pen'
            ? { type: 'pen', ...line, points: [p] }
            : shape === 'line' || shape === 'arrow'
              ? { type: shape, ...line, from: p, to: p }
              : { type: shape, ...line, ...box }
      setDraft(mark)
      return start({ id, kind: 'draw', from: p, last: mark })
    }
    // 초점이 있던 영역이 사라져도 단축키가 듣게 한다.
    root.current?.focus({ preventScroll: true })
    const empty = { x: p[0], y: p[1], w: 0, h: 0 }
    start({ id, kind: 'select', from: p, previous: sel, last: empty })
    setSel(empty)
  }

  /** 표시를 옮기거나 크기·각도를 바꾼 모습. 옮길 때는 캡처 영역 안에 둔다. */
  function adjust(d: Drag & { kind: 'mark' }, p: Point, step: boolean, area: Rect): Mark {
    const { mark, grip } = d
    if (grip === 'turn') return rotated(mark, d.from, p, step)
    if (grip) {
      // 점의 가운데에서 벗어난 곳을 잡아도 크기가 튀지 않게 그 차이를 유지한다.
      // 돌려서 이미 영역 밖에 있는 모서리는 안으로 당기지 않는다. 당기면 가렸던 내용이 드러난다.
      const [ax, ay] = anchorOf(mark, grip)
      return resized(
        mark,
        grip,
        [
          clamp(p[0] + ax - d.from[0], Math.min(area.x, ax), Math.max(area.x + area.w, ax)),
          clamp(p[1] + ay - d.from[1], Math.min(area.y, ay), Math.max(area.y + area.h, ay)),
        ],
        area,
      )
    }
    const box = boundsOf(mark)
    // 돌려서 이미 영역 밖으로 나간 부분은 그대로 두고 더 나가지만 않게 한다.
    const within = (by: number, at: number, size: number, start: number, room: number) =>
      clamp(by, Math.min(0, start - at), Math.max(0, start + room - size - at))
    return shifted(
      mark,
      within(p[0] - d.from[0], box.x, box.w, area.x, area.w),
      within(p[1] - d.from[1], box.y, box.h, area.y, area.h),
    )
  }

  function move(e: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (d && e.pointerId !== d.id) return
    const p = point(e)
    if (!d) {
      if (e.pointerType !== 'mouse') return
      const busyArea = (e.target as HTMLElement).closest(
        '[data-capture-ui], [data-edge], [data-handle], [data-grip]',
      )
      const at = busy || text || busyArea || tool === 'pen' ? -1 : markAt(p, false)
      setHover(at < 0 ? null : at)
      return
    }
    if (d.kind === 'mark') {
      // 누르다 조금 떨린 것은 옮기기로 보지 않는다.
      if (!sel || (!d.next && Math.hypot(p[0] - d.from[0], p[1] - d.from[1]) < 3)) return
      const changed = adjust(d, p, e.shiftKey, sel)
      d.next = marks.map((m, n) => (n === d.index ? changed : m))
      setMarks(d.next)
      return
    }
    if (d.kind === 'select') {
      d.last = {
        x: Math.min(d.from[0], p[0]),
        y: Math.min(d.from[1], p[1]),
        w: Math.abs(p[0] - d.from[0]),
        h: Math.abs(p[1] - d.from[1]),
      }
      setSel(d.last)
    } else if (d.kind === 'resize') {
      const s = d.sel
      const dx = p[0] - d.from[0]
      const dy = p[1] - d.from[1]
      let l = s.x
      let t = s.y
      let r = s.x + s.w
      let b = s.y + s.h
      if (d.handle.includes('w')) l = clamp(l + dx, 0, r - minimum)
      if (d.handle.includes('e')) r = clamp(r + dx, l + minimum, width)
      if (d.handle.includes('n')) t = clamp(t + dy, 0, b - minimum)
      if (d.handle.includes('s')) b = clamp(b + dy, t + minimum, height)
      d.last = { x: l, y: t, w: r - l, h: b - t }
      setSel(d.last)
    } else if (d.kind === 'move') {
      const s = d.sel
      const dx = clamp(p[0] - d.from[0], -s.x, width - s.x - s.w)
      const dy = clamp(p[1] - d.from[1], -s.y, height - s.y - s.h)
      d.last = { ...s, x: s.x + dx, y: s.y + dy }
      setSel(d.last)
    } else if (sel) {
      const q: Point = [clamp(p[0], sel.x, sel.x + sel.w), clamp(p[1], sel.y, sel.y + sel.h)]
      const [ox, oy] = d.from
      const m = d.last
      if (m.type === 'text') return
      if (m.type === 'pen') d.last = { ...m, points: [...m.points, q] }
      else if ('to' in m) d.last = { ...m, to: q }
      else
        d.last = {
          ...m,
          x: Math.min(ox, q[0]),
          y: Math.min(oy, q[1]),
          w: Math.abs(q[0] - ox),
          h: Math.abs(q[1] - oy),
        }
      setDraft(d.last)
    }
  }

  function up(e: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || e.pointerId !== d.id) return
    // 마지막 이동이 화면에 반영되기 전에 손을 뗄 수 있어 화면 상태 대신 끌던 값(d.last)을 쓴다.
    drag.current = null
    setDragging(null)
    if (d.kind === 'mark') {
      const moved = d.next && JSON.stringify(d.next[d.index]) !== JSON.stringify(d.mark)
      if (d.next && moved && sel) record({ sel, marks: d.next })
    } else if (d.kind === 'select') {
      if (d.last.w < minimum || d.last.h < minimum) setSel(d.previous)
      else record({ sel: d.last, marks: [] })
    } else if (d.kind === 'move' || d.kind === 'resize') {
      if (JSON.stringify(d.last) !== JSON.stringify(d.sel)) record({ sel: d.last, marks })
    } else if (sel) {
      setDraft(null)
      const mark = d.last
      const tiny =
        mark.type === 'pen'
          ? mark.points.length < 2
          : 'to' in mark
            ? Math.hypot(mark.to[0] - mark.from[0], mark.to[1] - mark.from[1]) < 6
            : mark.type !== 'text' && (mark.w < 4 || mark.h < 4)
      if (tiny) return
      const next = [...marks, mark]
      setMarks(next)
      record({ sel, marks: next })
    }
  }

  async function finish(save: boolean) {
    // 끄는 중에는 그리던 표시가 결과에 빠지므로 확인·저장하지 않는다.
    if (!sel || busy || drag.current) return
    const current = text
    if (current) commitText(current)
    const extra = textMark(current)
    const all = extra ? [...marks, extra] : marks
    setBusy(true)
    setOpen(null)
    setNote(save ? null : { text: '이미지를 올리는 중…' })
    try {
      const blob = await exportPng(base, scale, sel, all, !save)
      if (closed.current) return
      if (save) {
        if (await savePng(blob, captureName())) setNote({ text: 'PNG로 저장했어요.' })
      } else if (!(await onConfirm(blob, () => closed.current)) && !closed.current) {
        setNote({ text: '올리지 못했어요. ✓를 눌러 다시 시도해 주세요.', error: true })
      }
    } catch {
      setNote({
        text: save
          ? '저장하지 못했어요. 다시 시도해 주세요.'
          : '이미지를 만들지 못했어요. 다시 시도해 주세요.',
        error: true,
      })
    } finally {
      if (!closed.current) setBusy(false)
    }
  }

  // 선택 영역에 초점이 있으면 화살표로 옮기고 Shift+화살표로 오른쪽·아래 끝을 늘이거나 줄인다.
  // 영역이 고정된 뒤에는 움직이지 않는다.
  function nudge(key: string, resize: boolean) {
    if (!sel || busy || locked) return false
    const dx = key === 'ArrowLeft' ? -keyStep : key === 'ArrowRight' ? keyStep : 0
    const dy = key === 'ArrowUp' ? -keyStep : key === 'ArrowDown' ? keyStep : 0
    if (!dx && !dy) return false
    const next = resize
      ? {
          ...sel,
          w: clamp(sel.w + dx, minimum, width - sel.x),
          h: clamp(sel.h + dy, minimum, height - sel.y),
        }
      : {
          ...sel,
          x: clamp(sel.x + dx, 0, width - sel.w),
          y: clamp(sel.y + dy, 0, height - sel.h),
        }
    letGo()
    setSel(next)
    record({ sel: next, marks })
    // 같은 크기가 이어져도 다시 읽히도록 끝 공백을 번갈아 붙인다.
    setSpoken((last) => `${Math.round(next.w)} × ${Math.round(next.h)}${last.endsWith(' ') ? '' : ' '}`)
    return true
  }

  function keys(e: ReactKeyboardEvent<HTMLDivElement>) {
    // 편집 중 누른 키는 뒤에 있는 밍글 화면의 단축키로 넘기지 않는다.
    e.stopPropagation()
    if (e.target === field.current) return
    // 끄는 중에는 Esc(취소)만 받는다. 확인·실행 취소가 그리던 표시와 어긋나지 않게 한다.
    if (drag.current && e.key !== 'Escape') {
      e.preventDefault()
      return
    }
    const mod = e.ctrlKey || e.metaKey
    if (e.target === area.current && !mod && !e.altKey && nudge(e.key, e.shiftKey)) {
      e.preventDefault()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      if (open) fold()
      else cancel()
    } else if (e.key === 'Enter' && !(e.target as HTMLElement).closest('button')) {
      e.preventDefault()
      void finish(false)
    } else if (mod && (e.key === 'y' || e.key === 'Y' || ((e.key === 'z' || e.key === 'Z') && e.shiftKey))) {
      e.preventDefault()
      redo()
    } else if (mod && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault()
      undo()
    }
  }

  // 마우스로 누른 뒤에는 편집 화면으로 초점을 돌려 Enter가 확인으로 동작하게 한다.
  // 키보드로 누른 경우(detail 0)에는 버튼에 초점을 둔다.
  function refocus(detail: number) {
    if (detail) root.current?.focus({ preventScroll: true })
  }
  /** 펼친 목록을 닫고 연 버튼으로 초점을 돌린다. */
  function fold() {
    setOpen(null)
    opener.current?.focus({ preventScroll: true })
  }
  function pick(next: Partial<typeof style>, detail: number, target: Element) {
    letGo()
    setStyle((s) => ({ ...s, ...next }))
    // 목록에서 골랐을 때만 연 버튼으로 돌아가고, 다른 선택지는 초점을 그대로 둔다.
    if (list.current?.contains(target)) fold()
    else setOpen(null)
    // 입력 중인 글자는 확정하지 않고 바로 새 색·크기를 보여 준다.
    if (text) requestAnimationFrame(() => field.current?.focus())
    else refocus(detail)
  }

  const ShapeIcon = shapes.find(([shape]) => shape === style.shape)?.[2] ?? Square
  const colorName = captureColors.find(([color]) => color === style.color)?.[1]
  const swatch = (color: string) => ({ ['--c' as string]: color })
  const guide = draft?.type === 'mosaic' ? draft : null
  const R = sel ? { left: sel.x, top: sel.y, width: sel.w, height: sel.h } : undefined
  const grip = narrow ? 12 : 8
  const button = (key: string, label: string, icon: ReactNode, onClick: () => void, extra?: object) => (
    <button
      key={key}
      type="button"
      title={label}
      aria-label={label}
      onClick={(e) => {
        onClick()
        refocus(e.detail)
      }}
      {...extra}
    >
      {icon}
    </button>
  )
  const toolButton = (key: Tool, label: string, icon: ReactNode) =>
    button(
      key,
      label,
      <>
        {icon}
        {key !== 'mosaic' && <i className="mc-tint" data-color={colorName} style={swatch(style.color)} />}
      </>,
      () => {
        if (text) commitText()
        letGo()
        setOpen(null)
        setTool(tool === key ? null : key)
      },
      { 'aria-pressed': tool === key, className: tool === key ? 'on' : undefined },
    )
  // 옵션 상자의 선택지. 누를 때 글자 입력란의 초점을 빼앗지 않는다.
  const option = (
    label: string,
    on: boolean,
    content: ReactNode,
    next: Partial<typeof style>,
    className = '',
  ) => (
    <button
      key={label}
      type="button"
      className={className + (on ? ' on' : '')}
      title={content === label ? undefined : label}
      aria-label={label}
      aria-pressed={on}
      onPointerDown={(e) => e.preventDefault()}
      onClick={(e) => pick(next, e.detail, e.currentTarget)}
    >
      {content}
    </button>
  )
  const opens = (kind: 'color' | 'size', label: string, content: ReactNode) => (
    <button
      ref={open === kind ? opener : undefined}
      type="button"
      data-kind={kind}
      className={'mc-open' + (open === kind ? ' on' : '')}
      title={label}
      aria-label={label}
      aria-expanded={open === kind}
      onPointerDown={(e) => e.preventDefault()}
      onClick={(e) => {
        setOpen(open === kind ? null : kind)
        if (text) requestAnimationFrame(() => field.current?.focus())
        else refocus(e.detail)
      }}
    >
      {content}
      <ChevronDown />
    </button>
  )
  const fs = fontSizes[style.level]
  const chosen = held === null ? undefined : marks[held]
  const pointed = hover === null || hover === held ? undefined : marks[hover]
  const place = (r: Rect) => ({ left: r.x, top: r.y, width: r.w, height: r.h })
  const knob = (
    key: string,
    left: number | string,
    top: number | string,
    title: string,
    icon?: ReactNode,
  ) => (
    <i
      key={key}
      className={'mc-grip' + (icon ? ' turn' : '')}
      data-grip={key}
      title={title}
      style={{ left, top }}
    >
      {icon}
    </i>
  )
  function knobs(m: Mark) {
    if ('to' in m)
      return [knob('from', m.from[0], m.from[1], '끝점 옮기기'), knob('to', m.to[0], m.to[1], '끝점 옮기기')]
    const f = frameOf(m)
    return (
      <div className="mc-held" style={{ ...place(f), transform: `rotate(${m.angle ?? 0}rad)` }}>
        {knob('nw', 0, 0, '크기 조절')}
        {knob('ne', '100%', 0, '크기 조절')}
        {knob('se', '100%', '100%', '크기 조절')}
        {knob('sw', 0, '100%', '크기 조절')}
        {/* 회전 손잡이 자리는 도구 막대를 놓은 뒤 위의 배치 효과에서 정한다. */}
        {knob('turn', '50%', -26, '회전', <RotateCw />)}
      </div>
    )
  }

  return createPortal(
    <div
      ref={root}
      className={'mc-capture' + (narrow ? ' narrow' : '') + (width < 340 ? ' tiny' : '')}
      role="dialog"
      aria-modal="true"
      aria-label="영역 캡처"
      tabIndex={-1}
      data-capture-skip=""
      data-tool={tool ?? undefined}
      data-grab={dragging === 'mark' ? 'on' : hover !== null ? '' : undefined}
      onKeyDown={keys}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      <canvas ref={view} width={base.width} height={base.height} style={{ width, height }} />
      {!sel || (dragging === 'select' && (sel.w < 2 || sel.h < 2)) ? (
        <>
          <div className="mc-dim" />
          {/* 조작 안내는 화면에 띄우지 않고 화면 읽기 기능에만 알린다. */}
          <p className="msw-sr" role="status">
            드래그해서 캡처할 영역을 골라 주세요. Esc 취소
          </p>
        </>
      ) : (
        <>
          <div
            ref={area}
            className="mc-sel"
            style={R}
            // biome-ignore lint/a11y/noNoninteractiveTabindex: 화살표로 영역을 옮기고 크기를 바꾼다.
            tabIndex={0}
            role="application"
            aria-roledescription="캡처 영역"
            aria-label={`${Math.round(sel.w)} × ${Math.round(sel.h)}`}
            aria-describedby={keysId}
          />
          <p id={keysId} className="msw-sr">
            {locked
              ? '영역이 고정됐어요. 영역 다시 고르기로 바꿀 수 있어요. Enter 확인, Esc 취소'
              : '화살표로 옮기고 Shift+화살표로 크기를 변경해요. Enter 확인, Esc 취소'}
          </p>
          <p className="msw-sr" role="status">
            {spoken}
          </p>
          <div
            ref={size}
            className="mc-size"
            style={{ left: sel.x, top: sel.y > 30 ? sel.y - 28 : sel.y + 6 }}
          >
            {Math.round(sel.w)} × {Math.round(sel.h)}
          </div>
          {guide && (
            <div
              className="mc-guide"
              style={{ left: guide.x, top: guide.y, width: guide.w, height: guide.h }}
            />
          )}
          {dragging !== 'select' && (
            <>
              {/* 도구를 고르거나 표시를 그리면 손잡이와 이동 테두리를 숨겨 영역을 고정한다. */}
              {!locked && <div className="mc-move" style={R} />}
              {!locked &&
                [
                  [sel.x - grip / 2, sel.y - grip / 2, sel.w + grip, grip],
                  [sel.x - grip / 2, sel.y + sel.h - grip / 2, sel.w + grip, grip],
                  [sel.x - grip / 2, sel.y - grip / 2, grip, sel.h + grip],
                  [sel.x + sel.w - grip / 2, sel.y - grip / 2, grip, sel.h + grip],
                ].map(([left, top, w, h], i) => (
                  <div
                    key={i}
                    className="mc-edge"
                    data-edge=""
                    title="끌어서 이동"
                    style={{ left, top, width: w, height: h }}
                  />
                ))}
              {!locked &&
                handles.map((h) => (
                  <div
                    key={h}
                    className="mc-handle"
                    data-handle={h}
                    style={{
                      left: sel.x + (h.includes('w') ? 0 : h.includes('e') ? sel.w : sel.w / 2),
                      top: sel.y + (h.includes('n') ? 0 : h.includes('s') ? sel.h : sel.h / 2),
                      cursor: `${h}-resize`,
                    }}
                  />
                ))}
              {pointed && <div className="mc-near" style={place(boundsOf(pointed))} />}
              {locked && (
                <Button
                  ref={again}
                  className="mc-again"
                  data-capture-ui=""
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={(e) => reselect(e.detail)}
                >
                  영역 다시 고르기
                </Button>
              )}
              {chosen && knobs(chosen)}
              <div ref={bar} className="mc-bar" role="toolbar" aria-label="캡처 편집" data-capture-ui="">
                <div>
                  {/* disabled는 초점을 잃게 해 다음 Enter가 확인으로 이어질 수 있다. 끝에서도 초점은 버튼에 둔다. */}
                  {button('undo', '실행 취소 (Ctrl+Z)', <Undo2 />, undo, { 'aria-disabled': !canUndo })}
                  {button('redo', '다시 실행 (Ctrl+Shift+Z)', <Redo2 />, redo, {
                    'aria-disabled': !canRedo,
                  })}
                </div>
                <div ref={tools}>
                  {toolButton('mosaic', '모자이크', <MosaicIcon />)}
                  {toolButton('shape', '도형', <ShapeIcon />)}
                  {toolButton('text', '텍스트', <Type />)}
                  {toolButton('pen', '펜', <Pencil />)}
                </div>
                <div>
                  {button('cancel', '취소 (Esc)', <X />, cancel)}
                  {button('save', '저장', <Download />, () => void finish(true), { disabled: busy })}
                  {button('ok', '확인 (Enter)', <Check />, () => void finish(false), {
                    disabled: busy,
                    'aria-busy': busy || undefined,
                    className: 'ok' + (busy ? ' busy' : ''),
                  })}
                </div>
              </div>
              {tool && (
                <fieldset ref={sub} className="mc-sub" aria-label="도구 설정" data-capture-ui="">
                  {tool === 'mosaic' ? (
                    <div className="mc-row">
                      {option('흐림', style.mode === 'blur', '흐림', { mode: 'blur' }, 'mc-word')}
                      {option('모자이크', style.mode === 'pixel', '모자이크', { mode: 'pixel' }, 'mc-word')}
                    </div>
                  ) : (
                    <>
                      {tool === 'shape' && (
                        <div className="mc-row">
                          {shapes.map(([shape, label, Icon]) =>
                            option(label, style.shape === shape, <Icon />, { shape }),
                          )}
                        </div>
                      )}
                      <div className="mc-row">
                        {tool === 'text'
                          ? opens('size', `글자 크기: ${fontNames[style.level]}`, fontNames[style.level])
                          : strokeNames.map((label, level) => {
                              const size = 4 + level * 4
                              const dot = <i style={{ width: size, height: size }} />
                              return option(label, style.level === level, dot, { level }, 'mc-level')
                            })}
                        {opens(
                          'color',
                          `색상: ${colorName}`,
                          <i className="mc-color" data-color={colorName} style={swatch(style.color)} />,
                        )}
                      </div>
                      {open && (
                        <div ref={list} className="mc-list" data-kind={open}>
                          {open === 'color'
                            ? captureColors.map(([color, label]) => {
                                const dot = <i data-color={label} style={swatch(color)} />
                                return option(label, style.color === color, dot, { color }, 'mc-dot')
                              })
                            : fontNames.map((label, level) =>
                                option(label, style.level === level, label, { level }),
                              )}
                        </div>
                      )}
                    </>
                  )}
                </fieldset>
              )}
            </>
          )}
          {text && (
            <input
              ref={field}
              className="mc-text"
              data-capture-ui=""
              // biome-ignore lint/a11y/noAutofocus: 누른 위치에서 바로 입력한다.
              autoFocus
              aria-label="캡처에 넣을 텍스트"
              placeholder="입력 후 Enter"
              value={text.value}
              style={{
                left: text.x,
                top: text.y,
                color: style.color,
                font: fontOf(fs),
                lineHeight: 1.2,
                width: Math.min(Math.max(200, fs * 11), Math.max(80, sel.x + sel.w - text.x)),
                background: style.color === '#FFFFFF' ? 'rgba(34, 37, 64, 0.75)' : undefined,
              }}
              onChange={(e) => setText({ ...text, value: e.target.value })}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return
                if (e.key === 'Enter') {
                  // 초점을 옮기면 onBlur가 글자를 한 번만 남긴다.
                  e.preventDefault()
                  root.current?.focus()
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  e.stopPropagation()
                  // 펼친 목록이 있으면 목록만 닫고 입력을 이어 간다.
                  if (open) {
                    setOpen(null)
                    return
                  }
                  discard.current = true
                  root.current?.focus()
                }
              }}
              onBlur={(e) => {
                if (discard.current) {
                  discard.current = false
                  setText(null)
                } else if (!e.relatedTarget || !(e.relatedTarget as HTMLElement).closest('.mc-sub'))
                  commitText()
              }}
            />
          )}
        </>
      )}
      {note && (
        <div className={'mc-hint' + (note.error ? ' err' : '')} role={note.error ? 'alert' : 'status'}>
          {note.text}
        </div>
      )}
    </div>,
    document.body,
  )
}

function MosaicIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="1" />
      <g fill="currentColor" stroke="none">
        <rect x="3" y="3" width="6" height="6" />
        <rect x="15" y="3" width="6" height="6" />
        <rect x="9" y="9" width="6" height="6" />
        <rect x="3" y="15" width="6" height="6" />
        <rect x="15" y="15" width="6" height="6" />
      </g>
    </svg>
  )
}
