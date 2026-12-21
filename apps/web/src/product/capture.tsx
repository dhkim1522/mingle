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
  TriangleAlert,
  Type,
  Undo2,
  X,
} from 'lucide-react'
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import type { UploadFailure } from './files'
import './capture.css'

/** 화면 좌표(CSS px) 기준 사각형 */
type Rect = { x: number; y: number; w: number; h: number }
type Point = [number, number]
type Tool = 'mosaic' | 'shape' | 'text' | 'pen'
type Shape = 'rect' | 'line' | 'arrow' | 'ellipse'
type Mode = 'blur' | 'pixel'
/** clip은 영역 밖으로 나가 지워진 뒤 남은 부분이다. */
type Mark = { clip?: Rect } & (
  | ({ type: 'mosaic'; mode: Mode } & Rect)
  | ({ type: 'rect' | 'ellipse'; color: string; width: number } & Rect)
  | { type: 'line' | 'arrow'; color: string; width: number; from: Point; to: Point }
  | { type: 'pen'; color: string; width: number; points: Point[] }
  | { type: 'text'; color: string; size: number; x: number; y: number; text: string }
)
type Snapshot = { sel: Rect | null; marks: Mark[] }
/** 영역을 끄는 동안의 마지막 영역과 남은 표시 */
type Trim = { last: Rect; marks: Mark[]; cut: boolean }
type Drag =
  | { kind: 'select'; from: Point; previous: Rect | null }
  | ({ kind: 'move'; from: Point; sel: Rect } & Trim)
  | ({ kind: 'resize'; from: Point; sel: Rect; handle: string } & Trim)
  | { kind: 'draw'; from: Point }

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

/** 표시가 차지하는 자리(선 굵기 포함) */
function boundsOf(m: Mark): Rect {
  if (m.type === 'mosaic') return m
  if (m.type === 'text') {
    const ctx = document.createElement('canvas').getContext('2d')
    if (ctx) ctx.font = fontOf(m.size)
    const w = ctx?.measureText(m.text).width ?? m.size * m.text.length
    return { x: m.x, y: m.y, w, h: m.size * 1.25 }
  }
  const points: Point[] =
    m.type === 'pen'
      ? m.points
      : 'to' in m
        ? [m.from, m.to]
        : [
            [m.x, m.y],
            [m.x + m.w, m.y + m.h],
          ]
  const pad = m.width / 2 + (m.type === 'arrow' ? headOf(m.width) / 2 : 0)
  let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of points) {
    l = Math.min(l, x)
    t = Math.min(t, y)
    r = Math.max(r, x)
    b = Math.max(b, y)
  }
  return { x: l - pad, y: t - pad, w: r - l + pad * 2, h: b - t + pad * 2 }
}

/** 영역을 from에서 to로 바꿀 때 밖으로 나간 표시 부분을 지운다. */
function trim(marks: Mark[], from: Rect, to: Rect) {
  let cut = false
  const kept = marks.flatMap((m) => {
    // 원래 보이던 부분만 비교한다. 선 굵기처럼 처음부터 영역 밖이던 부분은 나간 것으로 보지 않는다.
    const bounds = boundsOf(m)
    const own = m.clip ? overlap(bounds, m.clip) : bounds
    const seen = own && overlap(own, from)
    if (!seen) return [m]
    const rest = overlap(seen, to)
    // 배율이 높은 화면은 1px보다 조금씩 움직이므로 계산 오차만 넘긴다.
    if (rest && rest.w > seen.w - 0.01 && rest.h > seen.h - 0.01) return [m]
    cut = true
    if (!rest) return []
    const next = { ...m, clip: rest }
    // 가린 내용은 그대로이므로 줄인 그림을 다시 만들지 않는다.
    const small = shrunk.get(m)
    if (small) shrunk.set(next, small)
    return [next]
  })
  return { marks: kept, cut }
}

