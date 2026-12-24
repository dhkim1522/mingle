import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { clientAddress, pilotSettings } from '../../apps/server/dist/config.js'
import { connectDb, measure, traceLogin } from '../../apps/server/dist/login-timing.js'
import { runPilot } from './pilot.mjs'
import { pilotTarget } from './pilot-target.mjs'
import { evaluateBudget } from './pilot-performance.mjs'

const sha = 'a'.repeat(40)
const origin = 'https://pilot.example.org'
const render = { RENDER_EXTERNAL_HOSTNAME: 'mingle-staging-probe.onrender.com', RENDER_GIT_COMMIT: sha }

test('후보 평가에서 4회 중 p75와 최댓값을 각각 판정하고 누락을 거부한다', () => {
  assert.deepEqual(evaluateBudget([450, 300, 1, 100], 300), { p75: 300, max: 450, pass: true })
  assert.equal(evaluateBudget([301, 1, 305, 140], 300).pass, false)
  assert.equal(evaluateBudget([451, 300, 1, 100], 300).pass, false)
  assert.throws(() => evaluateBudget([1, 1, 1], 300))
  assert.throws(() => evaluateBudget([1, 1, 1, undefined], 300))
})

test('접속 주소는 프록시가 붙인 마지막 값만 쓰고 시범판이 아니면 헤더를 읽지 않는다', () => {
  assert.equal(clientAddress(true, '203.0.113.10, 198.51.100.24', '10.0.0.1'), '198.51.100.24')
  assert.equal(clientAddress(true, undefined, '10.0.0.1'), '10.0.0.1')
  assert.equal(clientAddress(false, '203.0.113.10', '198.51.100.24'), '198.51.100.24')
})

test('기본 Render 설정과 별도 시범 주소는 하나의 출처와 전체 커밋만 허용한다', () => {
  assert.equal(pilotSettings(render).origin, 'https://' + render.RENDER_EXTERNAL_HOSTNAME)
  assert.deepEqual(pilotSettings({ MINGLE_PUBLIC_ORIGIN: origin, MINGLE_RELEASE_SHA: sha }), {
    origin,
    release: sha.slice(0, 12),
  })
  assert.throws(() => pilotSettings({ ...render, RENDER_EXTERNAL_HOSTNAME: 'example.org' }))
  assert.throws(() => pilotSettings({ ...render, MINGLE_PUBLIC_ORIGIN: origin }))
  assert.throws(() => pilotSettings({ ...render, MINGLE_RELEASE_SHA: sha }))
  assert.throws(() => pilotSettings({ ...render, RENDER_GIT_COMMIT: sha.slice(0, 12) }))
  for (const url of [
    'http://pilot.example.org',
    'https://*.example.org',
    'https://a@b.example.org',
    'https://127.0.0.1',
    origin + ':443',
    origin + '/',
    origin + '?x',
    origin + '#x',
    origin + ',https://example.com',
  ]) {
    assert.throws(() => pilotSettings({ MINGLE_PUBLIC_ORIGIN: url, MINGLE_RELEASE_SHA: sha }))
  }
})

test('시범판 검사 진입점에서 임의 주소와 축약 커밋을 파일 접근과 접속 전에 거부한다', async (t) => {
  const read = t.mock.fn()
  const request = t.mock.method(globalThis, 'fetch', async () => assert.fail('예상하지 않은 요청'))
  await assert.rejects(runPilot(sha, origin, read), /Choose render or candidate/)
  await assert.rejects(runPilot(sha.slice(0, 12), 'candidate', read), { code: 'ERR_ASSERTION' })
  assert.equal(read.mock.callCount(), 0)
  assert.equal(request.mock.callCount(), 0)
})

test('후보와 현행 서버의 가상 계정은 다른 경로에서만 읽는다', () => {
  const paths = []
  const read = (path) => {
    paths.push(path)
    return path.endsWith('origin.txt') ? origin : '{}'
  }
  assert.throws(() => pilotTarget(sha, origin, read))
  assert.throws(() => pilotTarget(sha.slice(0, 12), 'render', read))
  assert.deepEqual(paths, [])
  const baseline = pilotTarget(sha, 'render', read)
  assert.throws(() => pilotTarget(sha, 'candidate', () => baseline.origin))
  baseline.keys()
  const candidate = pilotTarget(sha, 'candidate', read)
  assert.equal(candidate.origin, origin)
  candidate.keys()
  assert.deepEqual(paths, [
    'apps/server/.local/pilot/accounts.json',
    'apps/server/.local/candidate/origin.txt',
    'apps/server/.local/candidate/accounts.json',
  ])
})

test('시범판이 준비되지 않았거나 배포본이 다르면 로그인 전에 중단한다', async (t) => {
  const target = pilotTarget(sha, 'candidate', (path) => {
    assert.ok(path.endsWith('origin.txt'))
    return origin
  })
  let info = { ready: true, release: 'b'.repeat(12) }
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, origin + '/health/ready')
    assert.equal(options.redirect, 'error')
    return Response.json(info)
  })
  await assert.rejects(target.verify())
  info = { ready: false, release: sha.slice(0, 12) }
  await assert.rejects(target.verify())
  info.ready = true
  await target.verify()
})

test('겹치는 로그인과 재시도에서 요청별 시간만 한 번씩 남긴다', async (t) => {
  const entries = []
  t.mock.method(console, 'log', (line) => entries.push(JSON.parse(line)))
  const client = { query: async () => wait(2) }
  const pool = { connect: async () => client }
  async function run(requestId, attempts) {
    const res = Object.assign(new EventEmitter(), {
      locals: { requestId, startedAt: performance.now() },
      writableFinished: true,
      statusCode: 200,
      setHeader: (name, value) => {
        assert.equal(name, 'X-Request-Id')
        assert.equal(value, requestId)
      },
    })
    for (let i = 0; i < attempts; i++)
      await traceLogin(res, async () => {
        const db = await connectDb(pool)
        await db.query('private statement', ['private parameter'])
        await measure('hashMs', () => wait(2))
      })
    res.emit('finish')
    res.emit('close')
  }
  await Promise.all([run('first', 1), run('second', 2)])
  assert.equal(await connectDb(pool), client)
  assert.equal(entries.length, 2)
  for (const row of entries) {
    assert.deepEqual(
      Object.keys(row).sort(),
      [
        'event',
        'requestId',
        'status',
        'loginWaitMs',
        'dbConnectMs',
        'dbQueries',
        'dbQueryMs',
        'hashWaitMs',
        'hashMs',
        'totalMs',
        'processCpuMs',
        'rssMiB',
      ].sort(),
    )
    assert.equal(row.event, 'login.timing')
    assert.equal(row.dbQueries, row.requestId === 'first' ? 1 : 2)
    assert(row.hashMs > 0 && row.dbQueryMs > 0 && row.totalMs >= row.hashMs)
  }
})
