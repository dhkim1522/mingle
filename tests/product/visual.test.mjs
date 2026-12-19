import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { PNG } from 'pngjs'
import { writeGallery } from './visual-report.mjs'
import { compareScreens, tolerance } from './visual-compare.mjs'

test('visual check detects changed, added, removed and resized screenshots without accepting them', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'mingle-visual-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const a = join(root, 'baseline')
  const b = join(root, 'current')
  for (const dir of [a, b]) mkdirSync(join(dir, 'dark-large'), { recursive: true })
  function screen(dir, name, pixels = 0, width = 80) {
    const png = new PNG({ width, height: 20 })
    png.data.fill(255)
    for (let i = 0; i < pixels; i++) png.data.fill(0, 4 * i, 4 * i + 3)
    writeFileSync(join(dir, name + '.png'), PNG.sync.write(png))
  }
  for (const dir of [a, b]) screen(dir, 'dark-large/home')
  assert.deepEqual(compareScreens(a, b, root), { count: 1, changes: [] })
  screen(b, 'dark-large/home', tolerance)
  assert.deepEqual(compareScreens(a, b, root).changes, [])
  screen(b, 'dark-large/home', tolerance + 1)
  screen(a, 'removed')
  screen(b, 'added')
  screen(a, 'resized')
  screen(b, 'resized', 0, 60)
  const { changes } = compareScreens(a, b, root)
  assert.deepEqual(changes.map(([name]) => name).sort(), [
    'added.png',
    'dark-large/home.png',
    'removed.png',
    'resized.png',
  ])
  assert.ok(existsSync(join(root, 'diff/dark-large/home.png')))
  assert.ok(existsSync(join(root, 'expected/dark-large/home.png')))
  assert.ok(!existsSync(join(a, 'added.png')))
  assert.ok(existsSync(join(root, 'expected/removed.png')))
  // A shard compares only its own profile: the other profile's files are neither added nor missing.
  const dark = compareScreens(a, b, root, (name) => name.startsWith('dark-large'))
  assert.deepEqual(
    dark.changes.map(([name]) => name),
    ['dark-large/home.png'],
  )
  assert.equal(dark.count, 1)
  writeGallery(root, changes)
  assert.ok(existsSync(join(root, 'index.html')))
})
