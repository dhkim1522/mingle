import { createHash } from 'node:crypto'
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// A comparison mockup is made outside the repository, so no pull request check ever sees it. `check` compares
// the copy of the current and proposed screens and leaves a record next to the file. The Stop hook keeps
// Claude Code from ending an answer that hands over a mockup without a valid record.

export const widths = ['1440', '390']
const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')
export const recordOf = (file) => file + '.check.json'

/**
 * Problems of a mockup. `sides`: one entry per captured screen, { scene, side, width, fresh, text: [line] }.
 * `reasons`: { note: reason } as written next to the comparison. `unmarked`: large pictures without a mark.
 * `linked`: files the page loads. The record covers one file, so a linked picture could change after the check.
 */
export function problems({ sides, reasons = {}, unmarked = 0, linked = [] }, isNote) {
  const found = []
  if (!sides.length) found.push('기존·변경 화면 표시(data-mockup)가 없어 비교할 수 없습니다.')
  if (unmarked) found.push(`표시(data-mockup)가 없는 큰 그림이 ${unmarked}개 있습니다.`)
  for (const x of linked) found.push(`${x}: 다른 파일을 연결하지 말고 시안 안에 넣으세요(data: 주소).`)
  for (const s of sides) {
    const at = `${s.scene || '이름 없는 장면'} ${s.side} ${s.width}`
    if (!s.scene || !['before', 'after'].includes(s.side) || !widths.includes(s.width))
      found.push(`${at}: data-scene, data-mockup(before·after), data-width(1440·390)를 확인하세요.`)
    if (s.hidden) found.push(`${at}: 숨겨져 있습니다. 비교 화면은 모두 펼쳐 두세요.`)
    else if (!s.text) found.push(`${at}: 읽은 글자가 없습니다. 그림이면 화면 글자(data-text)를 넣으세요.`)
  }
  for (const scene of new Set(sides.map((s) => s.scene))) {
    const of = (side) => sides.filter((s) => s.scene === scene && s.side === side)
    const fresh = of('after').length > 0 && of('after').every((s) => s.fresh)
    for (const side of fresh ? ['after'] : ['before', 'after'])
      for (const width of widths)
        if (!of(side).some((s) => s.width === width))
          found.push(`${scene}: ${side === 'before' ? '기존' : '변경'} ${width}px 화면이 없습니다.`)
    const notes = (side) => new Set(of(side).flatMap((s) => (s.text ?? []).filter(isNote)))
    const before = notes('before')
    for (const note of notes('after'))
      if (!before.has(note) && (reasons[note] ?? '').trim().length < 10)
        found.push(`${scene}: 새 설명 문구 “${note}”를 지우거나 이유(data-copy-reason)를 적으세요.`)
  }
  return found
}

// Runs in the page. Visible lines of a screen, without names of controls, headings, errors, empty states
// and sample content such as chat messages. Text split over inline elements is one line.
export function screenText(root) {
  const skip =
    'button,a,option,h1,h2,h3,h4,h5,h6,th,legend,summary,script,style,[role=alert],[data-tone=danger],.mg-field-error,.mg-empty,[data-sample]'
  const lines = []
  let line = ''
  const flush = () => {
    const text = line.replace(/\s+/g, ' ').trim()
    if (text) lines.push(text)
    line = ''
  }
  const walk = (node) => {
    if (node.nodeType === 3) {
      line += node.data
      return
    }
    if (node.nodeType !== 1) return
    const style = getComputedStyle(node)
    if (style.display === 'none' || style.visibility === 'hidden') return
    const inline = style.display === 'inline'
    if (!inline || node.localName === 'br') flush()
    if (!node.matches(skip)) for (const child of node.childNodes) walk(child)
    if (!inline) flush()
  }
  walk(root)
  flush()
  return lines
}

/** What the page shows: marked screens with their text, written reasons, and pictures the check cannot judge. */
export async function read(file) {
  const { chromium } = await import('@playwright/test')
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1200 } })
    await page.goto(pathToFileURL(file).href)
    return await page.evaluate((source) => {
      const screenText = new Function('return ' + source)()
      // Icons and avatars stay below this size. A shrunken capture does not.
      const big = (e) => {
        const { width, height } = e.getBoundingClientRect()
        return width > 200 || (width > 100 && height > 100)
      }
      const picture = (e) =>
        e.matches('img,iframe,canvas,video,object,embed') ||
        // A form control's background is its icon, such as the arrow of a select.
        (!e.matches('select,input,textarea,button') && getComputedStyle(e).backgroundImage.includes('url('))
      const large = [...document.body.querySelectorAll('*')].filter((e) => big(e) && picture(e))
      // Text inside a picture is unreadable: it has to come from data-text. Nothing readable is null.
      const text = (e) => {
        if (e.dataset.text !== undefined) return e.dataset.text.trim() ? e.dataset.text.split('\n') : null
        if (large.some((x) => e.contains(x)) || !e.innerText?.trim()) return null
        return screenText(e)
      }
      const sides = [...document.querySelectorAll('[data-mockup]')].map((e) => ({
        scene: e.dataset.scene ?? '',
        side: e.dataset.mockup,
        width: e.dataset.width ?? '',
        fresh: 'fresh' in e.dataset,
        hidden: !e.checkVisibility({ visibilityProperty: true }),
        text: text(e),
      }))
      const reasons = {}
      for (const e of document.querySelectorAll('[data-copy-reason]'))
        if (e.checkVisibility()) reasons[e.dataset.copyReason] = e.innerText.replace(e.dataset.copyReason, '')
      const unmarked = large.filter((e) => !e.closest('[data-mockup]')).length
      const linked = [...document.querySelectorAll('img[src],iframe[src],script[src],link[rel=stylesheet]')]
        .map((e) => e.getAttribute('src') ?? e.getAttribute('href'))
        .filter((x) => !x.startsWith('data:'))
      return { sides, reasons, unmarked, linked, exempt: document.documentElement.dataset.notMockup ?? '' }
    }, screenText.toString())
  } finally {
    await browser.close()
  }
}