function paintMosaic(
  ctx: CanvasRenderingContext2D,
  base: HTMLCanvasElement,
  scale: number,
  m: Rect & { mode: Mode },
) {
  const cell = m.mode === 'blur' ? 9 : 12
  const tw = Math.max(1, Math.ceil(m.w / cell))
  const th = Math.max(1, Math.ceil(m.h / cell))
  let cached = shrunk.get(m)
  if (!cached || cached.scale !== scale) {
    cached = { scale, small: shrink(base, m.x * scale, m.y * scale, m.w * scale, m.h * scale, tw, th) }
    shrunk.set(m, cached)
  }
  const small = cached.small
  ctx.save()
  ctx.beginPath()
  ctx.rect(m.x, m.y, m.w, m.h)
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
    // 가장자리까지 흐리게 보이도록 한 칸 넓혀 그린 뒤 잘라 낸다.
    if ('filter' in ctx) ctx.filter = 'blur(6px)'
    ctx.drawImage(small, m.x - cell / 2, m.y - cell / 2, m.w + cell, m.h + cell)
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
    if (m.clip) {
      ctx.beginPath()
      ctx.rect(m.clip.x, m.clip.y, m.clip.w, m.clip.h)
      ctx.clip()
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

/** 첨부 한도(5MB) */
const captureLimit = 5242880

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
  for (let tries = 0; fit && blob.size > captureLimit && tries < 3; tries++) {
    factor *= Math.sqrt(captureLimit / blob.size) * 0.9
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
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 30000)
  return true
}

/** 밍글 화면을 그림으로 옮긴다. 화면 공유 권한을 요청하지 않으며 밍글 밖은 담지 않는다. */
export async function snapshotScreen() {
  const { domToCanvas } = await import('modern-screenshot')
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

type Failure = { failure: UploadFailure; error: string }
const failureText: Record<Exclude<UploadFailure, 'other'>, [string, string]> = {
  network: ['인터넷 연결이 끊겨 첨부하지 못했어요.', '연결을 확인한 뒤 다시 시도해 주세요.'],
  server: [
    '밍글 서버 문제로 첨부하지 못했어요.',
    '잠시 뒤 다시 시도해 주세요. 계속되면 관리자에게 알려 주세요.',
  ],
  size: ['그림이 5MB를 넘어 첨부하지 못했어요.', '영역을 조금 줄인 뒤 다시 시도해 주세요.'],
  rejected: ['이미지의 안전 여부를 확인하지 못했어요.', '다시 시도해 주세요.'],
  permission: [
    '이 대화방에 파일을 올릴 권한이 없어요.',
    '대화방 관리자에게 문의해 주세요. 그림은 PNG로 저장해 둘 수 있어요.',
  ],
}
const cutNote = { text: '영역 밖으로 나간 표시를 지웠어요.', undo: true }

type Props = {
  base: HTMLCanvasElement
  scale: number
  /** 키보드로 열면 미리 골라 둘 영역(화면 좌표). 초점은 이 영역에 둔다. */
  initial?: Rect
  onCancel: () => void
  /**
   * 결과 이미지를 첨부한다. 성공하면 호출한 쪽이 편집 창을 닫고, 실패하면 까닭을 돌려주고 편집 창은 그대로 남는다.
   * 올리는 중에 취소했으면 cancelled()가 true이고 결과를 첨부하지 않는다.
   */
  onConfirm: (blob: Blob, cancelled: () => boolean) => Promise<Failure | undefined>
  /** 닫은 뒤 초점을 돌려줄 버튼 */
  returnFocus?: () => HTMLElement | null
}

/** 키보드로 영역을 옮기거나 크기를 바꿀 때 한 번에 움직이는 거리(px) */
const keyStep = 10

export function CaptureEditor({ base, scale, initial, onCancel, onConfirm, returnFocus }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const view = useRef<HTMLCanvasElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const sub = useRef<HTMLFieldSetElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  // 글자 입력을 Esc로 취소하면 초점이 떠날 때 글자를 남기지 않는다.
  const discard = useRef(false)
  const area = useRef<HTMLDivElement>(null)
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
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; error?: boolean; undo?: boolean } | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  // 옵션 상자에서 펼친 목록
  const [open, setOpen] = useState<'color' | 'size' | null>(null)
  // 키보드로 바꾼 영역 크기를 화면 읽기 기능에 알린다.
  const [spoken, setSpoken] = useState('')
  const width = base.width / scale
  const height = base.height / scale
  const narrow = width < 600

  useEffect(() => {
    Object.assign(remembered, style)
  }, [style])
  useEffect(() => {
    // 편집 화면 뒤의 밍글 화면은 화면 읽기와 Tab 이동에서 제외한다.
    const others = [...document.body.children].filter(
      (node): node is HTMLElement => node instanceof HTMLElement && node !== root.current && !node.inert,
    )
    for (const node of others) node.inert = true
    const previous = document.activeElement
    ;(area.current ?? root.current)?.focus()
    const back = returnFocus
    return () => {
      for (const node of others) node.inert = false
      const target = back?.() ?? previous
      if (target instanceof HTMLElement) target.focus({ preventScroll: true })
    }
  }, [])
  useEffect(() => {
    // 실패 안내는 다시 시도할 때까지 남긴다.
    if (!note || note.error || note.undo || busy) return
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
    const sw = sub.current?.offsetWidth ?? 0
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
    if (sub.current) {
      sub.current.style.left = `${clamp(x + tw - sw, edge, width - sw - edge)}px`
      const top = below ? y + th + 6 : y - sh
      sub.current.style.top = `${top}px`
      // 펼친 목록은 아래에 두고, 자리가 없을 때만 위로 연다.
      const drop = (list.current?.offsetHeight ?? 0) + 6
      const up = top + sub.current.offsetHeight + drop > height - 4 && top - drop >= 4
      sub.current.classList.toggle('up', up)
    }
    if (card.current) {
      const cw = card.current.offsetWidth
      const ch = card.current.offsetHeight
      const top = below ? y + th + 6 + sh : y - sh - ch - 6
      card.current.style.left = `${clamp(x + tw - cw, edge, width - cw - edge)}px`
      card.current.style.top = `${clamp(top, 4, height - ch - 4)}px`
    }
  })

  const clearCutNote = () => setNote((n) => (n?.undo ? null : n))
  function record(next: Snapshot) {
    setHistory((h) => ({ list: [...h.list.slice(0, h.at + 1), next], at: h.at + 1 }))
  }
  function restore(at: number) {
    const s = history.list[at]
    if (!s) return
    setSel(s.sel)
    setMarks(s.marks)
    setText(null)
    clearCutNote()
    setHistory((h) => ({ ...h, at }))
  }
  const undo = () => history.at > 0 && restore(history.at - 1)
  const redo = () => history.at < history.list.length - 1 && restore(history.at + 1)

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

  function down(e: ReactPointerEvent<HTMLDivElement>) {
    if (busy || e.button > 0) return
    const target = e.target as HTMLElement
    if (target.closest('[data-capture-ui]')) return
    e.preventDefault()
    clearCutNote()
    if (open) {
      setOpen(null)
      return
    }
    if (text) {
      commitText()
      return
    }
    const p = point(e)
    const edge = target.closest('[data-edge]')
    const handle = target.closest<HTMLElement>('[data-handle]')?.dataset.handle
    const start = (d: Drag) => {
      drag.current = d
      setDragging(d.kind)
      e.currentTarget.setPointerCapture(e.pointerId)
    }
    const kept = { marks, cut: false }
    if (sel && handle) return start({ kind: 'resize', from: p, sel, handle, last: sel, ...kept })
    if (sel && (edge || (!tool && inside(p, sel))))
      return start({ kind: 'move', from: p, sel, last: sel, ...kept })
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
      if (tool === 'mosaic') setDraft({ type: 'mosaic', mode: style.mode, ...box })
      else if (tool === 'pen') setDraft({ type: 'pen', ...line, points: [p] })
      else if (shape === 'line' || shape === 'arrow') setDraft({ type: shape, ...line, from: p, to: p })
      else setDraft({ type: shape, ...line, ...box })
      return start({ kind: 'draw', from: p })
    }
    start({ kind: 'select', from: p, previous: sel })
    setSel({ x: p[0], y: p[1], w: 0, h: 0 })
  }

  // 표시는 화면 위 제자리에 두고 영역만 바꾼다. 영역 밖으로 나간 표시는 바로 지운다.
  function reshape(d: Trim, next: Rect) {
    const kept = trim(d.marks, d.last, next)
    d.last = next
    setSel(next)
    if (!kept.cut) return
    d.marks = kept.marks
    d.cut = true
    setMarks(kept.marks)
  }

  function move(e: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d) return
    const p = point(e)
    if (d.kind === 'select') {
      setSel({
        x: Math.min(d.from[0], p[0]),
        y: Math.min(d.from[1], p[1]),
        w: Math.abs(p[0] - d.from[0]),
        h: Math.abs(p[1] - d.from[1]),
      })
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
      reshape(d, { x: l, y: t, w: r - l, h: b - t })
    } else if (d.kind === 'move') {
      const s = d.sel
      const dx = clamp(p[0] - d.from[0], -s.x, width - s.x - s.w)
      const dy = clamp(p[1] - d.from[1], -s.y, height - s.y - s.h)
      reshape(d, { ...s, x: s.x + dx, y: s.y + dy })
    } else if (sel) {
      const q: Point = [clamp(p[0], sel.x, sel.x + sel.w), clamp(p[1], sel.y, sel.y + sel.h)]
      const [ox, oy] = d.from
      setDraft((m) => {
        if (!m || m.type === 'text') return m
        if (m.type === 'pen') return { ...m, points: [...m.points, q] }
        if ('to' in m) return { ...m, to: q }
        return {
          ...m,
          x: Math.min(ox, q[0]),
          y: Math.min(oy, q[1]),
          w: Math.abs(q[0] - ox),
          h: Math.abs(q[1] - oy),
        }
      })
    }
  }

  function up() {
    const d = drag.current
    if (!d) return
    drag.current = null
    setDragging(null)
    if (d.kind === 'select') {
      if (!sel || sel.w < minimum || sel.h < minimum) setSel(d.previous)
      else {
        setMarks([])
        record({ sel, marks: [] })
      }
    } else if (d.kind === 'move' || d.kind === 'resize') {
      if (d.cut || JSON.stringify(d.last) !== JSON.stringify(d.sel)) record({ sel: d.last, marks: d.marks })
      if (d.cut) setNote(cutNote)
    } else if (draft && sel) {
      setDraft(null)
      const mark = draft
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
    if (!sel || busy) return
    const current = text
    if (current) commitText(current)
    const extra = textMark(current)
    const all = extra ? [...marks, extra] : marks
    setBusy(true)
    setOpen(null)
    setFailure(null)
    setNote(save ? null : { text: '이미지를 올리는 중…' })
    try {
      const blob = await exportPng(base, scale, sel, all, !save)
      if (closed.current) return
      if (save) {
        if (await savePng(blob, captureName())) setNote({ text: 'PNG로 저장했어요.' })
      } else {
        const failed = await onConfirm(blob, () => closed.current)
        if (!failed || closed.current) return
        setNote(null)
        setFailure(failed)
        // 잠긴 확인 버튼에서 잃은 초점을 돌려 Enter로 다시 시도할 수 있게 한다.
        if (document.activeElement === document.body) root.current?.focus({ preventScroll: true })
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
  function nudge(key: string, resize: boolean) {
    if (!sel || busy) return false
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
    const kept = trim(marks, sel, next)
    setSel(next)
    setMarks(kept.marks)
    record({ sel: next, marks: kept.marks })
    if (kept.cut) setNote(cutNote)
    else clearCutNote()
    // 같은 크기가 이어져도 다시 읽히도록 끝 공백을 번갈아 붙인다.
    setSpoken((last) => `${Math.round(next.w)} × ${Math.round(next.h)}${last.endsWith(' ') ? '' : ' '}`)
    return true
  }

  function keys(e: ReactKeyboardEvent<HTMLDivElement>) {
    // 편집 중 누른 키는 뒤에 있는 밍글 화면의 단축키로 넘기지 않는다.
    e.stopPropagation()
    if (e.target === field.current) return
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
            드래그해서 캡처할 영역을 고르세요. Esc 취소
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
            화살표로 옮기고 Shift+화살표로 크기를 바꿔요. Enter 확인, Esc 취소
          </p>
          <p className="msw-sr" role="status">
            {spoken}
          </p>
          <div className="mc-size" style={{ left: sel.x, top: sel.y > 30 ? sel.y - 28 : sel.y + 6 }}>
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
              {!tool && <div className="mc-move" style={R} />}
              {[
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
              {handles.map((h) => (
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
              <div ref={bar} className="mc-bar" role="toolbar" aria-label="캡처 편집" data-capture-ui="">
                <div>
                  {button('undo', '실행 취소 (Ctrl+Z)', <Undo2 />, undo, { disabled: history.at <= 0 })}
                  {button('redo', '다시 실행 (Ctrl+Shift+Z)', <Redo2 />, redo, {
                    disabled: history.at >= history.list.length - 1,
                  })}
                </div>
                <div>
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
                        <span className="mc-gap" />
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
              {failure && (
                <div ref={card} className="mc-fail" role="alert" data-capture-ui="">
                  <b>
                    <TriangleAlert />
                    {failure.failure === 'other'
                      ? '이미지를 첨부하지 못했어요.'
                      : failureText[failure.failure][0]}
                  </b>
                  <p>{failure.failure === 'other' ? failure.error : failureText[failure.failure][1]}</p>
                  {failure.failure === 'permission' ? (
                    <Button variant="secondary" size="sm" onClick={() => void finish(true)}>
                      <Download />
                      PNG로 저장
                    </Button>
                  ) : (
                    <Button variant="secondary" size="sm" onClick={() => void finish(false)}>
                      <RotateCw />
                      다시 시도
                    </Button>
                  )}
                </div>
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
        <div
          className={'mc-hint' + (note.error ? ' err' : '')}
          role={note.error ? 'alert' : 'status'}
          data-capture-ui={note.undo ? '' : undefined}
        >
          {note.text}
          {note.undo && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                undo()
                root.current?.focus({ preventScroll: true })
              }}
            >
              실행 취소
            </Button>
          )}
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
