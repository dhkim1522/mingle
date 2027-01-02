import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { chromium } from '@playwright/test'
import { pageDevice } from './browser.mjs'

const root = resolve(import.meta.dirname, '../..')
const policy = 'HKLM\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments'
const name = 'mingle.exe'
const everyWindow = (act) =>
  spawnSync('powershell', ['-NoProfile', '-Command', `(New-Object -ComObject Shell.Application).${act}()`])

function build(origin) {
  const executable = join(root, 'apps/desktop/src-tauri/target/release', name)
  if (process.env.MINGLE_APP_BUILT === 'true') return executable
  // No updates here: the app would otherwise ask the real release page for one.
  const config = join(root, 'test-results/devices/windows.json')
  const updater = { endpoints: [origin + '/latest.json'], dangerousInsecureTransportProtocol: true }
  writeFileSync(config, JSON.stringify({ plugins: { updater } }))
  execFileSync(
    'pnpm',
    ['--filter', '@mingle/desktop', 'tauri', 'build', '--no-bundle', '--config', config, '--', '--locked'],
    { cwd: root, env: { ...process.env, MINGLE_SERVER: origin }, stdio: 'inherit', shell: true },
  )
  return executable
}

/** The Windows app. It opens windows and writes to the registry, so it runs on GitHub's machines only. */
export async function windowsDevice({ origin, line, title, closing }) {
  assert.ok(
    process.platform === 'win32' && process.env.CI,
    'Windows 앱은 GitHub Actions의 Windows 러너에서만 실행합니다.',
  )
  const executable = build(origin)
  const port = new URL(origin).port
  const debugging = Number(port) + 5
  const reg = (...args) => assert.equal(spawnSync('reg', args).status, 0, '레지스트리 설정')
  // The app keeps the server's own address, while its traffic goes through this device's line.
  const rules = `--remote-debugging-port=${debugging} --host-resolver-rules="MAP 127.0.0.1:${port} 127.0.0.1:${line.port}"`
  reg('add', policy, '/v', name, '/t', 'REG_SZ', '/d', rules, '/f')
  closing.push(() => reg('delete', policy, '/v', name, '/f'))
  // An installed app is known to Windows by its entry in the start menu. Without one it may show no notifications.
  const identity = 'HKCU\\Software\\Classes\\AppUserModelId\\app.mingle.dev'
  reg('add', identity, '/v', 'DisplayName', '/d', 'Mingle', '/f')
  closing.push(() => reg('delete', identity, '/f'))

  let app
  let browser
  let page
  const running = () => app && app.exitCode === null && !app.signalCode
  /** Ends the app as the menu of its icon does. Closing the window would only hide it while notifications are on. */
  async function quit() {
    if (!running()) return
    const ended = once(app, 'exit')
    await page
      .evaluate(() => void globalThis.__TAURI_INTERNALS__.invoke('leave', { quit: true }))
      // The page is gone before it can answer.
      .catch(() => {})
    await Promise.race([ended, pause(15_000)])
    if (running()) throw Error('앱이 종료되지 않았습니다.')
    await browser.close().catch(() => {})
    browser = undefined
  }
  async function start() {
    await quit()
    app = spawn(executable, { stdio: 'inherit' })
    let refused
    for (const started = performance.now(); ; await pause(300)) {
      browser ??= await chromium
        .connectOverCDP(`http://127.0.0.1:${debugging}`, { timeout: 10_000, noDefaults: true })
        .catch((error) => {
          refused = error.message
        })
      page = browser
        ?.contexts()
        .flatMap((context) => context.pages())
        .find((one) => one.url().startsWith(origin + '/'))
      if (page) return
      if (performance.now() - started > 60_000)
        throw Error(`앱이 시험 서버의 화면을 열지 않았습니다. ${refused ?? ''}`)
    }
  }
  closing.push(async () => {
    await browser?.close().catch(() => {})
    if (running()) spawnSync('taskkill', ['/f', '/t', '/pid', String(app.pid)])
  })
  await start()
  return {
    ...pageDevice(() => page),
    title,
    origin,
    kind: 'Windows 앱',
    offline: (value) => line.offline(value),
    /** What the notification centre of Windows holds from the app: the text of each, title and body in one. */
    async notes() {
      const script = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
[Windows.UI.Notifications.ToastNotificationManager]::History.GetHistory('app.mingle.dev') | ForEach-Object { $_.Content.InnerText -replace '\\s+', ' ' }`
      const { status, stdout, stderr } = spawnSync('powershell', ['-NoProfile', '-Command', script], {
        encoding: 'utf8',
        timeout: 60_000,
      })
      assert.equal(status, 0, stderr)
      return stdout.split(/\r?\n/).filter(Boolean)
    },
    restart: start,
    /** Closes the window, which hides the app while its notifications are on. */
    async leave() {
      const hidden = () => page.evaluate(() => document.visibilityState === 'hidden')
      for (let attempt = 0; !(await hidden()); attempt++) {
        if (attempt > 15) throw Error('창을 닫아도 앱이 숨지 않음')
        spawnSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${app.pid}).CloseMainWindow()`])
        await pause(1000)
      }
      assert.ok(running(), '창을 닫아도 앱은 계속 실행된다')
    },
    /** Starting the app again brings the window back. */
    async back() {
      const again = spawn(executable, { stdio: 'inherit' })
      await Promise.race([once(again, 'exit'), pause(15_000)])
      await page.waitForFunction(() => document.visibilityState === 'visible', undefined, { timeout: 15_000 })
    },
    async away() {
      everyWindow('MinimizeAll')
      await pause(3000)
      everyWindow('UndoMinimizeAll')
    },
    close: () => {},
  }
}
