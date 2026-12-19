import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

export function isProductUI(path) {
  return /^(apps\/web\/(product\.html|src\/product\/.*\.(css|tsx?))|packages\/(ui|themes|icons|assets|design-tokens)\/src\/.*\.(css|tsx?|svg|woff2?|png|json))$/.test(
    path,
  )
}
export function isSite(path) {
  return /^sites\/[^/]+\/.*\.(html|css|js|tsx?|svg|png|webp|woff2?)$/.test(path)
}
export function screenIds(csv) {
  return new Set([...csv.matchAll(/"screens\/([a-z0-9-]+)-1440\.png"/g)].map((m) => m[1]))
}
export const catalogPath = 'docs/design/mingle-v1/catalog.js'

export function changedScreens(paths, before = '', after = '') {
  const lines = (text) =>
    new Map(
      text
        .split('\n')
        .filter((row) => /^[a-z0-9-]+\|/.test(row))
        .map((row) => [row.split('|')[0], row]),
    )
  const a = lines(before),
    b = lines(after)
  const ids = new Set([...a.keys(), ...b.keys()].filter((id) => a.get(id) !== b.get(id)))
  for (const path of paths) {
    const match = /^docs\/design\/mingle-v1\/screens\/([a-z0-9-]+)-(1440|390)\.png$/.exec(path)
    if (match) ids.add(match[1])
  }
  return ids
}

// Reviewers verify the actual comparison and decision. CI can check their references.
export const fields = ['화면 ID', '기존·변경 비교 시안', '확정 구분', '사용자 확정 범위', '구현 후 검증']
export function checkUIEvidence(paths, body, changed) {
  const product = paths.some(isProductUI)
  const sites = new Set(paths.filter(isSite).map((p) => p.split('/').slice(0, 2).join('/')))
  if (!product && !sites.size) return
  const known = screenIds(
    readFileSync(new URL('../docs/design/mingle-v1/screens.csv', import.meta.url), 'utf8'),
  )
  const lines = (body ?? '').replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)
  const recorded = new Set()
  for (const [index, line] of lines.entries()) {
    if (!line.startsWith('- 화면 ID:')) continue
    for (const [offset, field] of fields.entries()) {
      const prefix = '- ' + field + ':'
      const row = lines[index + offset] ?? ''
      const value = row.slice(prefix.length).trim()
      assert.ok(
        row.startsWith(prefix) &&
          value &&
          !/^(?:-|없음|미정|미확정|TODO|N\/A|대기|예정|미검증|미실행|미완료|실패|확인 예정|검증 예정)(?:$|\s)/i.test(
            value,
          ),
        'PR 화면 기록을 확인하세요 · ' + field,
      )
      if (field === '화면 ID') {
        for (const id of value.split(/\s*,\s*/)) {
          assert.ok(sites.has(id) || (product && (known.has(id) || changed?.has(id))), '화면 ID 확인 · ' + id)
          recorded.add(id)
        }
      }
      if (field === '기존·변경 비교 시안') {
        assert.ok(
          /\b1440(?:px)?\b/.test(value) && /\b390(?:px)?\b/.test(value),
          '비교 시안에 1440px와 390px를 모두 표시하세요.',
        )
        assert.ok(
          /https?:\/\/\S+/.test(value) ||
            /(?:\d{1,2}월\s*\d{1,2}일|\d{4}-\d\d-\d\d)\s+\S+/.test(value.replace(/(?:1440|390)(?:px)?/g, '')),
          '링크 또는 날짜와 시안명을 확인하세요.',
        )
      }
      if (field === '확정 구분')
        assert.ok(['사전 확정', '사후 확인', '사후 재확정'].includes(value), '사용자 확정 구분을 확인하세요.')
    }
  }
  assert.ok(recorded.size, 'PR 양식의 화면 변경 기록을 기능별로 작성하세요.')
  for (const site of sites) assert.ok(recorded.has(site), '공개 사이트 기록 누락 · ' + site)
  if (product) {
    assert.ok(
      [...recorded].some((id) => !sites.has(id)),
      '제품 화면 기록이 필요합니다.',
    )
    if (changed)
      assert.ok(
        [...changed].some((id) => recorded.has(id)),
        '변경한 설계 화면과 PR의 화면 ID가 다릅니다.',
      )
  }
}
