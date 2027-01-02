// 기기마다 다른 직원으로 로그인해 대화·결재·권한 변경이 서로 이어지는지 확인한다.
// 사용법: pnpm run test:devices [--apps android,iphone,windows] [--only 2,5] [--show]
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { parseArgs } from 'node:util'

// Its own port, so an ordinary product check can run next to it. Read before the server's settings load.
process.env.MINGLE_TEST_PORT ??= '52900'
process.env.MINGLE_TEST_RUN = randomBytes(16).toString('hex')
const { acquireTestLock } = await import('../../scripts/local-runtime.mjs')
const { localDirectory, testPort, testSite: origin } = await import('../product/managed-login.mjs')
const { androidDevice } = await import('./android.mjs')
const { browserDevice } = await import('./browser.mjs')
const { cases: checks } = await import('./cases.mjs')
const { cast } = await import('./company.mjs')
const { iphoneDevice } = await import('./iphone.mjs')
const { pushWorker } = await import('./push-worker.mjs')
const { relay } = await import('./relay.mjs')
const { scenarios, seat } = await import('./scenarios.mjs')
const { windowsDevice } = await import('./windows.mjs')

const { values } = parseArgs({
  options: {
    apps: { type: 'string' },
    only: { type: 'string' },
    part: { type: 'string' },
    show: { type: 'boolean' },
  },
})
// A device without its app is played by a browser of the same size, and the result says so.
const connect = { windows: windowsDevice, iphone: iphoneDevice, android: androidDevice }
const apps = values.apps?.split(',') ?? []
if (apps.some((key) => !Object.hasOwn(connect, key)))
  throw Error(`--apps에는 ${Object.keys(connect).join(', ')}만 적을 수 있습니다.`)
const only = values.only?.split(',')
// Always in order: the last scenario moves a person to another team.
// `--part 1/2` is the first of two machines that share the work. The scenarios go with the last one.
const [part, parts] = (values.part ?? '1/1').split('/').map(Number)
const numbers = scenarios
  .map((_, at) => at + 1)
  .filter((number) => (only ? only.includes(String(number)) : part === parts))
const chosen = checks
  .filter(({ ids }) => !only || ids.some((id) => only.includes(id)))
  .filter((_, at) => at % parts === part - 1)
if (!numbers.length && !chosen.length)
  throw Error(`--only에는 1~${scenarios.length} 사이 번호나 체크리스트 번호(D06)를 쉼표로 적으세요.`)

const evidence = resolve(import.meta.dirname, '../../test-results/devices')
const env = { ...process.env, MINGLE_INSTANCE: 'test', MINGLE_PASSWORD_LINKS_ENABLED: 'true' }
const local = (action) =>
  execFileSync(process.execPath, ['apps/server/dist/local.js', action], { env, stdio: 'inherit' })
const seats = [
  { key: 'mac', title: '맥북', role: 'admin', viewport: { width: 1440, height: 900 } },
  { key: 'windows', title: '윈도우', role: 'lead', viewport: { width: 1280, height: 800 } },
  { key: 'iphone', title: '아이폰', role: 'member', viewport: { width: 390, height: 844 }, app: 'ios' },
  {
    key: 'android',
    title: '안드로이드',
    role: 'designer',
    viewport: { width: 412, height: 915 },
    app: 'android',
  },
]

const lock = await acquireTestLock(testPort + 3, true)
const closing = []
let stopping
const stop = () => {
  stopping ??= (async () => {
    for (const close of closing.reverse())
      await Promise.resolve()
        .then(close)
        .catch((error) => {
          console.error('정리 실패 ·', error.message)
          process.exitCode = 1
        })
    lock.close()
  })()
  return stopping
}
for (const [signal, code] of [
  ['SIGINT', 130],
  ['SIGTERM', 143],
])
  process.once(signal, () => stop().then(() => process.exit(code)))

