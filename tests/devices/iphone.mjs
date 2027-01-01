import { execFile, execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { promisify } from 'node:util'
import { secure } from './secure.mjs'

const run = promisify(execFile)
const root = resolve(import.meta.dirname, '../..')
// Tools that only this test needs stay out of the project's own packages.
const tools = join(homedir(), 'Library/Caches/mingle-devices')
const simulator = 'mingle_test'
const app = 'app.mingle.dev'
const wait = 15_000

/** Builds the app against the test server, then leaves the folder as an ordinary build expects it. */
function build(origin) {
  const sync = (server) =>
    execFileSync('pnpm', ['--filter', '@mingle/mobile', 'run', 'sync:ios'], {
      cwd: root,
      env: { ...process.env, MINGLE_APP_SERVER: server },
      stdio: ['ignore', 'ignore', 'inherit'],
    })
  const output = join(tools, 'ios')
  sync(origin)
  try {
    execFileSync(
      'xcodebuild',
      ['-project', 'App.xcodeproj', '-scheme', 'App', '-configuration', 'Debug', '-sdk', 'iphonesimulator']
        .concat(['-destination', 'generic/platform=iOS Simulator', '-derivedDataPath', output])
        .concat(['ARCHS=arm64', 'CODE_SIGNING_ALLOWED=NO', '-quiet', 'build']),
      { cwd: join(root, 'apps/mobile/ios/App'), stdio: ['ignore', 'ignore', 'inherit'] },
    )
  } finally {
    sync('')
  }
  return join(output, 'Build/Products/Debug-iphonesimulator/App.app')
}

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1')
  await new Promise((done) => probe.once('listening', done))
  const { port } = probe.address()
  await new Promise((done) => probe.close(done))
  return port
}

/** Starts Appium and returns a way to call it. It is the tool that can touch an iPhone's screen. */
async function appium(closing) {
  const port = await freePort()
  const server = spawn(
    process.execPath,
    [join(tools, 'node_modules/appium/index.js'), '--address', '127.0.0.1', '--port', String(port)].concat([
      '--log-level',
      'error',
    ]),
    // Ctrl+C reaches every child at once. This one has to outlive the clean-up that talks to it.
    { env: { ...process.env, APPIUM_HOME: tools }, stdio: ['ignore', 'ignore', 'inherit'], detached: true },
  )
  closing.push(async () => {
    server.kill()
    for (let attempt = 0; attempt < 50 && server.exitCode === null && !server.signalCode; attempt++)
      await pause(100)
  })
  const call = async (method, path, body, ms = 60_000) => {
    const reply = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(ms),
    })
    const { value } = await reply.json()
    if (!reply.ok) throw Error(value.message)
    return value
  }
  for (let attempt = 0; ; attempt++) {
    if (await call('GET', '/status').catch(() => null)) return call
    if (attempt > 100 || server.exitCode !== null) throw Error('Appium이 시작되지 않았습니다.')
    await pause(200)
  }
}

