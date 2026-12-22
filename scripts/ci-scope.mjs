import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

// Documentation and agent guidance: neither is part of the product build or runtime.
const guidance = new RegExp(
  '^(?:' +
    [
      String.raw`(?:README|AGENTS|CLAUDE)\.md`,
      String.raw`docs/(?:[a-z0-9-]+/)*[a-z0-9-]+\.md`,
      String.raw`\.agents/skills/[a-z0-9-]+/SKILL\.md`,
      String.raw`\.claude/(?:skills/[a-z0-9-]+/SKILL\.md|agents/[a-z0-9-]+\.md|settings\.json)`,
      String.raw`\.github/(?:CODEOWNERS|pull_request_template\.md)`,
    ].join('|') +
    ')$',
)

export function isDocumentationOnly(diff) {
  const records = diff.split('\0')
  if (records.pop() !== '' || records.length === 0 || records.length % 2 !== 0) return false
  for (let i = 0; i < records.length; i += 2) {
    const [modeBefore, modeAfter, , , status] = records[i].split(' ')
    if (!guidance.test(records[i + 1]) || modeAfter !== '100644') return false
    if (!((status === 'A' && modeBefore === ':000000') || (status === 'M' && modeBefore === ':100644')))
      return false
  }
  return true
}

// Changes that can move the latency budgets: the app, its packages and dependencies, the measurement.
const performance =
  /^(?:apps\/|packages\/|package\.json$|pnpm-(?:lock|workspace)\.yaml$|tsconfig\.json$|tests\/product\/(?:performance|schedule-performance|db-latency|check|managed-login)\.mjs$|\.node-version$|scripts\/(?:ci-scope|local-runtime)\.mjs$|\.github\/(?:workflows\/product\.yml|actions\/))/
// Changes that can alter what the pilot image contains. App code is built by build:app in every job.
const image =
  /^(?:Dockerfile$|\.dockerignore$|package\.json$|pnpm-(?:lock|workspace)\.yaml$|tsconfig\.json$|apps\/(?:server|web)\/(?:package\.json|tsconfig[\w.-]*\.json|vite\.product\.ts|sample\.sql)$|packages\/[^/]+\/package\.json$|sites\/landing\/|infra\/probe\/|scripts\/ci-scope\.mjs$|\.github\/(?:workflows\/product\.yml|actions\/))/

// Changes that can alter the screens: the web app and landing page, shared UI packages, the server and
// its data and contracts (the layout run starts the real app), dependencies, and the layout run with
// every module it imports. Only these need the second (dark mode, large text) layout profile.
const ui =
  /^(?:apps\/web\/|apps\/server\/(?:src\/|sql\/|sample\.sql$|package\.json$|tsconfig[\w.-]*\.json$)|sites\/landing\/|packages\/(?:ui|themes|icons|assets|design-tokens|contracts)\/|package\.json$|pnpm-(?:lock|workspace)\.yaml$|tsconfig\.json$|tests\/product\/(?:layout|visual[\w-]*|check|appearance|approval-(?:forms|editor)|form-owner|access|managed-login|landing|notifications)\.mjs$|scripts\/(?:ci-scope|local-runtime)\.mjs$|\.github\/(?:workflows\/product\.yml|actions\/))/

// Which optional checks a list of changed paths needs. An unknown change list needs all of them.
export function scope(diff) {
  const docsOnly = diff !== undefined && isDocumentationOnly(diff)
  if (diff === undefined) return { docsOnly, performance: true, image: true, ui: true }
  const records = diff.split('\0')
  const paths = records.filter((_, i) => i % 2 === 1)
  return {
    docsOnly,
    performance: !docsOnly && paths.some((path) => performance.test(path)),
    image: !docsOnly && paths.some((path) => image.test(path)),
    ui: !docsOnly && paths.some((path) => ui.test(path)),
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
  const { docsOnly, performance, image, ui } = scope(changes(process.env.MINGLE_CI_BASE))
  const message = docsOnly
    ? '문서·지침 전용 검사 경로를 적용했습니다.'
    : '전체 검사 경로를 적용했습니다.' +
      (performance ? '' : ' 응답 시간 측정은 앱 변경이 없어 건너뜁니다.') +
      (image ? '' : ' 시범판 이미지 확인은 이미지 구성 변경이 없어 건너뜁니다.') +
      (ui ? '' : ' 어두운 큰 글자 배치 검사는 화면 변경이 없어 건너뜁니다.')
  console.log(message)
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `docs_only=${docsOnly}\nperformance=${performance}\nimage=${image}\nui=${ui}\n`,
    )
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, message + '\n')
}
