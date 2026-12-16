import assert from 'node:assert/strict'

export function isProductUI(path) {
  return /^(apps\/web\/(product\.html|src\/product\/.*\.(css|tsx))|packages\/(ui|themes|icons|assets|design-tokens)\/src\/.*\.(css|tsx?|svg|woff2?|png|json))$/.test(
    path,
  )
}

// Validate the record, not the user's decision. Reviewers check the linked comparison.
export const fields = ['화면 ID', '기존·변경 비교 시안', '확정 구분', '사용자 확정 범위', '구현 후 검증']

export function checkUIEvidence(paths, body) {
  if (!paths.some((path) => isProductUI(path) || /^sites\/.*\.(html|css|js|tsx?)$/.test(path))) return
  const lines = (body ?? '').replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)
  let count = 0
  for (const [index, line] of lines.entries()) {
    if (!line.startsWith('- 화면 ID:')) continue
    count++
    for (const [offset, field] of fields.entries()) {
      const prefix = '- ' + field + ':'
      const row = lines[index + offset] ?? ''
      const value = row.slice(prefix.length).trim()
      assert.ok(
        row.startsWith(prefix) && value && !/^(?:-|없음|미정|미확정|TODO|N\/A)$/i.test(value),
        'PR 화면 기록을 확인하세요 · ' + field,
      )
      if (field === '기존·변경 비교 시안') {
        assert.ok(
          value.includes('1440') && value.includes('390'),
          '비교 시안에 1440px와 390px를 모두 표시하세요.',
        )
      }
      if (field === '확정 구분') {
        assert.ok(['사전 확정', '사후 재확정'].includes(value), '사용자 확정 구분을 확인하세요.')
      }
    }
  }
  assert.ok(count, 'PR 양식의 화면 변경 기록을 기능별로 작성하세요.')
}
