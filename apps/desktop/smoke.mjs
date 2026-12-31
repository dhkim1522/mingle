// 빌드한 앱을 시험용 서버에 붙여 창·파일 저장과 선택·외부 링크·다시 연결·계속 실행·알림·업데이트 서명·로그인 유지를 확인한다.
// MINGLE_SERVER=http://127.0.0.1:52210, smoke.json, --prepare로 만든 임시 공개 키로 빌드한 실행 파일에만 쓴다.
// 실제 서버에는 접속하지 않고 실제 서명 키도 쓰지 않는다.
// 앱 창과 기본 브라우저가 여러 번 열리므로 작업 중인 PC가 아니라 GitHub Actions의 Windows 러너에서만 실행한다.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { stripTypeScriptTypes } from 'node:module'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from '@playwright/test'
import { createKey, sign } from './test-signing.mjs'

assert.ok(process.platform === 'win32' && process.env.CI, 'GitHub Actions의 Windows 러너에서만 실행합니다')
const keys = resolve(import.meta.dirname, '../../test-results/desktop-key')
const key = join(keys, 'key')
if (process.argv.includes('--prepare')) {
  await mkdir(keys, { recursive: true })
  const plugins = { updater: { pubkey: createKey(key) } }
  await writeFile(join(keys, 'conf.json'), JSON.stringify({ plugins }))
  process.exit()
}
const executable = resolve(import.meta.dirname, 'src-tauri/target/release/mingle.exe')
const downloads = join(homedir(), 'Downloads')
const evidence = resolve(import.meta.dirname, '../../test-results/desktop')
const file = `mingle-smoke-${process.pid}`
const picked = join(homedir(), `${file}-pick.txt`)
const captured = join(homedir(), `${file}-capture.png`)
const seen = new Map()
const visits = []
// 새 버전의 설치 파일 자리에 바로 끝나는 Windows 기본 프로그램을 둔다.
const installer = join(keys, 'setup.exe')
await copyFile(join(process.env.SystemRoot, 'System32', 'whoami.exe'), installer)
const setup = await readFile(installer)
const latest = '99.0.0'
// 앞에서부터 한 번씩 알린다. 앱은 셋 다 거부해야 한다.
const refusals = [
  ['bm90LXNpZ25lZA==', /./],
  [sign(key, installer), /does not specify the version/],
  [sign(key, installer, '0.0.1'), /was signed for version 0\.0\.1/],
]
const matching = sign(key, installer, latest)
let offers = refusals.map(([signature]) => signature)
// 웹 화면이 실제로 쓰는 기기 연결 코드를 그대로 시험한다.
const device = stripTypeScriptTypes(
  await readFile(resolve(import.meta.dirname, '../web/src/product/device.ts'), 'utf8'),
)

// 제품 서버와 같은 CSP에서 앱 명령이 통하는지 함께 본다.
const csp =
  "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://127.0.0.1:52210; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