/** Why a shared file may not be handed over yet, or null. */
export function unchecked(file) {
  if (!existsSync(file)) return null
  try {
    return JSON.parse(readFileSync(recordOf(file), 'utf8')).sha256 === digest(file)
      ? null
      : '검사한 뒤 내용이 바뀌었습니다'
  } catch {
    return '검사 기록이 없습니다'
  }
}

const tracked = (file) => {
  for (let dir = dirname(file); dir !== dirname(dir); dir = dirname(dir))
    if (existsSync(join(dir, '.git'))) return true
  return false
}

/** HTML files outside any repository that an answer names by absolute path. */
export function sharedPages(message) {
  const text = String(message)
  const start = String.raw`(?:file:\/\/|~(?=\/))?(?:\/(?!\/)|[A-Za-z]:[\\/])`
  const paths = [
    ...(text.match(
      new RegExp(String.raw`(?<![\p{L}\d_./~-])${start}[^\s\x60'"<>()[\]*]*?\.html?(?!\w)`, 'gu'),
    ) ?? []),
    // Quoted paths may hold spaces.
    ...[...text.matchAll(new RegExp(String.raw`([\x60'"])(${start}[^\n\x60'"]*?\.html?)\1`, 'g'))].map(
      (m) => m[2],
    ),
  ]
  const files = paths.flatMap((path) => {
    if (path.startsWith('~')) return join(homedir(), path.slice(1))
    if (!path.startsWith('file:')) return resolve(path)
    try {
      return fileURLToPath(path)
    } catch {
      return [] // Not a valid address, so it opens nothing.
    }
  })
  return [...new Set(files)].filter((file) => !tracked(file))
}

export function hookAnswer(input) {
  const waiting = sharedPages(input.last_assistant_message ?? '')
    .map((file) => [file, unchecked(file)])
    .filter(([, why]) => why)
  if (!waiting.length) return null
  return {
    decision: 'block',
    reason:
      '시안 검사를 거치지 않은 파일을 전달했습니다.\n' +
      waiting.map(([file, why]) => `- ${file}: ${why}`).join('\n') +
      '\n`pnpm run mockup:check <파일>`을 실행해 지적을 고치고, 무엇을 고쳤는지와 경로를 다시 알리세요. ' +
      '새 설명 문구는 먼저 지울 수 있는지 봅니다. 검사할 수 없으면 경로 없이 이유만 알리세요. 기준: .agents/skills/mingle-ui/SKILL.md#시안-검사',
  }
}

async function check(file) {
  const { isNote } = await import('./copy-rules.mjs')
  const page = await read(file)
  const found = page.exempt.trim().length >= 5 ? [] : problems(page, isNote)
  if (found.length) {
    console.error('시안 검사 실패\n' + [...new Set(found)].map((x) => '- ' + x).join('\n'))
    process.exitCode = 1
    return
  }
  writeFileSync(recordOf(file), JSON.stringify({ sha256: digest(file) }) + '\n')
  const kept = Object.keys(page.reasons)
  console.log(
    page.exempt
      ? `시안이 아닌 문서로 기록했습니다: ${page.exempt}`
      : `시안 검사 통과: 화면 ${page.sides.length}개` +
          (kept.length
            ? `, 이유를 적은 새 문구 ${kept.length}개\n${kept.map((x) => '- ' + x).join('\n')}`
            : ''),
  )
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  const target = process.argv.slice(2).find((x) => x !== '--')
  if (target === 'hook') {
    let input
    try {
      input = JSON.parse(readFileSync(0, 'utf8'))
    } catch {
      input = null
    }
    const answer = input && hookAnswer(input)
    if (answer) console.log(JSON.stringify(answer))
  } else if (target && existsSync(target)) await check(resolve(target))
  else {
    console.error('사용법: pnpm run mockup:check <시안 HTML 절대 경로>')
    process.exitCode = 1
  }
}
