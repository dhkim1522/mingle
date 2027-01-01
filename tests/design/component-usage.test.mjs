import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'

// Product screens use the shared controls from @mingle/ui and colours from design tokens. Existing
// exceptions are counted per file below and may only go down: a new raw control or hard-coded colour fails,
// and removing one asks to lower its count so the allowance never grows back unnoticed.
const rules = {
  control: {
    files: 'apps/web/src/product/*.tsx',
    // Hidden fields carry form data, not UI, and have no shared component.
    pattern: /<(?:button|input|select|textarea)(?=[\s>])(?![^>]*type="hidden")/g,
    advice: '@mingle/ui의 Button·IconButton·Input·Select·Textarea·Checkbox·Radio를 쓰세요',
    allowed: {
      'apps/web/src/product/account-policy.tsx': 1,
      'apps/web/src/product/account-security.tsx': 1,
      'apps/web/src/product/admin-catalog.tsx': 1,
      'apps/web/src/product/admin-groups.tsx': 1,
      'apps/web/src/product/admin.tsx': 6,
      'apps/web/src/product/bulk-accounts.tsx': 1,
      'apps/web/src/product/business-approvals.tsx': 2,
      'apps/web/src/product/business-form-fields.tsx': 2,
      'apps/web/src/product/business-forms.tsx': 1,
      'apps/web/src/product/business-leave.tsx': 1,
      'apps/web/src/product/business-policies.tsx': 2,
      'apps/web/src/product/capture.tsx': 4,
      'apps/web/src/product/company-calendar.tsx': 2,
      'apps/web/src/product/company-logo.tsx': 1,
      'apps/web/src/product/controls.tsx': 1,
      'apps/web/src/product/credentials.tsx': 3,
      'apps/web/src/product/files.tsx': 3,
      'apps/web/src/product/inbox.tsx': 3,
      'apps/web/src/product/issued-accounts.tsx': 1,
      // The hidden file chooser. There is no shared file field.
      'apps/web/src/product/my-profile.tsx': 1,
      'apps/web/src/product/notification-settings.tsx': 2,
      'apps/web/src/product/password-links.tsx': 2,
      'apps/web/src/product/platform-data.tsx': 1,
      'apps/web/src/product/platform.tsx': 2,
      'apps/web/src/product/preferences.tsx': 2,
      'apps/web/src/product/presence.tsx': 1,
      'apps/web/src/product/staff-attendance.tsx': 3,
      'apps/web/src/product/staff-hr.tsx': 1,
      'apps/web/src/product/workspace-chat.tsx': 3,
      'apps/web/src/product/workspace-invite.tsx': 1,
      'apps/web/src/product/workspace-notice.tsx': 3,
      'apps/web/src/product/workspace-room-menu.tsx': 5,
      'apps/web/src/product/workspace-search.tsx': 2,
      'apps/web/src/product/workspace-tasks.tsx': 7,
      'apps/web/src/product/workspace.tsx': 7,
    },
  },
  time: {
    files: 'apps/web/src/product/*.tsx',
    pattern: /type=(?:"time"|\{?'time')/g,
    advice: '시각은 @mingle/ui의 TimeInput으로 받으세요',
    allowed: {},
  },
  colour: {
    files: 'apps/web/src/product/*.{css,tsx}',
    // Hex, functional (rgb(), hsl(), oklch()) and the named colours white and black.
    pattern: /#[0-9a-fA-F]{3,8}\b(?![-\w])|\b(?:rgba?|hsla?|oklch)\(|(?<![-\w])(?:white|black)(?![-\w])/g,
    advice: 'packages/design-tokens·themes의 색 토큰(var(--…))을 쓰세요',
    allowed: {
      'apps/web/src/product/board.css': 4,
      'apps/web/src/product/capture.css': 8,
      'apps/web/src/product/capture.tsx': 10,
      'apps/web/src/product/inbox.css': 3,
      'apps/web/src/product/preferences.css': 13,
      'apps/web/src/product/product.css': 5,
      'apps/web/src/product/workspace-chat.css': 1,
      'apps/web/src/product/workspace-mention.css': 2,
    },
  },
}

const list = (glob) =>
  execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '--', ...expand(glob)], {
    encoding: 'utf8',
  })
    .split('\n')
    .filter(Boolean)
const expand = (glob) => {
  const m = glob.match(/^(.*)\{(.+)\}$/)
  return m ? m[2].split(',').map((ext) => m[1] + ext) : [glob]
}

for (const [name, rule] of Object.entries(rules))
  test(`product screens keep ${name} exceptions from growing`, () => {
    const found = {}
    for (const file of list(rule.files)) {
      const count = readFileSync(file, 'utf8').match(rule.pattern)?.length ?? 0
      if (count) found[file] = count
    }
    const problems = []
    for (const file of new Set([...Object.keys(found), ...Object.keys(rule.allowed)])) {
      const now = found[file] ?? 0
      const allowed = rule.allowed[file] ?? 0
      if (now > allowed) problems.push(`${file}: ${now}곳 (허용 ${allowed}) · ${rule.advice}`)
      if (now < allowed)
        problems.push(`${file}: ${now}곳으로 줄었어요. 이 검사의 허용 수를 ${now}로 낮추세요`)
    }
    assert.deepEqual(problems, [])
  })
