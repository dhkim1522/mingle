import { execFileSync, spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { once } from 'node:events'
import { setTimeout as pause } from 'node:timers/promises'
import { chromium } from '@playwright/test'
import { access, isolation } from './access.mjs'
import { onboarding } from './mail.mjs'
import { account } from './account.mjs'
import { workspace } from './workspace.mjs'
import { realtime } from './realtime.mjs'

const origin = 'http://127.0.0.1:49850'
const opts = { env: { ...process.env, MINGLE_INSTANCE: 'test' }, stdio: 'inherit' }
const local = (action) => execFileSync(process.execPath, ['apps/server/dist/local.js', action], opts)
let server, browser
async function start() {
  server = spawn(process.execPath, ['apps/server/dist/main.js'], opts)
  for (let attempt = 0; attempt < 100 && server.exitCode === null; attempt++) {
    await pause(150)
    const response = await fetch(origin + '/login', { signal: AbortSignal.timeout(750) }).catch(() => null)
    if (response?.ok && server.exitCode === null) return
  }
  throw Error('Test app did not start')
}
try {
  local('up')
  await isolation()
  console.log('PASS · company row policies')
  await start()
  const keys = JSON.parse(readFileSync('apps/server/.local/test/accounts.json', 'utf8'))
  await access(origin, keys)
  console.log('PASS · session, invitation, reset, tenant isolation, access and audit')
  await realtime(origin, keys)
  console.log('PASS · live subscription and invalidation')
  browser = await chromium.launch()
  await account(browser, origin, keys)
  console.log('PASS · sign-in, company switch, manager and operator')
  await onboarding(browser, origin, keys)
  console.log('PASS · invitation, mail links and password recovery on mobile')
  await workspace(browser, origin, keys)
  console.log('PASS · conversation, team board, conflicts and calendar')
} finally {
  await browser?.close()
  if (server?.exitCode === null && server.signalCode === null) {
    const stopped = once(server, 'exit')
    server.kill()
    await stopped
  }
  local('down')
}
