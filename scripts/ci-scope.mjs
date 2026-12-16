import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const markdown = /^(?:README\.md|docs\/(?:[a-z0-9-]+\/)*[a-z0-9-]+\.md)$/

export function isDocumentationOnly(diff) {
  const records = diff.split('\0')
  if (records.pop() !== '' || records.length === 0 || records.length % 2 !== 0) return false
  for (let i = 0; i < records.length; i += 2) {
    const [modeBefore, modeAfter, , , status] = records[i].split(' ')
    if (!markdown.test(records[i + 1]) || modeAfter !== '100644') return false
    if (!((status === 'A' && modeBefore === ':000000') || (status === 'M' && modeBefore === ':100644')))
      return false
  }
  return true
}

function changedOnlyDocumentation(base) {
  if (!/^[a-f0-9]{40}$/.test(base ?? '')) return false
  const git = (...args) =>
    execFileSync('git', args, {
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  try {
    // The first parent of GitHub's test merge must be the base from the event.
    return (
      git('rev-parse', 'HEAD^1').trim() === base &&
      isDocumentationOnly(git('diff', '--raw', '--no-renames', '-z', base, 'HEAD', '--'))
    )
  } catch {
    return false
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const docsOnly = changedOnlyDocumentation(process.env.MINGLE_CI_BASE)
  const message = docsOnly ? '문서 전용 검사 경로를 적용했습니다.' : '전체 검사 경로를 적용했습니다.'
  console.log(message)
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `docs_only=${docsOnly}\n`)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, message + '\n')
}
