import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import optimise, { init } from '@jsquash/oxipng/optimise.js'

// Lossless PNG optimisation for images committed to the repository.
// The single-threaded WebAssembly build gives the same bytes on every OS,
// so a regenerated image only changes when its pixels change.
let ready
export async function optimizePng(png) {
  ready ??= WebAssembly.compile(
    readFileSync(fileURLToPath(import.meta.resolve('@jsquash/oxipng/codec/pkg/squoosh_oxipng_bg.wasm'))),
  ).then(init)
  await ready
  return Buffer.from(await optimise(png, { level: 2 }))
}

// pnpm run png:optimize <file.png ...> — for screenshots added by hand, e.g. sites/*/screens.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = process.argv.slice(2)
  if (!files.length || files.some((f) => !f.endsWith('.png'))) {
    console.error('사용법: pnpm run png:optimize <파일.png ...>')
    process.exit(1)
  }
  for (const path of files) {
    const before = readFileSync(path)
    const after = await optimizePng(before)
    if (after.length < before.length) writeFileSync(path, after)
    console.log(`${path} · ${before.length} → ${Math.min(after.length, before.length)} B`)
  }
}
