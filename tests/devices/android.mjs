import { execFile, execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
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
// The test app sits next to the ordinary one, so a phone in daily use keeps its own login.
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
    execFileSync('./gradlew', ['-q', 'assembleDeviceTest'], {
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

/** The Android app, on the phone named by MINGLE_ANDROID_SERIAL or on an emulator of its own. */
export async function androidDevice({ origin, line, title, show, closing }) {
  if (!existsSync(tool)) throw Error('Android SDK를 찾지 못했습니다. ANDROID_HOME을 지정하세요.')
  const phone = process.env.MINGLE_ANDROID_SERIAL
  const serial = phone ?? `emulator-${emulator.port}`
  const adb = async (...args) => (await run(tool, ['-s', serial, ...args])).stdout.trim()
  const online = () =>
    adb('get-state').then(
      (state) => state === 'device',
      () => false,
    )
  const https = await secure(line, origin)
  closing.push(() => https.close())
  const apk = build(https)
  if (!(await online())) {
    if (phone) throw Error('MINGLE_ANDROID_SERIAL의 휴대폰이 연결되지 않았습니다.')
    const started = spawn(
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
      { stdio: 'ignore', detached: true },
    )
    closing.push(async () => {
      await adb('emu', 'kill')
      for (let attempt = 0; attempt < 100 && started.exitCode === null; attempt++) await pause(200)
    })
  }
  for (let attempt = 0; ; attempt++) {
    if ((await adb('shell', 'getprop', 'sys.boot_completed').catch(() => '')) === '1') break
    if (attempt > 180) throw Error('Android 기기가 준비되지 않았습니다.')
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
  async function start() {
    // Leaving the app first is what a person does, and when the app writes the login down.
    await device.shell('input keyevent KEYCODE_HOME')
    await pause(1000)
    await device.shell(`am force-stop ${app}`)
    await device.shell(`am start -W -n ${app}/app.mingle.dev.MainActivity`)
    page = await (await device.webView({ pkg: app })).page()
    await page.waitForURL(https.origin + '/**')
  }
  await start()
  return {
    ...pageDevice(() => page),
    title,
    origin: https.origin,
    kind: phone ? 'Android 앱, 실제 휴대폰' : 'Android 앱, 에뮬레이터',
    offline: (value) => line.offline(value),
    restart: start,
    // The whole screen, with the keyboard and the system bars.
    shot: (path) => device.screenshot({ path }),
    close: () => {},
  }
}
