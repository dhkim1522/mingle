import { copyFileSync, mkdirSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { PNG } from 'pngjs'
import pixelmatch from 'pixelmatch'

export const tolerance = 12
const images = (dir, include) =>
  new Set(
    existsSync(dir)
      ? readdirSync(dir, { recursive: true })
          .filter((name) => name.endsWith('.png') && include(name))
          .sort()
      : [],
  )

// include limits both sides to one CI shard, e.g. only dark-large/.
export function compareScreens(baseline, current, output, include = () => true) {
  const expected = images(baseline, include)
  const actual = images(current, include)
  const changes = []
  const decode = (file) => PNG.sync.read(readFileSync(file))
  for (const name of actual) {
    if (!expected.delete(name)) {
      changes.push([name, '기준 이미지 없음'])
      continue
    }
    const reference = join(baseline, name)
    const before = decode(reference)
    const after = decode(join(current, name))
    const { width, height } = before
    if (after.width !== width || after.height !== height) {
      changes.push([name, '크기 변경'])
    } else {
      const diff = new PNG({ width, height })
      const count = pixelmatch(before.data, after.data, diff.data, width, height, {
        threshold: 0.1,
        includeAA: false,
      })
      if (count <= tolerance) continue
      changes.push([name, `${count}px`])
      const file = join(output, 'diff', name)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, PNG.sync.write(diff))
    }
    const file = join(output, 'expected', name)
    mkdirSync(dirname(file), { recursive: true })
    copyFileSync(reference, file)
  }
  for (const name of expected) {
    changes.push([name, '현재 이미지 없음'])
    const file = join(output, 'expected', name)
    mkdirSync(dirname(file), { recursive: true })
    copyFileSync(join(baseline, name), file)
  }
  return { count: actual.size, changes }
}