const script = `
import * as device from '/device.js'
const { findUpdate, saveFile } = device
window.device = device
const report = (name, value) => fetch('/report', { method: 'POST', body: JSON.stringify([name, value]) })
const call = async (command) => {
  const late = new Promise((done) => setTimeout(done, 10_000, { error: '응답 없음' }))
  try {
    return await Promise.race([window.__TAURI_INTERNALS__.invoke(command).then((value) => ({ value })), late])
  } catch (error) {
    return { error: String(error) }
  }
}
const link = (href, options) => { const a = Object.assign(document.createElement('a'), { href, ...options }); document.body.append(a); a.click() }
if (location.pathname === '/admin') {
  call('check_update').then((result) => report('admin-update', result))
} else {
  await report('window-command', await call('plugin:window|close'))
  const installs = []
  for (let count = 0; count < ${refusals.length}; count++) {
    const install = await findUpdate()
    installs.push(install ? await install().then(() => '설치됨', (error) => ({ error: String(error) })) : '새 버전 없음')
  }
  await report('installs', installs)
  document.querySelector('#download').onclick = () => saveFile(new Blob(['mingle']), '${file}.txt')
  window.open('/admin?tab=1', '_blank', 'noopener,noreferrer')
  link('http://127.0.0.1:52211/outside', { target: '_blank', rel: 'noopener noreferrer' })
  document.querySelector('input').onchange = async (event) => {
    const [chosen] = event.target.files
    await report('picked', [chosen.name, await chosen.text()])
  }
  // 캡처 화면과 같은 방법으로 저장 위치를 묻는다.
  document.querySelector('#save').onclick = async () => {
    try {
      const handle = await showSaveFilePicker({
        suggestedName: '${file}-capture.png',
        types: [{ description: 'PNG 이미지', accept: { 'image/png': ['.png'] } }],
      })
      const writable = await handle.createWritable()
      await writable.write(new Blob(['capture']))
      await writable.close()
      await report('captured', handle.name)
    } catch (error) {
      await report('captured', String(error))
    }
  }
  await report('done', true)
}`
let broken = false
// 화면이 시험 순서를 다시 시작하지 않고 기기 연결 코드만 갖게 한다.
let idle = false
const server = createServer(async (request, response) => {
  if (broken) {
    response.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8' })
    return response.end('<!doctype html><h1>503</h1>')
  }
  const { pathname } = new URL(request.url, 'http://127.0.0.1')
  if (pathname === '/report') {
    let body = ''
    for await (const chunk of request) body += chunk
    const [name, value] = JSON.parse(body)
    seen.set(name, value)
    seen.set(`${name}:agent`, request.headers['user-agent'])
    return response.end()
  }
  if (pathname === '/latest.json') {
    const platform = { url: 'http://127.0.0.1:52210/setup.exe', signature: offers.shift() ?? matching }
    const platforms = { 'windows-x86_64': platform }
    return response.end(JSON.stringify({ version: latest, platforms }))
  }
  if (pathname === '/setup.exe') {
    seen.set('setup', true)
    return response.end(setup)
  }
  if (pathname === '/app' || pathname === '/admin') {
    visits.push({ pathname, agent: request.headers['user-agent'], cookie: request.headers.cookie })
    response.setHeader('Set-Cookie', 'mingle-smoke=1; Max-Age=2592000; HttpOnly; SameSite=Lax; Path=/')
    response.setHeader('Content-Security-Policy', csp)
    response.setHeader('Content-Type', 'text/html; charset=utf-8')
    return response.end(
      `<!doctype html><title>확인</title><h1>${pathname}</h1><input type="file"><button id="download">내려받기</button><button id="save">저장</button><script type="module" src="/run.js"></script>`,
    )
  }
  // 연결 화면은 이 그림이 오는지로 서버가 정상인지 확인한다.
  if (pathname === '/mingle.svg') {
    response.setHeader('Content-Type', 'image/svg+xml')
    return response.end('<svg xmlns="http://www.w3.org/2000/svg"/>')
  }
  const code = {
    '/run.js': idle ? "import * as device from '/device.js'\nwindow.device = device" : script,
    '/device.js': device,
  }[pathname]
  if (code) response.setHeader('Content-Type', 'text/javascript')
  response.end(code ?? 'ok')
})
const outside = createServer((request, response) => {
  if (request.url === '/outside') seen.set('outside', request.headers['user-agent'])
  response.end('ok')
})

