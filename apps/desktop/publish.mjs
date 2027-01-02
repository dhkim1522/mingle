// main에서 수동 실행한 Windows 앱 검사의 설치 파일에 서명해 공개 배포 저장소에 올린다. 서명 키는 GitHub에 두지 않는다.
// 사용: node apps/desktop/publish.mjs <실행 번호> <키 파일>. 비밀번호는 같은 이름의 .password 파일에서 읽는다.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const source = 'dhkim1522/mingle'
const target = 'dhkim1522/mingle-releases'
const [run, key] = process.argv.slice(2)
assert.ok(/^\d+$/.test(run) && key, 'node apps/desktop/publish.mjs <실행 번호> <키 파일>')
const root = resolve(import.meta.dirname, '../..')
const output = (file, args, options) =>
  execFileSync(file, args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], ...options })

// Only an installer built and checked on main may reach the installed apps.
const info = JSON.parse(output('gh', ['api', `repos/${source}/actions/runs/${run}`]))
assert.ok(
  info.path === '.github/workflows/windows.yml' &&
    info.event === 'workflow_dispatch' &&
    info.head_branch === 'main' &&
    info.head_repository?.full_name === source &&
    info.conclusion === 'success',
  'main에서 수동 실행해 성공한 Mingle Windows app 실행만 배포합니다.',
)

const dir = mkdtempSync(join(tmpdir(), 'mingle-publish-'))
try {
  output('gh', ['run', 'download', run, '--repo', source, '--name', 'windows-installer', '--dir', dir])
  const names = readdirSync(dir)
  const version = names[0]?.match(/^mingle_(\d+\.\d+\.\d+)_x64-setup\.exe$/)?.[1]
  assert.ok(names.length === 1 && version, `설치 파일을 확인하세요: ${names.join(', ')}`)
  const file = join(dir, names[0])
  // The version is signed too, so an older installer cannot be offered as a newer one.
  output(
    'pnpm',
    ['--filter', '@mingle/desktop', 'exec', 'tauri', 'signer', 'sign'].concat([
      '--private-key-path',
      resolve(key),
      '--app-version',
      version,
      file,
    ]),
    {
      env: {
        ...process.env,
        TAURI_SIGNING_PRIVATE_KEY_PASSWORD: readFileSync(
          resolve(key).replace(/\.key$/, '') + '.password',
          'utf8',
        ).trim(),
      },
    },
  )
  const latest = join(dir, 'latest.json')
  writeFileSync(latest, output(process.execPath, ['apps/desktop/release.mjs', file]))
  // Installed apps read latest.json, so it changes last. Earlier installers stay for going back.
  for (const path of [file, latest])
    output('gh', ['release', 'upload', 'windows', path, '--repo', target, '--clobber'])
  console.log(`배포 완료 · ${version} · https://github.com/${target}/releases/tag/windows`)
} finally {
  rmSync(dir, { recursive: true })
}