async function serve() {
  closing.push(() => local('down'))
  local('up')
  const server = spawn(process.execPath, ['apps/server/dist/main.js'], { env, stdio: 'inherit' })
  closing.push(async () => {
    if (server.exitCode !== null || server.signalCode) return
    const ended = once(server, 'exit')
    server.kill()
    await ended
  })
  for (let attempt = 0; attempt < 100 && server.exitCode === null; attempt++) {
    await pause(150)
    const reply = await fetch(origin + '/login', { signal: AbortSignal.timeout(750) }).catch(() => null)
    if (reply?.ok) return
  }
  throw Error('시험 서버가 시작되지 않았습니다.')
}

/** That the app itself stopped or did not respond, before whatever the check says. The log shows only its start. */
async function trouble(device) {
  const found = await device.trouble?.().catch(() => '')
  return found ? `앱이 멈추거나 꺼짐: ${found}\n` : ''
}

const results = []
// What went wrong around a check without failing it. Kept, so that a habit of it shows.
const notes = []
const note = (device, text) => {
  notes.push({ device: device.title, text })
  console.log(`참고 · ${device.title} · ${text}`)
}
async function ready(device) {
  const mended = await device.ready?.()
  if (mended) note(device, mended)
}
const cases = Object.fromEntries([...apps, 'web'].map((key) => [key, {}]))
const skipped = {}
const ran = []
try {
  await rm(evidence, { recursive: true, force: true })
  await mkdir(evidence, { recursive: true })
  await serve()
  const company = await cast(origin, JSON.parse(readFileSync(localDirectory('test') + '/accounts.json')))
  const send = pushWorker(closing)
  company.push = () => send(company.admin.tenantId)
  const devices = {}
  // The checks need one device each, everybody else acts through the server. Without an app, a browser of the
  // size of a phone and one of a PC stand in.
  const targets = apps.length ? apps : ['iphone', 'windows']
  for (const { key, ...one } of seats.filter(({ key }) => numbers.length || targets.includes(key))) {
    const line = await relay(testPort)
    closing.push(() => line.close())
    const real = apps.includes(key)
    const device = await (real ? connect[key] : browserDevice)({
      ...one,
      origin,
      line,
      closing,
      show: values.show && (real || key === 'mac'),
    })
    closing.push(() => device.close())
    // Four devices work at once, so a failure has to say where it happened.
    for (const [name, act] of Object.entries(device))
      if (typeof act === 'function')
        device[name] = async (...args) => {
          try {
            return await act(...args)
          } catch (error) {
            throw Error(`${device.title} · ${error.message}`, { cause: error })
          }
        }
    devices[key] = Object.assign(device, { key, server: origin, line, note: (text) => note(device, text) })
    ran.push({ title: device.title, kind: device.kind })
    console.log(`${device.title} · ${device.kind}`)
  }
  // First the checks: the last scenario signs 가람 out everywhere, also from the server client the checks use.
  for (const key of [...targets, 'web'])
    for (const check of chosen.filter(
      // What only an app can do is left out where a browser stands in for it.
      ({ on, app }) => (on ? on.includes(key) : key !== 'web') && (!app || apps.includes(key)),
    )) {
      if (stopping) break
      // A phone gets a push only on a machine that has the key of Firebase. What such a machine found stays.
      if (check.push && key !== 'windows' && !devices[key].push) {
        skipped[key] ??= []
        skipped[key].push(...check.ids)
        console.log(
          `건너뜀 · ${devices[key].title} · ${check.ids.join(' ')} ${check.title} · Firebase 키 없음`,
        )
        continue
      }
      // What only administrators do has no app. Those checks go through the server alone.
      const device = devices[key] ?? { title: '웹', shot: async () => {}, offline: async () => {} }
      const name = check.ids.join(' ')
      const result = { ids: check.ids, title: check.title, device: device.title, state: '통과' }
      results.push(result)
      const started = performance.now()
      try {
        await company.keepAwake()
        await ready(device)
        const who = typeof check.who === 'function' ? check.who(key) : (check.who ?? 'member')
        // Without anybody, the check signs in itself.
        if (key !== 'web' && check.who !== null) await seat(device, company[who])
        await check.run({ device, company, me: company[who] })
      } catch (error) {
        result.state = '실패'
        result.error = error.message
        process.exitCode = 1
        await device.shot(join(evidence, `${name}-failed-${key}.png`)).catch(() => {})
        result.error = (await trouble(device)) + result.error
      } finally {
        await device.offline(false)
      }
      result.ms = Math.round(performance.now() - started)
      if (apps.includes(key) || key === 'web')
        for (const id of check.ids) if (cases[key][id] !== '실패') cases[key][id] = result.state
      console.log(`${result.state} · ${device.title} · ${name} ${check.title} · ${result.ms}ms`)
      if (result.error) console.error('  ' + result.error.split('\n').slice(0, 4).join('\n  '))
    }
  const all = Object.values(devices)
  // The checks leave conversations unread, and a full one opens at the first of those instead of at its end.
  if (numbers.length && chosen.length)
    for (const { role } of seats) {
      const person = company[role]
      for (const { id, seq } of (await person.get('/rooms')).items.map(({ id, lastSeq }) => ({
        id,
        seq: lastSeq,
      })))
        if (seq) await person.request('PUT', `/rooms/${id}/read`, { seq }, [200, 204])
    }
  for (const number of numbers) {
    if (stopping) break
    const { title, run, cases: covers = {} } = scenarios[number - 1]
    const result = { number, title, state: '통과', steps: [], arrivals: [] }
    // Only a real app passes or fails an item. A browser in its place says nothing about the app.
    const count = () => {
      for (const [id, keys] of Object.entries(covers))
        for (const key of keys.filter((one) => apps.includes(one)))
          if (cases[key][id] !== '실패') cases[key][id] = result.state
    }
    results.push(result)
    const shots = async (name) => {
      for (const device of all)
        await device
          .shot(join(evidence, `${String(number).padStart(2, '0')}-${name}-${device.key}.png`))
          .catch(
            // A screen that cannot be captured must not hide the result of the scenario.
            (error) => result.steps.push({ name: `${device.title} 화면 저장 실패`, error: error.message }),
          )
    }
    let current = '준비'
    try {
      await company.keepAwake()
      for (const device of all) await ready(device)
      await Promise.all(seats.map(({ key, role }) => seat(devices[key], company[role])))
      await run({
        ...devices,
        all,
        company,
        async step(name, act) {
          current = name
          const started = performance.now()
          await act()
          result.steps.push({ name, ms: Math.round(performance.now() - started) })
          await shots(result.steps.length)
        },
        arrival(device) {
          const started = performance.now()
          return () =>
            result.arrivals.push({ device: device.title, ms: Math.round(performance.now() - started) })
        },
      })
    } catch (error) {
      result.state = '실패'
      // The screens first, as asking what happened takes a moment.
      await shots('failed')
      const why = await Promise.all(all.map(trouble))
      result.failed = { step: current, error: why.join('') + error.message }
      process.exitCode = 1
    } finally {
      for (const device of all) await device.offline(false)
    }
    count()
    const times = result.arrivals.map(({ device, ms }) => `${device} ${ms}ms`).join(', ')
    console.log(`${result.state} · ${number}. ${title}${times ? ` · 도착 ${times}` : ''}`)
    if (result.failed) console.error(`  ${result.failed.step}\n  ${result.failed.error}`)
  }
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await writeFile(
    join(evidence, 'result.json'),
    // A run of a few items says nothing about the others.
    JSON.stringify({ devices: ran, some: Boolean(only), cases, skipped, notes, scenarios: results }, null, 2),
  )
  await stop()
  console.log('결과 · test-results/devices')
}
