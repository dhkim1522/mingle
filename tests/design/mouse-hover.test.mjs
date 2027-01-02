import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { loadConfigFromFile } from 'vite'

const postcss = createRequire(import.meta.resolve('vite'))('postcss')
// Read from the product build, so the check also fails when the build stops using it.
const { config } = await loadConfigFromFile(
  { command: 'build', mode: 'production' },
  'apps/web/vite.product.ts',
)
const convert = (css) => postcss(config.css.postcss.plugins).process(css, { from: undefined }).root

const inMouse = (node) =>
  node.type !== 'root' &&
  ((node.name === 'media' && node.params.includes('hover: hover')) || inMouse(node.parent))

test('마우스를 올린 모양은 터치 기기에 남지 않는다', () => {
  const files = execFileSync(
    'git',
    ['ls-files', '--', 'apps/web/src/product/*.css', 'packages/ui/src/*.css'],
    {
      encoding: 'utf8',
    },
  )
  let rules = 0
  for (const file of files.trim().split('\n'))
    convert(readFileSync(file, 'utf8')).walkRules(/:hover/, (rule) => {
      rules++
      assert.ok(inMouse(rule), file + ' · ' + rule.selector)
    })
  assert.ok(rules > 0)
})

test('함께 적은 선택·초점 모양은 모든 기기에 그대로 적용한다', () => {
  const [touch, mouse] = convert('.a:is(:hover, [aria-current]), .b:focus { color: red }').nodes
  assert.equal(touch.selector, '.a:is(.no-hover, [aria-current]), .b:focus')
  assert.equal(mouse.nodes[0].selector, '.a:is(:hover, [aria-current]), .b:focus')
})

test('마우스를 올리지 않은 모양은 마우스 기기용으로 직접 묶게 한다', () => {
  const rule = '.a:not(:hover) { opacity: 0 }'
  assert.throws(() => convert(rule), /@media \(hover: hover\)/)
  assert.equal(convert(`@media (hover: hover) { ${rule} }`).first.first.selector, '.a:not(:hover)')
})