async function until(name, check, seconds = 60) {
  for (let count = 0; count < seconds * 4; count++) {
    const value = await check()
    if (value) return value
    await wait(250)
  }
  throw new Error(`시간 초과: ${name} (받은 결과 ${JSON.stringify([...seen, ...visits])})`)
}
async function stop(running) {
  const closed = once(running, 'close')
  running.close()
  running.closeAllConnections()
  await closed
}
const debugging = 'http://127.0.0.1:52212'
const targets = () => fetch(`${debugging}/json/list`).then((response) => response.json())
// Playwright는 연결한 뒤에 열린 WebView2 창을 pages()에 넣지 않을 수 있다. 디버깅 포트에서 창을 찾아 직접 붙는다.
async function attach(name, url) {
  const target = await until(name, async () => (await targets()).find((one) => one.url === url))
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await until(`${name} 연결`, () => socket.readyState === WebSocket.OPEN, 10)
  let last = 0
  const send = (method, params) =>
    new Promise((resolve, reject) => {
      const id = ++last
      const signal = AbortSignal.timeout(5000)
      signal.addEventListener('abort', () => reject(new Error(`응답 없음: ${method}`)))
      const receive = ({ data }) => {
        const message = JSON.parse(data)
        if (message.id !== id) return
        socket.removeEventListener('message', receive)
        if (message.error) reject(new Error(message.error.message))
        else resolve(message.result)
      }
      socket.addEventListener('message', receive, { signal })
      socket.send(JSON.stringify({ id, method, params }))
    })
  // 화면이 바뀌는 중에는 값을 읽지 못한다. 부르는 쪽에서 until로 다시 읽는다.
  const read = (expression) =>
    send('Runtime.evaluate', { expression, returnByValue: true }).then(({ result }) => result.value, String)
  const run = async (expression) => {
    const answer = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (answer.exceptionDetails) throw new Error(JSON.stringify(answer.exceptionDetails))
    return answer.result.value
  }
  const heading = (text) => until(`${name} 제목 '${text}'`, async () => (await read(visibleHeading)) === text)
  return { send, read, run, heading, close: () => socket.close() }
}
const visibleHeading = `[...document.querySelectorAll('h1')].find((one) => one.checkVisibility())?.textContent`
// Windows가 앱별로 기억하는 알림의 내용. 화면에 뜬 알림을 찍거나 누르지는 않는다.
const appId = 'app.mingle.dev'
function shownNotes() {
  const command = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
[Windows.UI.Notifications.ToastNotificationManager]::History.GetHistory('${appId}') | ForEach-Object { $_.Content.InnerText }`
  const result = spawnSync('powershell', ['-NoProfile', '-Command', command], {
    encoding: 'utf8',
    timeout: 60_000,
  })
  assert.equal(result.status, 0, result.stderr)
  return result.stdout.split(/\r?\n/).filter(Boolean)
}
// 사용자가 창의 X를 누른 것과 같다. taskkill은 보이지 않는 창까지 닫아 작업 표시줄 아이콘을 망가뜨린다.
function closeFrontWindow(app) {
  const command = `[void](Get-Process -Id ${app.pid}).CloseMainWindow()`
  assert.equal(spawnSync('powershell', ['-NoProfile', '-Command', command], { timeout: 60_000 }).status, 0)
}
const registry = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
const startsWithWindows = () => spawnSync('reg', ['query', registry, '/v', '밍글']).status === 0
const launch = () => spawn(executable, { stdio: 'inherit' })
// 관리자 권한인 러너에서는 WebView2가 환경 변수로 준 인자를 쓰지 않아 정책 레지스트리로 디버깅 포트를 연다.
function openDebugging() {
  // 설치한 앱은 시작 메뉴 바로가기로 알림 이름을 등록한다. 설치하지 않은 실행 파일에는 직접 등록해 준다.
  const name = [
    'add',
    `HKCU\\Software\\Classes\\AppUserModelId\\${appId}`,
    '/v',
    'DisplayName',
    '/d',
    'Mingle',
    '/f',
  ]
  assert.equal(spawnSync('reg', name).status, 0, '알림 이름 등록')
  const key = 'HKLM\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments'
  const value = ['/v', 'mingle.exe', '/t', 'REG_SZ', '/d', '--remote-debugging-port=52212', '/f']
  assert.equal(spawnSync('reg', ['add', key, ...value]).status, 0, '디버깅 포트 설정')
}
async function close(app) {
  if (app.exitCode !== null || app.signalCode) return
  const ended = once(app, 'exit')
  // 창 닫기를 요청해 사용자가 끄는 것과 같게 끝낸다.
  spawn('taskkill', ['/pid', String(app.pid)])
  await Promise.race([ended, wait(10_000)])
  if (app.exitCode === null && !app.signalCode) app.kill('SIGKILL')
}

// Windows 파일 창의 이름 칸(Alt+N)에 경로를 넣고 Enter를 누른다. 처음에는 창이 늦게 준비되므로 닫힐 때까지 되풀이한다.
// 러너의 화면 언어가 영어라 창 이름도 영어다.
function answer(title, path) {
  const command = `
$shell = New-Object -ComObject WScript.Shell
$opened = $false
for ($count = 0; $count -lt 12; $count++) {
  Start-Sleep -Seconds 2
  if ($shell.AppActivate('${title}')) {
    $opened = $true
    Start-Sleep -Milliseconds 500
    $shell.SendKeys('%n')
    $shell.SendKeys('^a${path}')
    Start-Sleep -Milliseconds 500
    $shell.SendKeys('{ENTER}')
  } elseif ($opened) { exit 0 }
}
exit 1`
  const { status } = spawnSync('powershell', ['-NoProfile', '-Command', command], { timeout: 60_000 })
  assert.equal(status, 0, `${title} 창이 열리고 닫힌다`)
}
async function showWindows() {
  const known = browser?.contexts().flatMap((context) => context.pages().map((one) => one.url()))
  const open = await targets().then((all) => all.map(({ type, url }) => ({ type, url })), String)
  console.error('Playwright 창:', known, '\n디버깅 포트의 창:', open)
}
// 실패하면 원인을 나눌 수 있게 앱과 WebView2의 상태, 러너 화면을 남긴다.
async function explain() {
  const port = await fetch(`${debugging}/json/version`).then((response) => response.text(), String)
  console.error(`앱 종료 코드: ${app?.exitCode}\n접속 오류: ${refused}\n디버깅 포트: ${port}`)
  await showWindows()
  const shot = join(evidence, 'failure.png').replaceAll("'", "''")
  const command = `
Get-CimInstance Win32_Process -Filter "Name='mingle.exe' or Name='msedgewebview2.exe'" | Select-Object ProcessId, CommandLine | Format-List | Out-String -Width 2000
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$area = [System.Windows.Forms.SystemInformation]::VirtualScreen
$image = New-Object System.Drawing.Bitmap $area.Width, $area.Height
[System.Drawing.Graphics]::FromImage($image).CopyFromScreen($area.Location, [System.Drawing.Point]::Empty, $area.Size)
$image.Save('${shot}')`
  const result = spawnSync('powershell', ['-NoProfile', '-Command', command], {
    encoding: 'utf8',
    timeout: 60_000,
  })
  console.error(result.stdout, result.stderr)
}

let app
let browser
let refused
try {
  await mkdir(evidence, { recursive: true })
  openDebugging()
  // 서버를 켜지 않고 앱을 먼저 열어 연결 화면을 확인한다. 서버를 켜면 저절로 이어진다.
  app = launch()
  browser = await until('WebView2', () =>
    // noDefaults가 없으면 Playwright가 내려받기 위치를 자기 임시 폴더로 바꾼다.
    chromium.connectOverCDP(debugging, { timeout: 10_000, noDefaults: true }).catch((error) => {
      refused = error.message
    }),
  )
  const page = await until('첫 창', () => browser.contexts()[0]?.pages()[0])
  await page.getByRole('heading', { name: '인터넷에 연결되지 않았어요' }).waitFor()
  await page.screenshot({ path: join(evidence, 'offline.png') })
  server.listen(52210, '127.0.0.1')
  outside.listen(52211, '127.0.0.1')

  await until('첫 화면 확인', () => seen.has('done') && seen.has('admin-update'))
  // 새 창의 첫 문서 요청에는 WebView2가 앱 표시를 붙이지 않는다. 서버는 로그인 요청에서만 표시를 본다.
  const agents = [visits[0].agent, seen.get('done:agent'), seen.get('admin-update:agent')]
  for (const agent of agents) assert.match(agent, /\bMingleApp\/\d/)
  for (const [index, [, reason]] of refusals.entries())
    assert.match(seen.get('installs')[index].error ?? '', reason, '서명이나 버전이 맞지 않으면 거부한다')
  assert.match(seen.get('admin-update').error, /not allowed/, '새 창에는 업데이트 명령을 허용하지 않는다')
  assert.match(seen.get('window-command').error, /not allowed/, '허용하지 않은 앱 명령은 거부한다')
  assert.equal(app.exitCode, null, '업데이트가 실패해도 앱은 계속 실행된다')
  const agent = await until('기본 브라우저', () => seen.get('outside'))
  assert.doesNotMatch(agent, /MingleApp/, '외부 링크는 기본 브라우저에서 연다')
  // 기본 브라우저의 첫 실행 안내가 앱 창을 가리지 않게 닫는다.
  spawnSync('taskkill', ['/f', '/im', 'msedge.exe'])

  // 새 창에서 새로고침이 실패해도 다시 연결되면 업무 화면이 아니라 보던 화면으로 돌아간다.
  const address = 'http://127.0.0.1:52210/admin?tab=1'
  const admin = await attach('관리자 새 창', address)
  await showWindows()
  await admin.heading('/admin')
  // 알림 설정은 관리자 시스템에서도 바꾼다. 누른 알림을 여는 일은 첫 창만 한다.
  assert.equal(await admin.run('device.appPush().permission()'), 'granted')
  await admin.run('device.setAutoStart(true)')
  assert.ok(startsWithWindows() && (await admin.run('device.autoStart()')), '새 창에서 자동 실행을 켠다')
  await admin.run('device.setAutoStart(false)')
  await admin.run('device.appPush().keepRunning(true)')
  await admin.run('device.appPush().keepRunning(false)')
  await admin.run('device.appPush().clear()')
  await assert.rejects(admin.run('device.appPush().opened()'), /not allowed/)
  await stop(server)
  void admin.send('Page.reload').catch(() => {})
  await admin.heading('인터넷에 연결되지 않았어요')
  server.listen(52210, '127.0.0.1')
  await admin.heading('/admin')
  assert.equal(await admin.read('location.href'), address, '보던 주소로 돌아간다')
  // 서버가 오류로 답하면 그 오류 화면이나 인터넷 안내가 아니라 서버 오류 안내를 보여 준다.
  broken = true
  void admin.send('Page.reload').catch(() => {})
  await admin.heading('밍글에 연결하지 못했어요')
  broken = false
  await admin.heading('/admin')
  assert.equal(await admin.read('location.href'), address, '서버 오류가 풀리면 보던 주소로 돌아간다')
  admin.close()

  await page.bringToFront()
  let saved = []
  for (const count of [1, 2]) {
    await page.getByRole('button', { name: '내려받기' }).click()
    saved = await until(`내려받기 ${count}번째`, async () => {
      const names = (await readdir(downloads)).filter(
        (name) => name.startsWith(file) && name.endsWith('.txt'),
      )
      return names.length === count && names
    })
  }
  for (const name of saved) assert.equal(await readFile(join(downloads, name), 'utf8'), 'mingle')

  await writeFile(picked, '첨부')
  await page.locator('input').click()
  answer('Open', picked)
  assert.deepEqual(await until('첨부 선택', () => seen.get('picked')), [`${file}-pick.txt`, '첨부'])
  await page.getByRole('button', { name: '저장' }).click()
  answer('Save As', captured)
  assert.equal(await until('캡처 저장', () => seen.get('captured')), `${file}-capture.png`)
  assert.equal(await readFile(captured, 'utf8'), 'capture')

  const second = launch()
  await Promise.race([once(second, 'exit'), wait(15_000)])
  assert.notEqual(second.exitCode, null, '두 번째 실행은 바로 끝난다')

  // 알림을 켠 앱은 창을 닫아도 계속 실행되고, 숨은 동안에도 화면이 알림을 띄운다.
  // Playwright는 연결된 동안 창을 숨겨도 화면을 보이는 상태로 유지한다. 연결을 끊고 디버깅 포트에 직접 붙는다.
  await browser.close()
  const main = await attach('첫 창', 'http://127.0.0.1:52210/app')
  const push = (run, value) =>
    main.run(
      `(async (value) => { const push = device.appPush(); return (${run})(push, value) })(${JSON.stringify(value ?? null)})`,
    )
  const hidden = () => main.run('document.visibilityState').then((state) => state === 'hidden')
  assert.equal(await push('(push) => push.permission()'), 'granted')
  assert.equal(await push('(push) => push.opened()'), null)
  assert.equal(startsWithWindows(), false)
  await main.run('device.setAutoStart(true)')
  assert.ok(startsWithWindows() && (await main.run('device.autoStart()')), 'Windows를 켤 때 함께 실행한다')
  await main.run('device.setAutoStart(false)')
  assert.ok(!startsWithWindows() && !(await main.run('device.autoStart()')), '자동 실행을 끈다')

  const hide = () =>
    until(
      '창 숨김',
      async () => {
        if (await hidden()) return true
        closeFrontWindow(app)
        await wait(1000)
        return hidden()
      },
      20,
    )
  await push('(push) => push.keepRunning(true)')
  await hide()
  assert.equal(app.exitCode, null, '창을 닫아도 계속 실행된다')
  const told = '밍글이 계속 실행 중이에요'
  await until('계속 실행 안내', () => shownNotes().some((text) => text.includes(told)), 5)
  const note = { id: 'note-1', title: '이윤서', body: '회의 자료 <확인> & 부탁드려요.', sound: false }
  await push('(push, note) => push.show(note)', note)
  await push('(push, note) => push.show(note)', note)
  await until('숨은 동안 알림', () => shownNotes().filter((text) => text.includes(note.body)).length === 1, 5)
  await push('(push) => push.clear()')
  await until('알림 지움', () => !shownNotes().length, 5)

  const again = launch()
  await Promise.race([once(again, 'exit'), wait(15_000)])
  await until('다시 실행하면 창이 나온다', async () => !(await hidden()), 10)
  await hide()
  assert.deepEqual(shownNotes(), [], '계속 실행 안내는 한 번만 나온다')
  await push('(push, note) => push.show(note)', note)
  idle = true
  await main.run("void window.open('/admin?tab=2', '_blank', 'noopener,noreferrer')")
  const other = await attach('남은 관리자 창', 'http://127.0.0.1:52210/admin?tab=2')
  await until('남은 관리자 창 준비', () => other.read('!!window.device').then((ready) => ready === true))
  // 로그아웃하면 숨은 앱이 남지 않는다.
  const mainClosed = () =>
    until('숨은 창 닫힘', async () => {
      const open = await targets().catch(() => [])
      return !open.some(({ url }) => url === 'http://127.0.0.1:52210/app')
    })
  await push('(push) => push.keepRunning(false)').catch(() => {})
  await mainClosed()
  main.close()
  // 첫 창 없이 관리자 창에서 알림을 켜도, 알림을 받을 첫 창이 숨은 채로 생긴다.
  await other.run('device.appPush().keepRunning(true)')
  const kept = await attach('숨은 첫 창', 'http://127.0.0.1:52210/app')
  await until('숨은 첫 창 준비', () =>
    kept.read('document.visibilityState').then((state) => state === 'hidden'),
  )
  // 두 창이 같은 알림을 받아도 첫 창만 띄운다. 테스트 알림은 새 창에서도 띄운다.
  const show = (value) => other.run(`device.appPush().show(${JSON.stringify(value)})`)
  await show({ id: 'note-2', title: '이윤서', body: '두 번 뜨는 알림', sound: false })
  await show({ title: '밍글', body: '테스트 알림', sound: false })
  await until('새 창의 테스트 알림', () => shownNotes().some((text) => text.includes('테스트 알림')), 5)
  assert.ok(
    !shownNotes().some((text) => text.includes('두 번 뜨는 알림')),
    '새 창은 받은 알림을 띄우지 않는다',
  )
  kept.close()
  await other.run('device.appPush().keepRunning(false)')
  await mainClosed()
  // 관리자 창이 남아 있으면 앱은 끝나지 않는다.
  assert.equal(app.exitCode, null, '관리자 창이 남아 있으면 계속 실행된다')
  // 저장하지 않은 내용이 있으면 닫지 않고 화면이 묻는다. 나가겠다고 답해 마지막 창까지 닫으면 끝난다.
  await other.run(`addEventListener('beforeunload', (event) => event.preventDefault())
    device.onAppLeave((leave) => { window.leave = leave })`)
  await until(
    '닫기 전 확인',
    async () => {
      closeFrontWindow(app)
      await wait(1000)
      return other.run('!!window.leave')
    },
    15,
  )
  await wait(3000)
  assert.equal(app.exitCode, null, '저장하지 않은 창은 닫히지 않는다')
  void other.run('leave()').catch(() => {})
  // 앞에서 연 다른 관리자 창에는 쓰던 내용이 없어 묻지 않고 닫힌다.
  for (let count = 0; count < 5 && app.exitCode === null; count++) {
    await wait(3000)
    if (app.exitCode === null) closeFrontWindow(app)
  }
  await until('로그아웃한 뒤 종료', () => app.exitCode !== null, 15)
  other.close()
  assert.deepEqual(shownNotes(), [], '끝난 앱의 알림은 눌러도 열 수 없으므로 남기지 않는다')

  await wait(2000)
  await close(app)
  visits.length = 0
  seen.delete('setup')
  offers = []
  idle = false
  app = launch()
  await until('다시 실행', () => visits.length)
  assert.match(visits[0].cookie ?? '', /mingle-smoke=1/, '앱을 다시 열어도 로그인 정보가 남는다')
  // 버전까지 맞는 서명은 받아들여 설치 파일을 실행하고 앱을 끝낸다.
  await until('업데이트 설치 시작', () => app.exitCode !== null)
  assert.equal(app.exitCode, 0, '설치를 시작하면 앱이 정상으로 끝난다')
  assert.ok(seen.get('setup'), '새 버전을 내려받는다')
  console.log(`앱 동작 확인 통과: ${visits[0].agent}\n내려받은 이름: ${saved.join(', ')}`)
} catch (error) {
  await explain()
  throw error
} finally {
  if (app) await close(app)
  server.closeAllConnections()
  outside.closeAllConnections()
  server.close()
  outside.close()
  for (const path of [picked, captured, keys]) await rm(path, { recursive: true, force: true })
  for (const name of await readdir(downloads).catch(() => []))
    if (name.startsWith(file)) await rm(join(downloads, name), { force: true })
}
