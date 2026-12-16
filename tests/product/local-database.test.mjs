import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import test from 'node:test'
import config from '../../apps/server/dist/config.js'

test('로컬은 내장 DB, CI는 Docker가 기본이고 명시한 방식만 우선한다', () => {
  assert.equal(config.databaseMode({}), 'local')
  assert.equal(config.databaseMode({ CI: 'true' }), 'docker')
  assert.equal(config.databaseMode({ GITHUB_ACTIONS: 'true' }), 'docker')
  assert.equal(config.databaseMode({ MINGLE_DB: 'docker' }), 'docker')
  assert.equal(config.databaseMode({ CI: 'true', MINGLE_DB: 'local' }), 'local')
  assert.throws(() => config.databaseMode({ MINGLE_DB: 'typo' }), /MINGLE_DB/)
})

function settings(mode, instance, run = '', devPort = '', testPort = '') {
  const code = `const {local, pgConfig} = require('./apps/server/dist/config.js')
    console.log(JSON.stringify([local, pgConfig.port]))`
  const env = {
    ...process.env,
    MINGLE_DEV_PORT: devPort,
    MINGLE_TEST_PORT: testPort,
    MINGLE_DB: mode,
    MINGLE_INSTANCE: instance,
    MINGLE_TEST_RUN: run,
  }
  return JSON.parse(execFileSync(process.execPath, ['-e', code], { env, stdio: 'pipe' }))
}

test('기존 Docker 경로와 개발 DB를 보존하고 로컬 테스트마다 다른 폴더만 정리한다', () => {
  const base = resolve('apps/server/.local')
  assert.deepEqual(settings('docker', 'dev'), [resolve(base, 'dev'), 49841])
  assert.deepEqual(settings('docker', 'test'), [resolve(base, 'test'), 49851])
  assert.deepEqual(settings('local', 'dev'), [resolve(base, 'native/dev'), 49844])
  for (const run of ['a'.repeat(32), 'b'.repeat(32)]) {
    assert.deepEqual(settings('local', 'test', run), [resolve(base, 'native/test', run), 49851])
  }
  assert.throws(() => settings('local', 'test'), /MINGLE_TEST_RUN/)
  assert.throws(() => settings('local', 'test', '../dev'), /Invalid local test run/)
})

test('별도 개발 포트는 테스트와 Docker 설정을 바꾸지 않는다', () => {
  assert.equal(settings('local', 'dev', '', '51965')[1], 51969)
  assert.equal(settings('local', 'test', 'b'.repeat(32), '', '51970')[1], 51971)
  assert.throws(() => settings('docker', 'test', '', '', '51970'), /MINGLE_TEST_PORT/)
  assert.throws(() => settings('local', 'test', 'b'.repeat(32), '', '49840'), /MINGLE_TEST_PORT/)
  assert.equal(settings('local', 'test', 'a'.repeat(32), '51965')[1], 49851)
  assert.throws(() => settings('docker', 'dev', '', '51965'), /MINGLE_DEV_PORT/)
  assert.throws(() => settings('local', 'dev', '', '49850'), /MINGLE_DEV_PORT/)
})

test('비밀번호 링크는 명시적인 true에서만 활성화된다', () => {
  for (const value of ['', 'false', 'TRUE', '1', 'true']) {
    const flag = execFileSync(
      process.execPath,
      ['-p', "require('./apps/server/dist/config.js').passwordLinksEnabled"],
      {
        env: { ...process.env, MINGLE_PASSWORD_LINKS_ENABLED: value },
        encoding: 'utf8',
      },
    )
    assert.equal(flag.trim(), String(value === 'true'))
  }
})