/* Runs inside the app's page. It finds what a scenario names and answers with what was asked about it. */
function inPage({ target, label, within, ask, arg }) {
  const { queryAllByRole, queryAllByLabelText } = globalThis.TestingLibraryDom
  const shown = (element) => {
    const { width, height } = element.getBoundingClientRect()
    return width > 0 && height > 0 && getComputedStyle(element).visibility === 'visible'
  }
  const find = (scope, { role, name, has, within: around }) => {
    const scopes = around ? find(scope, around) : [scope]
    const pattern = name?.source === undefined ? name : new RegExp(name.source, name.flags)
    const found = scopes.flatMap((one) =>
      queryAllByRole(one, role, pattern === undefined ? {} : { name: pattern }),
    )
    return [...new Set(found)].filter((one) => shown(one) && (!has || one.textContent.includes(has)))
  }
  const scope = within ? find(document.body, within)[0] : document.body
  const found = target
    ? find(document.body, target)
    : scope
      ? queryAllByLabelText(scope, label).filter((one) => ask === 'attach' || shown(one))
      : []
  if (ask === 'count') return found.length
  if (ask === 'texts') return found.map((one) => one.innerText)
  const [element] = found
  if (!element) return { missing: true }
  const set = (value) => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value').set.call(element, value)
    for (const type of ['input', 'change']) element.dispatchEvent(new Event(type, { bubbles: true }))
  }
  if (ask === 'describe') return { value: element.getAttribute('aria-description') }
  if (ask === 'value') return { value: element.value }
  if (ask === 'fill') {
    if (element.disabled || element.readOnly) return { missing: true }
    element.focus()
    set(arg)
  }
  if (ask === 'choose') {
    const option = [...element.options].find((one) => one.label.trim() === arg)
    if (!option || element.disabled) return { missing: true }
    set(option.value)
  }
  if (ask === 'attach') {
    const bytes = Uint8Array.from(atob(arg.data), (letter) => letter.charCodeAt(0))
    const files = new DataTransfer()
    files.items.add(new File([bytes], arg.name, { type: arg.mimeType }))
    element.files = files.files
    element.dispatchEvent(new Event('change', { bubbles: true }))
  }
  if (ask === 'point') {
    if (element.disabled) return { missing: true }
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const { left, top, width, height } = element.getBoundingClientRect()
    const [x, y] = [left + width / 2, top + height / 2]
    const hit = document.elementFromPoint(x, y)
    // Something else lies on top, such as a closing dialog. A finger would touch that instead.
    if (!hit || !(element.contains(hit) || hit.contains(element))) return { missing: true }
    const view = globalThis.visualViewport
    return { value: { x: x - view.offsetLeft, y: y - view.offsetTop } }
  }
  return { value: true }
}

