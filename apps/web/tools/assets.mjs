import { mkdtempSync, copyFileSync, rmSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { tokens } from '../../../packages/design-tokens/src/index.ts'
import { themes } from '../../../packages/themes/src/index.ts'
import { icons } from '../../../packages/icons/src/index.ts'

const out = resolve('apps/web/public')
mkdirSync(out, { recursive: true })
const tmp = mkdtempSync(join(tmpdir(), 'mingle-kit-'))
try {
  for (const sub of ['brand', 'icons', 'tokens']) mkdirSync(join(tmp, sub))
  for (const file of readdirSync('packages/assets/src').filter((s) => s.endsWith('.svg')))
    copyFileSync('packages/assets/src/' + file, join(tmp, 'brand', file))
  for (const [name, Icon] of Object.entries(icons)) {
    const svg = renderToStaticMarkup(createElement(Icon, { size: 24, strokeWidth: 1.8 }))
    writeFileSync(join(tmp, 'icons', name + '.svg'), svg)
  }
  writeFileSync(join(tmp, 'tokens/mingle-tokens.json'), JSON.stringify({ ...tokens, themes }, null, 2))
  copyFileSync('packages/design-tokens/src/base.css', join(tmp, 'tokens/base.css'))
  copyFileSync('packages/themes/src/themes.css', join(tmp, 'tokens/themes.css'))
  for (const [file, license] of [
    ['lucide-react', 'lucide-license.txt'],
    ['@fontsource-variable/noto-sans-kr', 'noto-license.txt'],
  ]) {
    const source = 'apps/web/node_modules/' + file + '/LICENSE'
    copyFileSync(source, join(out, license))
    copyFileSync(source, join(tmp, license))
  }
  const target = join(out, 'mingle-assets.zip')
  rmSync(target, { force: true })
  if (process.platform === 'win32') {
    execFileSync('tar.exe', ['-a', '-c', '-f', target, '.'], { cwd: tmp })
  } else {
    execFileSync('zip', ['-q', '-X', '-r', target, '.'], { cwd: tmp })
  }
  console.log('Mingle assets: ' + Object.keys(icons).length + ' icons and brand + tokens')
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
