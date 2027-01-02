import { execFile, execFileSync, execSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { promisify } from 'node:util'
import { wait } from './browser.mjs'
import { secure } from './secure.mjs'

const run = promisify(execFile)
const root = resolve(import.meta.dirname, '../..')
// Tools that only this test needs stay out of the project's own packages.
const tools = join(homedir(), 'Library/Caches/mingle-devices')
const simulator = 'mingle_test'
const app = 'app.mingle.dev'

/** Builds the app against the test server, then leaves the folder as an ordinary build expects it. */
function build(origin) {
  const sync = (server) =>
    // Through the shell: not every pnpm is a file that the system can start by itself.
    execSync('pnpm --filter @mingle/mobile run sync:ios', {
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

/** The app is built for one address, so that it can be built before the server runs. */
const ownPort = (origin) => Number(new URL(origin).port) + 4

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
    const found = scopes.flatMap((one) => {
      if (pattern === undefined) return queryAllByRole(one, role)
      // Working out a name takes long, and a full board has hundreds of buttons. Those with the words come first.
      const likely = queryAllByRole(one, role, { hidden: true }).filter((element) => {
        // Named by other elements, whose words are not its own.
        if (element.hasAttribute('aria-labelledby')) return true
        const words = [element.getAttribute('aria-label'), element.title, element.textContent]
          .filter(Boolean)
          .map((text) => text.replace(/\s+/g, ' ').trim())
        return words.some((text) => (pattern.test ? pattern.test(text) : text.includes(pattern)))
      })
      const sure = likely.filter((element) =>
        queryAllByRole(element.parentElement, role, { name: pattern }).includes(element),
      )
      return sure.length ? sure : queryAllByRole(one, role, { name: pattern })
    })
    return [...new Set(found)].filter(
      (one) =>
        shown(one) &&
        (!has ||
          (has.source === undefined
            ? one.textContent.includes(has)
            : new RegExp(has.source, has.flags).test(one.textContent))),
    )
  }
  const scope = within ? find(document.body, within)[0] : document.body
  const found = target
    ? find(document.body, target)
    : scope
      ? queryAllByLabelText(
          scope,
          label.source === undefined ? label : new RegExp(label.source, label.flags),
        ).filter((one) => ask === 'attach' || shown(one))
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
    // While a calendar is open, iOS spends the next touch on closing it.
    if (['date', 'time', 'datetime-local', 'month'].includes(element.type)) element.blur()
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
    // Notes where the finger lands, so that a touch that missed is not taken for a button that does nothing.
    globalThis.mingleTouch = 'none'
    globalThis.addEventListener(
      'pointerdown',
      ({ target: touched }) => {
        globalThis.mingleTouch = element.contains(touched) ? 'hit' : touched.outerHTML.slice(0, 120)
      },
      { capture: true, once: true },
    )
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
  const find = async () =>
    Object.values(JSON.parse(await simctl('list', 'devices', 'available', '--json')).devices)
      .flat()
      .find((one) => one.name === simulator)
  let own = await find()
  if (!own) throw Error(`${simulator} 시뮬레이터가 없습니다. tests/devices/README.md를 따라 만드세요.`)
  // One that is still closing after an earlier run would never finish starting.
  for (let attempt = 0; own.state === 'Shutting Down' && attempt < 60; attempt++) {
    await pause(1000)
    own = await find()
  }
  const { udid } = own
  const https = await secure(line, origin, { listen: ownPort(origin) })
  closing.push(() => https.close())
  const path = process.env.MINGLE_IPHONE_APP ?? build(https.origin)
  if (own.state !== 'Booted') closing.push(() => simctl('shutdown', udid))
  await simctl('bootstatus', udid, '-b')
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
          // Building this tool takes minutes, and only its first run needs it.
          'appium:usePrebuiltWDA': existsSync(join(tools, 'driver/Build/Products')),
          'appium:wdaLaunchTimeout': 300_000,
          'appium:newCommandTimeout': 0,
          // Otherwise every touch may first wait ten seconds for an app that never counts as idle. The scenarios
          // look for themselves whether the screen lies still.
          'appium:waitForIdleTimeout': 0,
          // An app without a signature goes by the name of its process.
          'appium:additionalWebviewBundleIds': ['process-App'],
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

  async function enter({ offline } = {}) {
    for (const started = performance.now(); ; await pause(300)) {
      const pages = (await session('GET', '/contexts')).filter((name) => name.startsWith('WEBVIEW'))
      for (const name of pages) {
        await session('POST', '/context', { name })
        if (offline || (await execute('return location.origin')) === https.origin) return
      }
      if (performance.now() - started > 60_000) throw Error('앱이 시험 서버의 화면을 열지 않았습니다.')
    }
  }
  const pattern = (text) => (text instanceof RegExp ? { source: text.source, flags: text.flags } : text)
  const plain = ({ name, has, within, ...rest }) => ({
    ...rest,
    name: pattern(name),
    has: pattern(has),
    ...(within ? { within: plain(within) } : {}),
  })
  async function ask(what) {
    const order = {
      ...what,
      ...(what.label ? { label: pattern(what.label) } : {}),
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
  async function tap(what) {
    for (let attempt = 0; attempt < 3; attempt++) {
      // A screen that is still moving would put something else under the finger.
      let point = await act({ ...what, ask: 'point' })
      for (let moves = 0; moves < 50; moves++) {
        await pause(100)
        const next = await act({ ...what, ask: 'point' })
        const still = next.x === point.x && next.y === point.y
        point = next
        if (still) break
      }
      await execute('mobile: tap', point)
      for (let wait = 0; wait < 10; wait++) {
        // A page that was replaced no longer has the note, which also means that the touch arrived.
        const touch = await execute('return globalThis.mingleTouch ?? "hit"').catch(() => 'hit')
        if (touch === 'hit') return
        if (touch !== 'none')
          throw Error(`${JSON.stringify(what.target ?? what.label)} 대신 다른 곳이 눌림: ${touch}`)
        await pause(100)
      }
    }
    throw Error(`${JSON.stringify(what.target ?? what.label)} 누르기가 화면에 전달되지 않음`)
  }
  /** Opens the list of iOS and touches the option there, as a person does. */
  async function choose(label, option, within) {
    const context = await session('GET', '/context')
    const native = () => session('POST', '/context', { name: 'NATIVE_APP' })
    const value = `type == "XCUIElementTypeButton" AND label == "${option}"`
    // Where every button with these words is. The screen behind can have one too, such as a column of the board.
    const named = async () => {
      const found = await session('POST', '/elements', { using: '-ios predicate string', value })
      const places = []
      for (const one of found) {
        const id = Object.values(one)[0]
        // It can go away in between.
        const place = await session('GET', `/element/${id}/rect`).catch(() => undefined)
        if (place) places.push({ id, at: [place.x, place.y, place.width, place.height].join() })
      }
      return places
    }
    try {
      await native()
      const behind = (await named()).map(({ at }) => at)
      await session('POST', '/context', { name: context })
      await tap({ label, within })
      await native()
      let last
      let pressed
      for (const started = performance.now(); ; await pause(200)) {
        const found = await named()
        if (pressed && !found.some(({ at }) => at === pressed)) break
        const item = found.findLast(({ at }) => !behind.includes(at))
        // A touch while the list is still unfolding does nothing, so it has to lie still first.
        if (item && item.at === last) {
          await session('POST', `/element/${item.id}/click`, {}).catch(() => {})
          pressed = item.at
        }
        last = item?.at
        // Reading the screen from outside takes seconds on a full one.
        if (performance.now() - started > 3 * wait)
          throw Error(`${label}의 목록에서 ${option}을(를) 고르지 못함`)
      }
    } finally {
      await session('POST', '/context', { name: context })
    }
  }
  await enter()
  return {
    title,
    origin: https.origin,
    kind: 'iPhone 앱, 시뮬레이터',
    tap: (target) => tap({ target }),
    see: (target, ms) => until({ target, ask: 'count' }, (count) => count > 0, ms),
    gone: (target, ms) => until({ target, ask: 'count' }, (count) => count === 0, ms),
    visible: async (target) => (await ask({ target, ask: 'count' })) > 0,
    texts: (target) => ask({ target, ask: 'texts' }),
    describe: (target) => act({ target, ask: 'describe' }),
    fill: (label, value, within) => act({ label, within, ask: 'fill', arg: value }),
    value: (label, within) => act({ label, within, ask: 'value' }),
    choose,
    attach: (label, { name, mimeType, buffer }) =>
      act({ label, ask: 'attach', arg: { name, mimeType, data: buffer.toString('base64') } }),
    async run(code, arg) {
      const key = `mingle${randomUUID()}`
      await execute(
        `const key = arguments[0]
        globalThis[key] = { waiting: true }
        Promise.resolve().then(() => (${code})(arguments[1])).then(
          (value) => { globalThis[key] = { value } },
          (error) => { globalThis[key] = { error: String(error) } },
        )`,
        key,
        arg ?? null,
      )
      for (const started = performance.now(); ; await pause(50)) {
        const done = await execute('return globalThis[arguments[0]] ?? null', key)
        if (!done) throw Error('답하기 전에 다른 화면으로 넘어갔습니다.')
        if (done.error) throw Error(done.error)
        if (!done.waiting) return done.value
        if (performance.now() - started > wait) throw Error('앱 화면이 답하지 않았습니다.')
      }
    },
    open: (url) => session('POST', '/url', { url }),
    offline: (value) => line.offline(value),
    async away() {
      await execute('mobile: pressButton', { name: 'home' })
      await pause(3000)
      await execute('mobile: activateApp', { bundleId: app })
    },
    turn: (sideways) => session('POST', '/orientation', { orientation: sideways ? 'LANDSCAPE' : 'PORTRAIT' }),
    front: async () => (await execute('mobile: activeAppInfo')).bundleId,
    own: app,
    /** Presses save on the system's own screen and reads the file that is then on the phone. */
    async saved(name) {
      const context = await session('GET', '/context')
      await session('POST', '/context', { name: 'NATIVE_APP' })
      // The share sheet first, then the choice of a folder.
      const steps = ['{"저장", "Save"}', '{"파일에 저장", "Save to Files"}']
      const files = join(
        homedir(),
        'Library/Developer/CoreSimulator/Devices',
        udid,
        'data/Containers/Shared/AppGroup',
      )
      try {
        for (let attempt = 0; attempt < 60; attempt++) {
          let found
          try {
            found = readdirSync(files, { recursive: true }).find((path) => basename(path) === name)
          } catch {
            // A folder of the system went away in between.
          }
          if (found) {
            const body = readFileSync(join(files, found), 'utf8')
            rmSync(join(files, found))
            return body
          }
          for (const labels of steps) {
            const value = `label IN ${labels} AND type IN {"XCUIElementTypeButton", "XCUIElementTypeCell"}`
            const [step] = await session('POST', '/elements', { using: '-ios predicate string', value })
            if (!step) continue
            await session('POST', `/element/${Object.values(step)[0]}/click`, {}).catch(() => {})
            break
          }
          await pause(500)
        }
        throw Error('휴대폰에 파일이 저장되지 않음')
      } finally {
        await session('POST', '/context', { name: context })
      }
    },
    async restart(more) {
      // Leaving the app first is what a person does, and when the app writes the login down.
      await execute('mobile: pressButton', { name: 'home' })
      await pause(1000)
      await execute('mobile: terminateApp', { bundleId: app })
      await execute('mobile: launchApp', { bundleId: app })
      await enter(more)
    },
    shot: (file) => simctl('io', udid, 'screenshot', file),
    close: () => {},
  }
}

// `node tests/devices/iphone.mjs http://127.0.0.1:52900` builds the app for that test server and says where it is.
if (process.argv[1] === import.meta.filename) {
  const [origin] = process.argv.slice(2)
  console.log(build(`https://127.0.0.1:${ownPort(origin)}`))
}
