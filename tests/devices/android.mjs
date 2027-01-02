import { execFile, execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, openSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { promisify } from 'node:util'
import { _android } from '@playwright/test'
import { pageDevice } from './browser.mjs'
import { secure } from './secure.mjs'

const run = promisify(execFile)
const root = resolve(import.meta.dirname, '../..')
const sdk = process.env.ANDROID_HOME ?? join(homedir(), 'Library/Android/sdk')
const tool = join(sdk, 'platform-tools/adb')
const emulator = { name: 'mingle_test', port: 5584 }
// The test app sits next to the ordinary one, which keeps its own login.
const app = 'app.mingle.dev.test'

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
  mkdirSync(raw, { recursive: true })
  writeFileSync(join(raw, 'device_test_cert.pem'), cert)
  sync(origin)
  try {
    // Maven Central refuses GitHub's machines now and then.
    const mirror = process.env.CI ? ['-I', 'gradle/central-mirror.gradle'] : []
    execFileSync('./gradlew', ['-q', ...mirror, 'assembleDeviceTest'], {
      cwd: android,
      env: { ...process.env, ANDROID_HOME: sdk },
      stdio: ['ignore', 'ignore', 'inherit'],
    })
  } finally {
    rmSync(join(raw, 'device_test_cert.pem'))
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
    await device.shell(`am force-stop ${app}`)
    await device.shell(`am start -W -n ${app}/app.mingle.dev.MainActivity`)
    page = await (await device.webView({ pkg: app })).page()
    if (!offline) await page.waitForURL(https.origin + '/**')
  }
  await start()
  return {
    ...pageDevice(() => page),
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
      if (!(await reached())) throw Error(`에뮬레이터가 시험 서버에 닿지 않음. 남은 통로: ${left || '없음'}`)
      return whole
        ? '통로가 목록에는 있는데 닿지 않아 다시 잇고 화면을 엶. 통로가 막혔거나 앱이 스스로 돌아오지 못한 것'
        : '시험 서버로 가는 통로가 끊겨 다시 이음'
    },
    restart: start,
    back: () => shell('input keyevent KEYCODE_BACK'),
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
    front: async () =>
      (await shell('dumpsys activity activities')).match(/topResumedActivity=.* (\S+)\//)?.[1],
    own: app,
    // The whole screen, with the keyboard and the system bars.
    shot: (path) => device.screenshot({ path }),
    close: () => {},
  }
}