/** The iPhone app on a simulator of its own. */
export async function iphoneDevice({ origin, line, title, show, closing }) {
  if (!existsSync(join(tools, 'node_modules/appium')))
    throw Error('아이폰 조작 도구가 없습니다. tests/devices/README.md의 iPhone 항목을 따라 설치하세요.')
  const simctl = async (...args) => (await run('xcrun', ['simctl', ...args])).stdout.trim()
  const { devices } = JSON.parse(await simctl('list', 'devices', 'available', '--json'))
  const own = Object.values(devices)
    .flat()
    .find((one) => one.name === simulator)
  if (!own) throw Error(`${simulator} 시뮬레이터가 없습니다. tests/devices/README.md를 따라 만드세요.`)
  const { udid } = own
  const https = await secure(line, origin)
  closing.push(() => https.close())
  const path = build(https.origin)
  if (own.state !== 'Booted') {
    await simctl('boot', udid)
    closing.push(() => simctl('shutdown', udid))
  }
  await simctl('bootstatus', udid)
  const cert = join(tools, `${randomUUID()}.pem`)
  mkdirSync(tools, { recursive: true })
  writeFileSync(cert, https.cert)
  try {
    await simctl('keychain', udid, 'add-root-cert', cert)
  } finally {
    rmSync(cert)
  }
  closing.push(() => simctl('keychain', udid, 'reset'))
  // An earlier run that was cut off may have left its login here.
  await simctl('uninstall', udid, app)
  await simctl('install', udid, path)
  closing.push(() => simctl('uninstall', udid, app))

  const call = await appium(closing)
  // Without a window Appium closes the simulator program, which someone may be using for other devices.
  const open = await run('pgrep', ['-f', '/(DeviceHub|Simulator).app/']).then(
    () => true,
    () => false,
  )
  const { sessionId } = await call(
    'POST',
    '/session',
    {
      capabilities: {
        alwaysMatch: {
          platformName: 'iOS',
          'appium:automationName': 'XCUITest',
          'appium:udid': udid,
          'appium:bundleId': app,
          'appium:noReset': true,
          'appium:isHeadless': !show && !open,
          'appium:autoAcceptAlerts': true,
          'appium:derivedDataPath': join(tools, 'driver'),
          'appium:wdaLaunchTimeout': 300_000,
          'appium:newCommandTimeout': 0,
        },
      },
    },
    420_000,
  )
  const session = (method, path, body) => call(method, `/session/${sessionId}${path}`, body)
  closing.push(() => session('DELETE', ''))
  const execute = (script, ...args) => session('POST', '/execute/sync', { script, args })
  const library = readFileSync(
    join(tools, 'node_modules/@testing-library/dom/dist/@testing-library/dom.umd.min.js'),
    'utf8',
  )

  async function enter() {
    for (const started = performance.now(); ; await pause(300)) {
      const pages = (await session('GET', '/contexts')).filter((name) => name.startsWith('WEBVIEW'))
      for (const name of pages) {
        await session('POST', '/context', { name })
        if ((await execute('return location.origin')) === https.origin) return
      }
      if (performance.now() - started > 60_000) throw Error('앱이 시험 서버의 화면을 열지 않았습니다.')
    }
  }
  const plain = ({ name, within, ...rest }) => ({
    ...rest,
    ...(name instanceof RegExp ? { name: { source: name.source, flags: name.flags } } : { name }),
    ...(within ? { within: plain(within) } : {}),
  })
  async function ask(what) {
    const order = {
      ...what,
      ...(what.target ? { target: plain(what.target) } : {}),
      ...(what.within ? { within: plain(what.within) } : {}),
    }
    if (!(await execute('return Boolean(globalThis.TestingLibraryDom)'))) await execute(library)
    return execute(`return (${inPage})(arguments[0])`, order)
  }
  /** Repeats until the page gives an answer that will do, as a person waits for a screen to settle. */
  async function until(what, enough, ms = wait) {
    let last
    for (const started = performance.now(); ; await pause(100)) {
      // A page that is being replaced cannot answer.
      const answer = await ask(what).catch((error) => {
        last = error.message
      })
      if (answer !== undefined && enough(answer)) return answer
      if (performance.now() - started > ms)
        throw Error(`${what.ask} ${JSON.stringify(what.target ?? what.label)} ${last ?? '찾지 못함'}`)
    }
  }
  const act = async (what) => (await until(what, (answer) => !answer.missing)).value
  await enter()
  return {
    title,
    origin: https.origin,
    kind: 'iPhone 앱, 시뮬레이터',
    async tap(target) {
      const point = await act({ target, ask: 'point' })
      await execute('mobile: tap', point)
    },
    see: (target, ms) => until({ target, ask: 'count' }, (count) => count > 0, ms),
    gone: (target, ms) => until({ target, ask: 'count' }, (count) => count === 0, ms),
    visible: async (target) => (await ask({ target, ask: 'count' })) > 0,
    texts: (target) => ask({ target, ask: 'texts' }),
    describe: (target) => act({ target, ask: 'describe' }),
    fill: (label, value, within) => act({ label, within, ask: 'fill', arg: value }),
    value: (label, within) => act({ label, within, ask: 'value' }),
    choose: (label, option, within) => act({ label, within, ask: 'choose', arg: option }),
    attach: (label, { name, mimeType, buffer }) =>
      act({ label, ask: 'attach', arg: { name, mimeType, data: buffer.toString('base64') } }),
    async run(code, arg) {
      const key = `mingle${randomUUID()}`
      await execute(
        `const key = arguments[0]
        Promise.resolve().then(() => (${code})(arguments[1])).then(
          (value) => { globalThis[key] = { value } },
          (error) => { globalThis[key] = { error: String(error) } },
        )`,
        key,
        arg ?? null,
      )
      for (const started = performance.now(); ; await pause(50)) {
        const done = await execute('return globalThis[arguments[0]] ?? null', key)
        if (done?.error) throw Error(done.error)
        if (done) return done.value
        if (performance.now() - started > wait) throw Error('앱 화면이 답하지 않았습니다.')
      }
    },
    open: (url) => session('POST', '/url', { url }),
    offline: (value) => line.offline(value),
    async restart() {
      // Leaving the app first is what a person does, and when the app writes the login down.
      await execute('mobile: pressButton', { name: 'home' })
      await pause(1000)
      await execute('mobile: terminateApp', { bundleId: app })
      await execute('mobile: launchApp', { bundleId: app })
      await enter()
    },
    shot: (file) => simctl('io', udid, 'screenshot', file),
    close: () => {},
  }
}
