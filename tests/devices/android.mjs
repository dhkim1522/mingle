import assert from 'node:assert/strict'
import { execFile, execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { promisify } from 'node:util'
import { _android } from '@playwright/test'
import { pageDevice, wait } from './browser.mjs'
import { androidPush } from './push-worker.mjs'
import { secure } from './secure.mjs'

const run = promisify(execFile)
const root = resolve(import.meta.dirname, '../..')
const sdk = process.env.ANDROID_HOME ?? join(homedir(), 'Library/Android/sdk')
const tool = join(sdk, 'platform-tools/adb')
const emulator = { name: 'mingle_test', port: 5584 }
// The test app sits next to the ordinary one, which keeps its own login.
const ordinary = 'app.mingle.dev'
const app = ordinary + '.test'
const alerts = 'android.permission.POST_NOTIFICATIONS'

/** Builds the app against the test server, then leaves the folder as an ordinary build expects it. */
function build({ origin, cert }) {
  const sync = (server) =>
    execFileSync('pnpm', ['--filter', '@mingle/mobile', 'run', 'sync:android'], {
      cwd: root,
      env: { ...process.env, MINGLE_APP_SERVER: server },
      stdio: ['ignore', 'ignore', 'inherit'],
    })
  const android = join(root, 'apps/mobile/android')
  // The app trusts this run's certificate by itself. Nothing is added to the phone.
  const raw = join(android, 'app/src/deviceTest/res/raw')
  const firebase = join(android, 'app/src/deviceTest/google-services.json')
  try {
    mkdirSync(raw, { recursive: true })
    writeFileSync(join(raw, 'device_test_cert.pem'), cert)
    // The settings of the ordinary app, under the name of this one.
    if (androidPush())
      writeFileSync(
        firebase,
        readFileSync(androidPush(), 'utf8').replaceAll(
          `"package_name": "${ordinary}"`,
          `"package_name": "${app}"`,
        ),
      )
    sync(origin)
    // Maven Central refuses GitHub's machines now and then.
    const mirror = process.env.CI ? ['-I', 'gradle/central-mirror.gradle'] : []
    execFileSync('./gradlew', ['-q', ...mirror, 'assembleDeviceTest'], {
      cwd: android,
      env: { ...process.env, ANDROID_HOME: sdk },
      stdio: ['ignore', 'ignore', 'inherit'],
    })
  } finally {
    rmSync(join(raw, 'device_test_cert.pem'), { force: true })
    rmSync(firebase, { force: true })
    sync('')
  }
  return join(android, 'app/build/outputs/apk/deviceTest/app-deviceTest.apk')
}

/** The Android app on an emulator of its own. */
export async function androidDevice({ origin, line, title, show, closing }) {
  if (!existsSync(tool)) throw Error('Android SDK를 찾지 못했습니다. ANDROID_HOME을 지정하세요.')
  const serial = `emulator-${emulator.port}`
  const adb = async (...args) => (await run(tool, ['-s', serial, ...args])).stdout.trim()
  const online = () =>
    adb('get-state').then(
      (state) => state === 'device',
      () => false,
    )
  const https = await secure(line, origin, { port: new URL(origin).port })
  closing.push(() => https.close())
  const apk = build(https)
  let started
  if (!(await online())) {
    const log = openSync(join(root, 'test-results/devices/emulator.log'), 'w')
    started = spawn(
      join(sdk, 'emulator/emulator'),
      [
        '-avd',
        emulator.name,
        '-port',
        String(emulator.port),
        '-no-audio',
        '-no-boot-anim',
        '-no-snapshot',
      ].concat(show ? [] : ['-no-window']),
      // Ctrl+C reaches every child at once. The emulator has to outlive the clean-up that talks to it.
      { stdio: ['ignore', log, log], detached: true },
    )
    closing.push(async () => {
      if (started.exitCode !== null) return
      await adb('emu', 'kill')
      for (let attempt = 0; attempt < 100 && started.exitCode === null; attempt++) await pause(200)
    })
  }
  for (let attempt = 0; ; attempt++) {
    if ((await adb('shell', 'getprop', 'sys.boot_completed').catch(() => '')) === '1') break
    if (attempt > 180 || (started && started.exitCode !== null))
      throw Error('Android 에뮬레이터가 켜지지 않았습니다. test-results/devices/emulator.log를 확인하세요.')
    await pause(1000)
  }
  // A slow emulator can hold the finger down for longer than the usual half a second. That would be a long press.
  // Set before the app starts, which reads it then. It stays, as this emulator is there for the checks alone.
  await adb('shell', 'settings', 'put', 'secure', 'long_press_timeout', '5000')
  // So does this: a slow one says that its own system does not respond, over whatever the app shows.
  await adb('shell', 'settings', 'put', 'global', 'hide_error_dialogs', '1')
  const forget = () => adb('logcat', '-b', 'events', '-c').catch(() => {})
  /** What Android wrote down when the app stopped or did not respond. Its own windows about that are hidden. */
  async function trouble() {
    // Android takes a moment to write it.
    await pause(3000)
    const all = await adb('logcat', '-d', '-b', 'events', '-v', 'time', '-t', '3000')
    // The next check is told only what happened since.
    await forget()
    const lines = all.split('\n').filter((line) => line.includes(app) && /am_(anr|crash)/.test(line))
    return lines.slice(-3).join('\n')
  }
  await forget()
  await adb('install', '-r', apk)
  closing.push(() => adb('uninstall', app))
  // The phone's own port leads to this device's line, so the app uses the same address as the server.
  const port = 'tcp:' + new URL(origin).port
  await adb('reverse', port, 'tcp:' + https.port)
  closing.push(() => adb('reverse', '--remove', port))

  const device = (await _android.devices()).find((one) => one.serial() === serial)
  device.setDefaultTimeout(30_000)
  closing.push(() => device.close())
  let page
  async function running() {
    const activities = String(await device.shell('dumpsys activity activities'))
    const head = new RegExp(`\\* Hist +#\\d+: ActivityRecord\\{[^}]*${app}/app.mingle.dev`)
    const own = activities.split(head)[1]
    return own !== undefined && !/^ +state=(STOPPED|DESTROYED)\b/.test(own.match(/^ +state=.*/m)?.[0] ?? '')
  }
  const shell = async (command) => String(await device.shell(command)).trim()
  async function start({ offline } = {}) {
    // Leaving the app first is what a person does. The app writes the login down then, and has stopped only
    // once that is done.
    await device.shell('input keyevent KEYCODE_HOME')
    for (let attempt = 0; await running(); attempt++) {
      if (attempt > 100) throw Error('앱이 뒤로 가지 않았습니다.')
      await pause(100)
    }
    for (let attempt = 0; ; attempt++) {
      await device.shell(`am force-stop ${app}`)
      await device.shell(`am start -W -n ${app}/app.mingle.dev.MainActivity`)
      try {
        return await attach(offline)
      } catch (error) {
        // Android sometimes ends the page just after the start. Only an app that starts anew gets another one:
        // the tool goes on giving the page it had for as long as the app is the same.
        if (attempt > 1 || !/has been closed/.test(error.message)) throw error
        // Said each time, as an app that crashes when it starts would look the same.
        console.log(`참고 · ${title} · 켠 직후 연결이 끊겨 앱을 새로 켬`)
      }
    }
  }
  /** Takes up the page of the app without touching the app. */
  async function attach(offline) {
    // The first start on a new emulator of GitHub has taken longer than half a minute.
    page = await (await device.webView({ pkg: app }, { timeout: 120_000 })).page()
    if (!offline) await page.waitForURL(https.origin + '/**')
  }
  /** Where the page begins on the screen, for each way the phone is held. */
  const corners = {}
  async function corner(width) {
    for (let attempt = 0; !corners[width] && attempt < 10; attempt++) {
      const screen = await shell(
        'uiautomator dump /sdcard/mingle.xml >/dev/null 2>&1; cat /sdcard/mingle.xml',
      )
      const view = screen.match(/<node[^>]*class="android.webkit.WebView"[^>]*bounds="\[(\d+),(\d+)\]/)
      if (view) corners[width] = view.slice(1).map(Number)
    }
    return corners[width] ?? assert.fail('화면에서 앱의 위치를 찾지 못함')
  }
  /**
   * A finger on the screen, not the mouse of the browser. Pressing a button closes the keyboard, which moves the
   * button away, and a mouse that is let go after that misses it. A touch counts for what it began on.
   */
  async function touch(found) {
    await keyboardSettled()
    // Scrolls there and waits until the press would reach it.
    await found.click({ trial: true, timeout: wait })
    const { x, y, width, height } = await found.boundingBox()
    const { ratio, wide } = await page.evaluate(() => ({ ratio: devicePixelRatio, wide: innerWidth }))
    const [left, top] = await corner(wide)
    const at = [left + (x + width / 2) * ratio, top + (y + height / 2) * ratio]
    // In place before the press, which a slow answer would otherwise miss.
    await found.evaluate((one) => {
      globalThis.mingleTestPress = new Promise((done) => {
        const hit = ({ target }) =>
          done(
            // The words next to a check box stand for the box.
            one.contains(target) || target.contains(one) || target.closest('label')?.control === one
              ? ''
              : target.outerHTML.slice(0, 120),
          )
        addEventListener('click', hit, { capture: true, once: true })
        setTimeout(() => done(''), 1500)
      })
    })
    await shell(`input tap ${at.map(Math.round).join(' ')}`)
    // The press may have led to another page.
    const other = await page.evaluate(() => globalThis.mingleTestPress).catch(() => '')
    if (other) console.log(`참고 · ${title} · 누르는 사이 화면이 바뀌어 다른 곳이 눌림: ${other}`)
  }
  /** A check types and presses at once. A person presses when the keyboard has come up or gone, and nothing moves. */
  const keyboardSettled = () =>
    page
      .evaluate(async () => {
        const pass = () => new Promise((done) => setTimeout(done, 50))
        const field = document.activeElement
        // A date has a picker instead of the keyboard.
        const words = ['text', 'search', 'email', 'password', 'tel', 'url', 'number']
        const typing = Boolean(
          field?.matches('textarea') || (field?.matches('input') && words.includes(field.type)),
        )
        globalThis.mingleTestKeyboard ??= { full: innerHeight }
        const seen = globalThis.mingleTestKeyboard
        seen.full = Math.max(seen.full, innerHeight)
        const waits = () => typing === (innerHeight === seen.full)
        for (let n = 0; n < 20 && seen.field !== field && waits(); n++) await pass()
        seen.field = field
        // A field that the app or the check itself put the cursor in has no keyboard until the first touch
        // anywhere, and would then push away the button under the finger. Pressing a button takes the cursor out
        // of the field in any case, so it leaves a moment sooner.
        if (typing && waits()) field.blur()
        for (let n = 0, was = innerHeight; n < 3; n++) {
          await pass()
          if (innerHeight !== was) n = 0
          was = innerHeight
        }
      })
      // The page is on its way to another one, which the press waits for.
      .catch(() => {})
  const front = async () =>
    (await shell('dumpsys activity activities')).match(/topResumedActivity=.* (\S+)\//)?.[1]
  /** Presses what the phone itself shows, such as its question or a notification. */
  async function press(matches, what) {
    for (let attempt = 0; attempt < 30; attempt++) {
      const screen = await shell(
        'uiautomator dump /sdcard/mingle.xml >/dev/null 2>&1; cat /sdcard/mingle.xml',
      )
      const at = (screen.match(/<node[^>]*>/g) ?? [])
        .find(matches)
        ?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)
        ?.slice(1)
        .map(Number)
      if (at) return shell(`input tap ${(at[0] + at[2]) / 2} ${(at[1] + at[3]) / 2}`)
      await pause(500)
    }
    throw Error(`휴대폰에 ${what} 보이지 않음`)
  }
  // Only the check of the question itself is asked.
  const allow = () => shell(`pm grant ${app} ${alerts}`)
  if (androidPush()) await allow()
  await start()
  const controls = pageDevice(() => page, touch)
  return {
    ...controls,
    /**
     * After a real touch the app asks before it leaves something unsaved, and that question stays on the screen.
     * A check that only moves on does not mean to be asked. Leaving as a person does goes through the app itself.
     */
    async open(url) {
      await page
        .evaluate(() => {
          // The listeners of the app come first and cannot be stopped, so what they ask for is dropped instead.
          const prevent = Event.prototype.preventDefault
          Event.prototype.preventDefault = function () {
            if (this.type !== 'beforeunload') prevent.call(this)
          }
          Object.defineProperty(BeforeUnloadEvent.prototype, 'returnValue', { set() {}, get: () => '' })
        })
        .catch(() => {})
      await controls.open(url)
    },
    title,
    origin: https.origin,
    kind: 'Android 앱, 에뮬레이터',
    offline: (value) => line.offline(value),
    /** The way from the emulator to this Mac once broke in the middle of a run. Says so when it had to be laid again. */
    async ready() {
      const reached = async () =>
        page.url().startsWith(https.origin) &&
        (await page
          .evaluate(() =>
            fetch('/login', { cache: 'no-store', signal: AbortSignal.timeout(10_000) }).then(({ ok }) => ok),
          )
          .catch(() => false))
      if (await reached()) return
      // The page may have been on its way somewhere.
      await pause(1000)
      if (await reached()) return
      const left = await adb('reverse', '--list').catch((error) => error.message)
      const whole = left.includes(port)
      // Also when it is on the list, which does not say that anything gets through.
      await adb('reverse', port, 'tcp:' + https.port)
      await page.goto(https.origin + '/app').catch(() => {})
      if (!(await reached())) {
        // An app that has crashed stays closed, and would fail every check that follows.
        await start().catch(() => {})
        if (await reached()) return ('앱이 닫혀 있어 다시 켬 ' + (await trouble().catch(() => ''))).trim()
        throw Error(`에뮬레이터가 시험 서버에 닿지 않음. 남은 통로: ${left || '없음'}`)
      }
      return whole
        ? '통로가 목록에는 있는데 닿지 않아 다시 잇고 화면을 엶. 통로가 막혔거나 앱이 스스로 돌아오지 못한 것'
        : '시험 서버로 가는 통로가 끊겨 다시 이음'
    },
    restart: start,
    goBack: () => shell('input keyevent KEYCODE_BACK'),
    async away() {
      await shell('input keyevent KEYCODE_HOME')
      await pause(3000)
      await shell(`am start -W -n ${app}/app.mingle.dev.MainActivity`)
    },
    /** Presses save on the system's own screen and reads the file that is then on the phone. */
    async saved(name) {
      const file = `/sdcard/Download/${name}`
      for (let attempt = 0; attempt < 60; attempt++) {
        if ((await shell(`ls ${file} 2>/dev/null`)) === file) {
          const body = await shell(`cat ${file}`)
          // The system makes the file first, and the app fills it after that.
          if (body) {
            await shell(`rm ${file}`)
            return body
          }
        }
        const screen = await shell(
          'uiautomator dump /sdcard/mingle.xml >/dev/null 2>&1; cat /sdcard/mingle.xml',
        )
        const at = screen
          .match(/<node[^>]*resource-id="android:id\/button1"[^>]*>/)?.[0]
          .match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)
          ?.slice(1)
          .map(Number)
        if (at) await shell(`input tap ${(at[0] + at[2]) / 2} ${(at[1] + at[3]) / 2}`)
        await pause(500)
      }
      throw Error('휴대폰에 파일이 저장되지 않음')
    },
    async turn(sideways) {
      await shell('settings put system accelerometer_rotation 0')
      await shell(`settings put system user_rotation ${sideways ? 1 : 0}`)
    },
    /** The app in front, which is another one after a link that leads outside. */
    front,
    push: Boolean(androidPush()),
    /** What the phone holds from the app: the text of each notification, title and body in one. */
    async notes() {
      const all = await shell('dumpsys notification --noredact')
      const list = all.slice(all.indexOf('Notification List:')).split(/\n {2}\S/)[0]
      return list
        .split('NotificationRecord(')
        .filter((one) => one.includes(`pkg=${app} `))
        .map((one) =>
          ['title', 'text']
            .map((key) => one.match(new RegExp(`android\\.${key}=\\S+ \\(([^]*?)\\)\\n`))?.[1] ?? '')
            .join(' ')
            .trim(),
        )
        .filter(Boolean)
    },
    /** Closes the app as a swipe in the list of recent apps does. Nothing of it runs after that. */
    async leave() {
      await shell('input keyevent KEYCODE_HOME')
      for (let attempt = 0; await running(); attempt++) {
        if (attempt > 100) throw Error('앱이 뒤로 가지 않았습니다.')
        await pause(100)
      }
      const task = (await shell('am stack list')).match(new RegExp(`taskId=(\\d+): ${app}/`))?.[1]
      if (task) await shell(`am stack remove ${task}`)
      for (let attempt = 0; await shell(`pidof ${app}`); attempt++) {
        if (attempt > 30) throw Error('앱이 닫히지 않음')
        await shell(`am kill ${app}`)
        await pause(300)
      }
    },
    behind: () => shell('input keyevent KEYCODE_HOME'),
    async back() {
      await shell(`am start -W -n ${app}/app.mingle.dev.MainActivity`)
      await attach()
    },
    /** Pulls down the notifications and presses the one with these words. */
    async openNote(words) {
      await shell('cmd statusbar expand-notifications')
      await press((node) => node.includes(words), `‘${words}’ 알림이`)
      for (let attempt = 0; (await front()) !== app; attempt++) {
        if (attempt > 50) throw Error('알림을 눌러도 앱이 열리지 않음')
        await pause(200)
      }
      await attach()
    },
    /** The app as on the day it was installed, which asks about notifications. `allow` ends that. */
    async fresh() {
      await shell(`pm clear ${app}`)
      await shell(`pm revoke ${app} ${alerts}`)
      await start()
    },
    refuse: () => press((node) => /permission_deny_button"/.test(node), '알림 권한을 묻는 창이'),
    allow,
    own: app,
    // The whole screen, with the keyboard and the system bars.
    shot: (path) => device.screenshot({ path }),
    trouble,
    close: () => {},
  }
}
