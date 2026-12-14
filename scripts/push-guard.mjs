import { execFileSync, spawnSync } from 'node:child_process'
import { accessSync, constants, lstatSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Install a reviewed copy, so switching branches cannot replace an executable hook.
const source = readFileSync(new URL('./git/pre-push', import.meta.url))
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
function configure(action) {
  if (!['install', 'remove'].includes(action)) throw Error('install 또는 remove를 선택하세요.')
  const custom = spawnSync('git', ['config', '--get', 'core.hooksPath'])
  if (custom.status !== 1) throw Error('기존 Git 훅 경로를 보존하기 위해 중단했습니다.')
  const dir = join(git('rev-parse', '--path-format=absolute', '--git-common-dir'), 'hooks')
  const path = join(dir, 'pre-push')
  const hooks = lstatSync(dir, { throwIfNoEntry: false })
  if (hooks && !hooks.isDirectory()) throw Error('기본 hooks 폴더가 아닙니다.')
  const file = lstatSync(path, { throwIfNoEntry: false })
  if (file && (!file.isFile() || !readFileSync(path).equals(source))) {
    throw Error('기존 pre-push 파일이 달라서 변경하지 않았습니다.')
  }
  if (action === 'remove') {
    if (file) unlinkSync(path)
    console.log('Mingle · 이 저장소의 main 푸시 제한을 해제했습니다.')
    return
  }
  if (!file) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(path, source, { flag: 'wx', mode: 0o755 })
  }
  accessSync(path, constants.X_OK)
  console.log('Mingle · 이 저장소에서 main 직접 푸시를 차단합니다.')
}
try {
  configure(process.argv[2])
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
