import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

// Saved mockup collections: standalone pages for people to open. Nothing builds, serves or links them in the app.
export const mockups = /^docs\/design\/(?:confirmed-mockups|draft-mockups-[a-z0-9-]+)\.html$/

// Documentation, agent guidance and the tools behind it: none is part of the product build or runtime.
// The product job still runs test:guards and handbook:check for them. Markdown that the pilot image could
// serve needs full checks. List a tool only if no product check, build or deployment uses it.
const guidance = new RegExp(
  '^(?:' +
    [
      String.raw`(?!apps/web/(?:src|product-public)/|sites/landing/)(?:[\w.-]+/)*[\w.-]+\.md`,
      String.raw`\.claude/settings\.json`,
      String.raw`\.github/CODEOWNERS`,
      String.raw`scripts/(?:progress|push-guard|quality|quality-rules|review-hook|todo)\.mjs`,
      String.raw`tests/product/(?:agent-instructions|guards|mockup-check|quality)\.test\.mjs`,
    ].join('|') +
    ')$',
)
// The design guide and the scripts that build or preview it. They need the full design check only.
const design =
  /^(?:docs\/design\/mingle-v1\/[\w./-]+|scripts\/(?:capture|design-screens|handbook|png-optimize|preview)\.mjs)$/

const documentation = (path) => guidance.test(path) || mockups.test(path)

function every(diff, allowed) {
  const records = diff.split('\0')
  if (records.pop() !== '' || records.length === 0 || records.length % 2 !== 0) return false
  for (let i = 0; i < records.length; i += 2) {
    const [modeBefore, modeAfter, , , status] = records[i].split(' ')
    if (!allowed(records[i + 1])) return false
    if (
      !['A :000000 100644', 'M :100644 100644', 'D :100644 000000'].includes(
        `${status} ${modeBefore} ${modeAfter}`,
      )
    )
      return false
  }
  return true
}

export const isDocumentationOnly = (diff) => every(diff, documentation)

// Changes that can move the latency budgets: the app, its packages and dependencies, the measurement.
const performance =
  /^(?:apps\/|packages\/|package\.json$|pnpm-(?:lock|workspace)\.yaml$|tsconfig\.json$|tests\/product\/(?:performance|notice-performance|schedule-performance|db-latency|check|managed-login)\.mjs$|\.node-version$|scripts\/(?:ci-scope|local-runtime)\.mjs$|\.github\/(?:workflows\/product\.yml|actions\/))/
// Changes that can alter what the pilot image contains. App code is built by build:app in every job.
const image =
  /^(?:Dockerfile$|\.dockerignore$|package\.json$|pnpm-(?:lock|workspace)\.yaml$|tsconfig\.json$|apps\/(?:server|web)\/(?:package\.json|tsconfig[\w.-]*\.json|vite\.product\.ts|sample\.sql)$|packages\/[^/]+\/package\.json$|sites\/landing\/|infra\/probe\/|scripts\/ci-scope\.mjs$|\.github\/(?:workflows\/product\.yml|actions\/))/

// Changes that can alter the screens: the web app and landing page, shared UI packages, the server and
// its data and contracts (the layout run starts the real app), dependencies, and the layout run with
// every module it imports. Only these need the second (dark mode, large text) layout profile.
const ui =
  /^(?:apps\/web\/|apps\/server\/(?:src\/|sql\/|sample\.sql$|package\.json$|tsconfig[\w.-]*\.json$)|sites\/landing\/|packages\/(?:ui|themes|icons|assets|design-tokens|contracts)\/|package\.json$|pnpm-(?:lock|workspace)\.yaml$|tsconfig\.json$|tests\/product\/(?:layout|visual[\w-]*|check|appearance|approval-(?:forms|editor)|form-owner|field-alignment|access|managed-login|landing|mail-box|menu-order|notifications|people|home|missed-shifts|auto-clock-out|overtime|fresh-company|password-links|program-files|drive|list-filter)\.mjs$|scripts\/(?:ci-scope|local-runtime)\.mjs$|\.github\/(?:workflows\/product\.yml|actions\/))/

// Which optional checks a list of changed paths needs. An unknown change list needs all of them.
export function scope(diff) {
  if (diff === undefined) return { docsOnly: false, product: true, performance: true, image: true, ui: true }
  const docsOnly = isDocumentationOnly(diff)
  const product = !every(diff, (path) => documentation(path) || design.test(path))
  const records = diff.split('\0')
  const paths = records.filter((_, i) => i % 2 === 1)
  return {
    docsOnly,
    product,
    performance: product && paths.some((path) => performance.test(path)),
    image: product && paths.some((path) => image.test(path)),
    ui: product && paths.some((path) => ui.test(path)),
  }
}

function changes(base) {
  if (!/^[a-f0-9]{40}$/.test(base ?? '')) return undefined
  const git = (...args) =>
    execFileSync('git', args, {
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  try {
    // The first parent of GitHub's test merge must be the base from the event.
    if (git('rev-parse', 'HEAD^1').trim() !== base) return undefined
    return git('diff', '--raw', '--no-renames', '-z', base, 'HEAD', '--')
  } catch {
    return undefined
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { docsOnly, product, performance, image, ui } = scope(changes(process.env.MINGLE_CI_BASE))
  const message = docsOnly
    ? '문서·지침·도구 전용 검사 경로를 적용했습니다.'
    : !product
      ? '통합 설계서 검사 경로를 적용했습니다. 제품 검사는 제품 변경이 없어 건너뜁니다.'
      : '전체 검사 경로를 적용했습니다.' +
        (performance ? '' : ' 응답 시간 측정은 앱 변경이 없어 건너뜁니다.') +
        (image ? '' : ' 시범판 이미지 확인은 이미지 구성 변경이 없어 건너뜁니다.') +
        (ui ? '' : ' 어두운 큰 글자 배치 검사는 화면 변경이 없어 건너뜁니다.')
  console.log(message)
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `docs_only=${docsOnly}\nproduct=${product}\nperformance=${performance}\nimage=${image}\nui=${ui}\n`,
    )
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, message + '\n')
}
