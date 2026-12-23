import { Check, Download, Pencil, Redo2, Square, Type, Undo2, X } from 'lucide-react'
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
import './capture.css'

/** 화면 좌표(CSS px) 기준 사각형 */
type Rect = { x: number; y: number; w: number; h: number }
type Point = [number, number]
type Tool = 'mosaic' | 'rect' | 'text' | 'pen'
type Mode = 'blur' | 'pixel'
type Mark =
  | ({ type: 'mosaic'; mode: Mode } & Rect)
  | ({ type: 'rect'; color: string; width: number } & Rect)
  | { type: 'pen'; color: string; width: number; points: Point[] }
  | { type: 'text'; color: string; size: number; x: number; y: number; text: string }
type Snapshot = { sel: Rect | null; marks: Mark[] }
type Drag =
  | { kind: 'select'; from: Point; previous: Rect | null }
  | { kind: 'move'; from: Point; sel: Rect }
  | { kind: 'resize'; from: Point; sel: Rect; handle: string }
  | { kind: 'draw'; from: Point }

export const captureColors = [
  ['#D94763', '빨강'],
  ['#F08A24', '주황'],
  ['#F5C400', '노랑'],
  ['#1E9E6A', '초록'],
  ['#2F6FEB', '파랑'],
  ['#222540', '검정'],
  ['#FFFFFF', '흰색'],
] as const
const strokes = [2, 4, 7]
const fontSizes = [15, 20, 28]
const minimum = 16
const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const
// 같은 탭에서 다시 캡처하면 직전에 고른 색·굵기·가리기 방식을 이어서 쓴다.
const remembered = { color: captureColors[0][0] as string, level: 1, mode: 'blur' as Mode }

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
    if (m.type === 'mosaic') paintMosaic(ctx, base, scale, m)
    else if (m.type === 'rect') {
      ctx.strokeStyle = m.color
      ctx.lineWidth = m.width
      ctx.lineJoin = 'round'
      ctx.strokeRect(m.x, m.y, m.w, m.h)
    } else if (m.type === 'pen') {
      ctx.strokeStyle = m.color
      ctx.lineWidth = m.width
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.beginPath()
      for (const [n, [x, y]] of m.points.entries()) n ? ctx.lineTo(x, y) : ctx.moveTo(x, y)
      ctx.stroke()
    } else {
      ctx.save()
      ctx.font = fontOf(m.size)
      ctx.textBaseline = 'top'
      ctx.fillStyle = m.color
      if (m.color === '#FFFFFF') {
        ctx.shadowColor = 'rgba(20, 22, 40, 0.75)'
        ctx.shadowBlur = 3
      }
      ctx.fillText(m.text, m.x, m.y)
      ctx.restore()
    }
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
  const sub = useRef<HTMLFieldSetElement>(null)
  const field = useRef<HTMLInputElement>(null)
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
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null)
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
    if (!note || note.error || busy) return
    const t = window.setTimeout(() => setNote(null), 2800)
    return () => window.clearTimeout(t)
  }, [note, busy])

  useLayoutEffect(() => {
    const ctx = view.current?.getContext('2d')
    if (!ctx) return
    paint(ctx, base, scale, draft ? [...marks, draft] : marks, sel ?? undefined)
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
      sub.current.style.top = `${below ? y + th + 6 : y - sh}px`
    }
  })

  function record(next: Snapshot) {
    setHistory((h) => ({ list: [...h.list.slice(0, h.at + 1), next], at: h.at + 1 }))
  }
  function restore(at: number) {
    const s = history.list[at]
    if (!s) return
    setSel(s.sel)
    setMarks(s.marks)
    setText(null)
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
    if (sel && handle) return start({ kind: 'resize', from: p, sel, handle })
    if (sel && (edge || (!tool && inside(p, sel)))) return start({ kind: 'move', from: p, sel })
    if (sel && tool) {
      if (!inside(p, sel)) return
      if (tool === 'text') {
        const size = fontSizes[style.level]
        setText({ x: p[0], y: clamp(p[1] - size / 2, sel.y, sel.y + sel.h - size), value: '' })
        return
      }
      setDraft(
        tool === 'pen'
          ? { type: 'pen', color: style.color, width: strokes[style.level], points: [p] }
          : tool === 'rect'
            ? { type: 'rect', color: style.color, width: strokes[style.level], x: p[0], y: p[1], w: 0, h: 0 }
            : { type: 'mosaic', mode: style.mode, x: p[0], y: p[1], w: 0, h: 0 },
      )
      return start({ kind: 'draw', from: p })
    }
    start({ kind: 'select', from: p, previous: sel })
    setSel({ x: p[0], y: p[1], w: 0, h: 0 })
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
      setSel({ x: l, y: t, w: r - l, h: b - t })
    } else if (d.kind === 'move') {
      const s = d.sel
      const dx = clamp(p[0] - d.from[0], -s.x, width - s.x - s.w)
      const dy = clamp(p[1] - d.from[1], -s.y, height - s.y - s.h)
      // 표시는 화면 위 제자리에 두고 영역만 옮긴다. 모자이크가 가린 내용이 드러나지 않는다.
      setSel({ ...s, x: s.x + dx, y: s.y + dy })
    } else if (sel) {
      const q: Point = [clamp(p[0], sel.x, sel.x + sel.w), clamp(p[1], sel.y, sel.y + sel.h)]
      const [ox, oy] = d.from
      setDraft((m) => {
        if (!m || m.type === 'text') return m
        if (m.type === 'pen') return { ...m, points: [...m.points, q] }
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
      if (sel && JSON.stringify(sel) !== JSON.stringify(d.sel)) record({ sel, marks })
    } else if (draft && sel) {
      setDraft(null)
      const mark = draft
      const tiny =
        mark.type === 'pen' ? mark.points.length < 2 : mark.type !== 'text' && (mark.w < 4 || mark.h < 4)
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
    const list = extra ? [...marks, extra] : marks
    setBusy(true)
    setNote(save ? null : { text: '이미지를 올리는 중…' })
    try {
      const blob = await exportPng(base, scale, sel, list, !save)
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
    if (text) commitText()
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
    const mod = e.ctrlKey || e.metaKey
    if (e.target === area.current && !mod && !e.altKey && nudge(e.key, e.shiftKey)) {
      e.preventDefault()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      cancel()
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
  function pick(next: Partial<typeof style>, detail: number) {
    setStyle((s) => ({ ...s, ...next }))
    // 입력 중인 글자는 확정하지 않고 바로 새 색·크기를 보여 준다.
    if (text) requestAnimationFrame(() => field.current?.focus())
    else refocus(detail)
  }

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
      icon,
      () => {
        if (text) commitText()
        setTool(tool === key ? null : key)
      },
      { 'aria-pressed': tool === key, className: tool === key ? 'on' : undefined },
    )
  const fs = fontSizes[style.level]

  return createPortal(
    <div
      ref={root}
      className={
        'mc-capture' +
        (narrow ? ' narrow' : '') +
        (width < 380 ? ' tight' : '') +
        (width < 340 ? ' tiny' : '')
      }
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
            화살표로 옮기고 Shift+화살표로 크기를 변경해요. Enter 확인, Esc 취소
          </p>
          <p className="msw-sr" role="status">
            {spoken}
          </p>
          <div className="mc-size" style={{ left: sel.x, top: sel.y > 30 ? sel.y - 28 : sel.y + 6 }}>
            {Math.round(sel.w)} × {Math.round(sel.h)}
          </div>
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
                  {toolButton('rect', '사각형', <Square />)}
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
                    (
                      [
                        ['blur', '흐림'],
                        ['pixel', '모자이크'],
                      ] as const
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        className={'mc-word' + (style.mode === mode ? ' on' : '')}
                        aria-pressed={style.mode === mode}
                        onClick={(e) => pick({ mode }, e.detail)}
                      >
                        {label}
                      </button>
                    ))
                  ) : (
                    <>
                      {captureColors.map(([color, label]) => (
                        <button
                          key={color}
                          type="button"
                          className={'mc-dot' + (style.color === color ? ' on' : '')}
                          title={label}
                          aria-label={label}
                          aria-pressed={style.color === color}
                          style={{ ['--c' as string]: color }}
                          onPointerDown={(e) => e.preventDefault()}
                          onClick={(e) => pick({ color }, e.detail)}
                        >
                          <i />
                        </button>
                      ))}
                      <span className="mc-sep" />
                      {(tool === 'text' ? ['작게', '보통', '크게'] : ['가늘게', '보통', '굵게']).map(
                        (label, level) => (
                          <button
                            key={label}
                            type="button"
                            className={'mc-level' + (style.level === level ? ' on' : '')}
                            title={tool === 'text' ? `글씨 ${label}` : label}
                            aria-label={tool === 'text' ? `글씨 ${label}` : label}
                            aria-pressed={style.level === level}
                            onPointerDown={(e) => e.preventDefault()}
                            onClick={(e) => pick({ level }, e.detail)}
                          >
                            {tool === 'text' ? (
                              <b style={{ fontSize: [12, 16, 21][level] }}>가</b>
                            ) : (
                              <i style={{ height: strokes[level] }} />
                            )}
                          </button>
                        ),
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
                  e.preventDefault()
                  commitText()
                  root.current?.focus()
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  e.stopPropagation()
                  setText(null)
                  root.current?.focus()
                }
              }}
              onBlur={(e) => {
                if (!e.relatedTarget || !(e.relatedTarget as HTMLElement).closest('.mc-sub')) commitText()
              }}
            />
          )}
        </>
      )}
      {note && (
        <p className={'mc-hint' + (note.error ? ' err' : '')} role={note.error ? 'alert' : 'status'}>
          {note.text}
        </p>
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
