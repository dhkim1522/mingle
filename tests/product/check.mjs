import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { setTimeout as pause } from 'node:timers/promises'
import { chromium } from '@playwright/test'
import { acquireTestLock } from '../../scripts/local-runtime.mjs'
import { access, isolation } from './access.mjs'
import { account } from './account.mjs'
import { accountRecovery } from './account-recovery.mjs'
import { addressBook } from './address-book.mjs'
import { amountRoute } from './amount-route.mjs'
import { approvalFormsTest, draftWithoutPolicy } from './approval-forms.mjs'
import { approvalList } from './approval-list.mjs'
import { approvalNotices } from './approval-notices.mjs'
import { approveTogether } from './approve-together.mjs'
import { attendanceNetworkTest } from './attendance-network.mjs'
import { autoClockOutTest } from './auto-clock-out.mjs'
import { board } from './board.mjs'
import { boundaries } from './boundaries.mjs'
import { businessTest } from './business.mjs'
import { capacity } from './capacity.mjs'
import { chatImages } from './chat-images.mjs'
import { chatStart } from './chat-start.mjs'
import { clockDays } from './clock-days.mjs'
import { companyCalendar } from './company-calendar.mjs'
import { companyLogo } from './company-logo.mjs'
import { companyShare } from './company-share.mjs'
import { driveScreens, driveShareScreens, driveShareTest, driveSharingEnds, driveTest } from './drive.mjs'
import { editConflicts } from './edit-conflicts.mjs'
import { executables } from './executable.mjs'
import { fileDrop } from './file-drop.mjs'
import { firstPolicies } from './first-policies.mjs'
import { flexClockTest } from './flex-clock.mjs'
import { companiesTakeTurns, gracefulStop } from './graceful-stop.mjs'
import { formOwnerTest } from './form-owner.mjs'
import { formRouteTest } from './form-route.mjs'
import { formerNames } from './former-names.mjs'
import { holidaysTest, workEveryDay } from './holidays.mjs'
import { homeTest } from './home.mjs'
import { inboxPages } from './inbox-pages.mjs'
import { inquiryTest } from './inquiry.mjs'
import { invitations } from './invitations.mjs'
import { keepDrafts } from './keep-drafts.mjs'
import { lastEditor } from './last-editor.mjs'
import { leaveLedgerTest } from './leave-ledger.mjs'
import { lessInput } from './less-input.mjs'
import { lostConnection } from './lost-connection.mjs'
import { mailTest } from './mail.mjs'
import { mailBox } from './mail-box.mjs'
import { mailCompose, mailFromPush } from './mail-compose.mjs'
import { legacyLogin, managedAccounts, schema } from './managed-accounts.mjs'
import { docker, fixture, localDirectory, testPort, testSite } from './managed-login.mjs'
import { memberGroups } from './member-groups.mjs'
import { menuOrder } from './menu-order.mjs'
import { messageForwards } from './message-forward.mjs'
import { migrateLegacy } from './migration.mjs'
import { missedShiftsTest } from './missed-shifts.mjs'
import { myProfile } from './my-profile.mjs'
import { navigation } from './navigation.mjs'
import { notificationDelivery } from './notification-delivery.mjs'
import { noticePerformance } from './notice-performance.mjs'
import { notificationPreferences, notifications, openedByNotification } from './notifications.mjs'
import { office } from './office.mjs'
import { onboarding } from './onboarding.mjs'
import { operations } from './operations.mjs'
import { operatorOtp } from './operator-otp.mjs'
import { issuingGoesOn, othersGoOn } from './others-go-on.mjs'
import { overtimeTest } from './overtime.mjs'
import { passwordLinksOff } from './password-links-off.mjs'
import { passwordReissue } from './password-reissue.mjs'
import { measurePerformance } from './performance.mjs'
import { phoneApp, windowsApp } from './phone-app.mjs'
import { localParticipants, parallelLogin } from './pilot-concurrency.mjs'
import { measurePilot } from './pilot-performance.mjs'
import { preferences } from './preferences.mjs'
import { presence, statusReads } from './presence.mjs'
import { quietUpdate } from './quiet-update.mjs'
import { readsGoOn } from './reads-go-on.mjs'
import { realtime } from './realtime.mjs'
import { rendering } from './rendering.mjs'
import { reopen } from './reopen.mjs'
import { restore } from './restore.mjs'
import { roomMenu } from './room-menu.mjs'
import { roomNotices } from './room-notices.mjs'
import { savesGoOn } from './saves-go-on.mjs'
import { schedulePerformance } from './schedule-performance.mjs'
import { scheduleUI } from './schedule-ui.mjs'
import { ruleLimitsTest } from './rule-limits.mjs'
import { screening } from './screening.mjs'
import { securityTest } from './security.mjs'
import { sessionLocks } from './session-locks.mjs'
import { staffTest } from './staff.mjs'
import { taskList } from './task-list.mjs'
import { teamOrder } from './team-order.mjs'
import { timeInput } from './time-input.mjs'
import { visualInstant } from './visual-fixture.mjs'
import { workHistory } from './work-history.mjs'
import { worklogPerformance, worklogTest } from './worklog.mjs'
import { workspace } from './workspace.mjs'

const lock = await acquireTestLock(testPort + 3, true)
const origin = testSite
process.env.MINGLE_TEST_RUN = randomBytes(16).toString('hex')
const opts = {
  env: {
    UV_THREADPOOL_SIZE: '7',
    ...process.env,
    MINGLE_INSTANCE: 'test',
    MINGLE_PASSWORD_LINKS_ENABLED: 'true',
  },
  stdio: 'inherit',
}
if (['--pilot', '--performance'].includes(process.argv[2])) opts.env.MINGLE_LOGIN_TIMING = '1'
const local = (action) => execFileSync(process.execPath, ['apps/server/dist/local.js', action], opts)
let server, browser
function shutdownDatabase() {
  local('down')
  if (!docker && existsSync(localDirectory('test'))) throw Error('Test cluster was not removed')
}
// pg_ctl starts a detached process. Release the test port even after Ctrl+C.
if (!docker) {
  for (const [signal, code] of [
    ['SIGINT', 130],
    ['SIGTERM', 143],
  ]) {
    process.once(signal, () => {
      server?.kill()
      shutdownDatabase()
      process.exit(code)
    })
  }
}
async function stopServer() {
  if (server?.exitCode === null && server.signalCode === null) {
    const stopped = once(server, 'exit')
    server.kill()
    await stopped
  }
}
async function start(enabled = true) {
  const preload =
    process.argv[2] === '--performance'
      ? ['--import', './tests/product/db-latency.mjs']
      : process.argv[2]
        ? []
        : ['--import', './tests/product/slow-outside.mjs']
  const started = performance.now()
  const env = { ...opts.env }
  if (!enabled) delete env.MINGLE_PASSWORD_LINKS_ENABLED
  server = spawn(process.execPath, [...preload, 'apps/server/dist/main.js'], { ...opts, env })
  for (let attempt = 0; attempt < 100 && server.exitCode === null; attempt++) {
    await pause(150)
    const response = await fetch(origin + '/login', { signal: AbortSignal.timeout(750) }).catch(() => null)
    if (response?.ok && server.exitCode === null) return performance.now() - started
  }
  throw Error('Test app did not start')
}
async function sampleApp() {
  // The functional suite needs empty rooms and boards. Use a fresh test volume for UI scenarios.
  local('up')
  const sample = readFileSync('apps/server/sample.sql', 'utf8')
  const sql =
    process.env.MINGLE_VISUAL === '1' ? sample.replaceAll('now()', `TIMESTAMPTZ '${visualInstant}'`) : sample
  await fixture(origin, (db) => db.query(sql))
  return start()
}

// The whole run comes from one address. Wrong passwords of earlier steps are not to count against later ones.
const freeSignIns = () => fixture(origin, (db) => db.query('DELETE FROM login_attempts'))
// CI runs the two parts side by side, each on a database of its own. Here they run one after the other, as the
// second goes on with what the first left behind. Alone it starts from the companies of `access` and `staffTest`.
const part = process.env.MINGLE_PRODUCT_PART
if (part && !['first', 'second'].includes(part)) throw Error('MINGLE_PRODUCT_PART is first or second')

async function product() {
  if (part !== 'second') await beforeAccounts()
  const keys = await existingCompanies()
  if (part !== 'second') await peopleAndWork(keys)
  else {
    await access(origin, keys)
    // Contracts and corrections for the recovery at the end.
    await staffTest(origin, keys, browser)
  }
  if (part !== 'first') await rulesAndFiles(keys)
}

async function beforeAccounts() {
  await screening()
  await executables()
  console.log('PASS · local denylist and antivirus interface, unavailable and rejected responses')
  local('up')
  await start(false)
  browser = await chromium.launch()
  const first = JSON.parse(readFileSync(localDirectory('test') + '/accounts.json', 'utf8'))
  await passwordLinksOff(browser, origin, first)
  await issuingGoesOn(origin, first)
  console.log('PASS · default OFF, temporary issuance and reissue, hidden recovery and disabled endpoints')
  await stopServer()
  shutdownDatabase()
}

async function existingCompanies() {
  browser ??= await chromium.launch()
  local('up')
  await migrateLegacy(origin)
  console.log('PASS · legacy account split, conflicting signup, owner migration and author retention')
  await isolation()
  await schema(origin)
  console.log('PASS · tenant isolation, login domain, owner and membership constraints')
  await start()
  await workEveryDay(origin)
  const keys = JSON.parse(readFileSync(localDirectory('test') + '/accounts.json', 'utf8'))
  await legacyLogin(origin, keys)
  console.log('PASS · password-only sign-in for previously enrolled platform, admin and member accounts')
  return keys
}

async function peopleAndWork(keys) {
  await operatorOtp(browser, origin, keys)
  console.log('PASS · operator second step: registration, single use, recovery codes, limits and screens')
  await inquiryTest(browser, origin)
  console.log('PASS · landing page inquiry: other origins, wrong values, form and mail')
  await access(origin, keys)
  console.log('PASS · sessions, company provisioning and recovery, tenant isolation and audit')
  await realtime(origin, keys)
  console.log('PASS · live subscription and invalidation')
  await account(browser, origin, keys)
  console.log('PASS · password sign-in, multi-tab logout, manager and operator')
  await onboarding(browser, origin, keys)
  console.log(
    'PASS · single issuance, XLSX preview, CSV validation and issuance, mobile password setup, reset and link reuse rejection',
  )
  await accountRecovery(browser, origin, keys)
  console.log(
    'PASS · recovery address: one reply for everyone, digits, limits, races, isolation, notices, audit and screens',
  )
  await workspace(browser, origin, keys)
  console.log('PASS · conversation, team board, conflicts and calendar')
  await chatImages(browser, origin, keys)
  console.log('PASS · images in conversation, album, viewer, retry and refused original')
  await board(browser, origin, keys)
  console.log('PASS · column creation, drag and drop, ordering, keyboard, mobile and access control')
  await taskList(browser, origin, keys)
  console.log(
    'PASS · every task in the list, what was finished long ago off the board, cards without a project',
  )
  await companyCalendar(origin, keys)
  await scheduleUI(browser, origin, keys)
  console.log('PASS · desktop and mobile schedule audience, editing and calendar filters')
  console.log(
    'PASS · company calendar absences, meeting and company event rights, team overlays and isolation',
  )
  await preferences(browser, origin, keys)
  console.log('PASS · personal appearance, cross-account isolation, keyboard and default view settings')
  await menuOrder(browser, origin, keys)
  console.log('PASS · own menu order: drag, touch, keyboard, defaults, unread mark, sign-in and isolation')
  await navigation(browser, origin, keys)
  console.log('PASS · slow login, three screen retries, history and overlapping settings edits')
  await phoneApp(browser, origin, keys)
  await windowsApp(browser, origin, keys)
  console.log('PASS · phone app back button, saving, admin in one window and iPhone safe area')
  await homeTest(origin, keys, browser)
  await missedShiftsTest(origin, keys, browser)
  console.log("PASS · home: clock-in, forgotten clock-out, today's work, approvals, schedule and isolation")
  await reopen(origin, keys, browser)
  console.log('PASS · home and calendar open again at once and keep nothing past the sign-in or a refusal')
  await keepDrafts(browser, origin, keys)
  console.log(
    'PASS · nothing being written is lost to a reload, a reconnect, Escape, a colleague or an app update',
  )
  await quietUpdate(browser, origin, keys)
  console.log('PASS · a new version opens out of sight, once, and waits for anything under way')
  await overtimeTest(origin, keys, browser)
  console.log('PASS · early leave and overtime: marks, requests, decisions, corrections, leave and isolation')
  await flexClockTest(origin, keys, browser)
  console.log('PASS · flexible hours: clock-in after approved leave and the planned end on home')
  await autoClockOutTest(origin, keys, browser)
  console.log('PASS · recorded clock-out: leave, days off, overtime by date, missing days and isolation')
  await staffTest(origin, keys, browser)
  console.log('PASS · attendance, correction, HR scope and contract versions')
  await worklogTest(origin, keys, browser)
  console.log(
    'PASS · work log: same numbers as the member sees, totals, periods, HR scope, isolation and screens',
  )
  await attendanceNetworkTest(origin, keys, browser)
  console.log('PASS · office clock-in by company network, forged headers, blocked-day requests and isolation')
  await freeSignIns()
  await operations(browser, origin, keys)
  console.log('PASS · policies, approval, attachment, delegation and mobile half-day')
  await firstPolicies(browser, origin, keys)
  console.log('PASS · first policies from the usual choices and a reason for each refusal')
  await office(browser, origin, keys)
  console.log('PASS · work schedules, leave applications and document resubmission')
}

async function rulesAndFiles(keys) {
  await companyLogo(browser, origin, keys)
  console.log('PASS · company logo upload, validation, same-company display, isolation and removal')
  await businessTest(origin, keys)
  console.log('PASS · leave accounting, policy versions and concurrent decisions')
  await leaveLedgerTest(origin, keys, browser)
  await ruleLimitsTest(origin, keys)
  console.log('PASS · releases in order, leave of the next period, automatic grants and corrected hire dates')
  await lessInput(browser, origin, keys)
  console.log('PASS · suggested codes, tidied input, error timing and leave adjustments')
  await timeInput(browser, origin, keys)
  console.log(
    'PASS · times typed as digits or picked on a phone: schedule, correction, quiet hours and policy',
  )
  await holidaysTest(origin, keys, browser)
  console.log(
    'PASS · public holidays and company closures: list, races, isolation, calendar, home and leave deduction',
  )
  await approvalFormsTest(origin, keys)
  await draftWithoutPolicy(origin, keys, browser)
  console.log('PASS · approval forms by company, required items and pinned versions')
  await formOwnerTest(origin, keys)
  console.log('PASS · one approval form owner, refusals and hand-back to the top administrator')
  await boundaries(origin, keys)
  console.log('PASS · contact privacy, attachments, notifications, operator access and correction')
  await messageForwards(origin, keys)
  console.log('PASS · same-company forwarding, system lines and pre-join messages refused')
  await presence(origin, keys)
  await statusReads(browser, origin, keys)
  console.log('PASS · member status, automatic attendance and leave, expiry and company isolation')
  await invitations(origin, keys)
  console.log('PASS · invitations across companies, join point, quotes, search, files and direct rooms')
  await roomMenu(origin, keys)
  console.log(
    'PASS · unnamed groups, rename versions, personal pin and alerts, leaving groups and direct rooms',
  )
  await roomNotices(origin, keys)
  console.log('PASS · room notices: one current notice, copies, versions, join point and isolation')
  await mailTest(origin, keys)
  await mailBox(browser, origin, keys)
  await mailCompose(browser, origin, keys)
  console.log(
    'PASS · company mail: delivery once, blind copies, own mailbox, search, moves, failures and isolation',
  )
  await notifications(origin, keys)
  await notificationPreferences(browser, origin, keys)
  await openedByNotification(browser, origin, keys)
  await inboxPages(browser, origin, keys)
  await mailFromPush(browser, origin, keys)
  console.log('PASS · notification visibility, device preferences, preview, consent and opt-out')
  notificationDelivery(origin)
  await freeSignIns()
  await securityTest(browser, origin, keys)
  console.log('PASS · account security, sign out other sessions, shared login throttle and outbox delivery')
  await lostConnection(origin, keys)
  console.log('PASS · a database connection lost during a request fails only that request')
  await readsGoOn(origin, keys)
  console.log('PASS · looking at every screen while a save holds the company')
  await savesGoOn(origin, keys)
  console.log('PASS · messages, attendance and sign-in while an ordinary save holds the company')
  await companyShare(origin, keys)
  console.log('PASS · a company that is held up leaves connections for the others and the health check')
  await othersGoOn(origin, keys)
  console.log(
    'PASS · nobody else waits for a file, a domain lookup or a password, and unrecorded files are removed',
  )
  await sessionLocks(origin, keys)
  console.log(
    'PASS · same-session requests in parallel, renewal without waiting, expiry, logout, rotation, password and membership races',
  )
  await managedAccounts(origin, keys)
  console.log(
    'PASS · closed signup, batch rollback, functional role scoping, departure and ownership transfer',
  )
  await memberGroups(browser, origin, keys)
  console.log(
    'PASS · member groups, company isolation, departed members and group chat from the address book',
  )
  await lastEditor(origin, keys)
  console.log(
    'PASS · last editor of tasks and schedules: operator, departed member, team, audience and company isolation',
  )
  await workHistory(origin, keys)
  console.log(
    'PASS · saved tasks, schedules and meetings in the audit: values before and after, no text, handover and company isolation',
  )
  await addressBook(browser, origin, keys)
  console.log('PASS · address book teams, extra posts, search, contact copy and own status')
  await myProfile(browser, origin, keys)
  console.log(
    'PASS · own photo and phone number, colleagues, admin removal, other sign-ins and company isolation',
  )
  await driveTest(origin, keys)
  await driveScreens(browser, origin, keys)
  console.log(
    'PASS · drive: files, folders, refused programs and macros, company limit, trash, cleanup, isolation and screens',
  )
  await fileDrop(browser, origin, keys)
  console.log(
    'PASS · files dropped and pasted into chat, mail and drive, and messages in the middle of the screen',
  )
  await driveShareTest(origin, keys)
  await driveShareScreens(browser, origin, keys)
  await driveSharingEnds(browser, origin, keys)
  console.log(
    'PASS · shared folders: view and edit, teams below, revoked access, moving with its audience, departures and screens',
  )
  await freeSignIns()
  await passwordReissue(origin, keys)
  console.log('PASS · a reissued password keeps mail, approvals and missing days, and lets nobody in')
  await clockDays(browser, origin, keys)
  console.log('PASS · clock-in on flexible days off, hours from midnight and a screen left open overnight')
  await amountRoute(browser, origin, keys)
  console.log('PASS · amount route without its author: fixed for the others, chosen when nobody is left')
  await approvalNotices(browser, origin, keys)
  console.log('PASS · approval alerts name the outcome and the person')
  await approveTogether(browser, origin, keys)
  console.log('PASS · answering several documents together, refused and lost answers, delegated documents')
  await approvalList(browser, origin, keys)
  console.log('PASS · approval boxes by role, own history, status filter and submission dates')
  await chatStart(browser, origin, keys)
  console.log('PASS · first chat screen: unread, last conversation, leaving, search and no conversation')
  await formRouteTest(browser, origin, keys)
  console.log(
    'PASS · forms approved by the leads above the author: fixed route, changes, fallback, isolation',
  )
  await formerNames(browser, origin, keys)
  console.log('PASS · real names of departed and suspended members on what they left, company isolation')
  await editConflicts(browser, origin, keys)
  console.log(
    'PASS · simultaneous edits: merging, last save, changed audience, cancelled schedules, repeated conflicts, lost response, moved time zone and HR',
  )
  await teamOrder(browser, origin, keys)
  console.log('PASS · organization order: drag, touch, keyboard, stale lists, races and isolation')
  await companiesTakeTurns()
  await gracefulStop(origin, keys, server)
  await start()
  console.log('PASS · a stopping server finishes open requests, slow push services delay only their company')
  await restore(keys)
  if (process.env.MINGLE_CAPACITY === '1') await capacity(keys)
}

try {
  if (process.argv[2] === '--pilot') {
    await sampleApp()
    browser = await chromium.launch()
    const keys = JSON.parse(readFileSync(localDirectory('test') + '/accounts.json', 'utf8'))
    await measurePilot(
      browser,
      {
        origin,
        keys: () => keys,
        async verify() {
          const info = await fetch(origin + '/health/ready')
          if (!info.ok || (await info.json()).release !== 'local') throw Error('Unexpected local build')
        },
      },
      'warm',
    )
    await parallelLogin(origin, await localParticipants(origin, keys))
  } else if (process.argv[2] === '--layout' || process.argv[2] === '--performance') {
    const startup = await sampleApp()
    if (process.argv[2] === '--layout') execFileSync(process.execPath, ['tests/product/layout.mjs'], opts)
    else {
      browser = await chromium.launch()
      await measurePerformance(
        browser,
        origin,
        startup,
        JSON.parse(readFileSync(localDirectory('test') + '/accounts.json', 'utf8')),
      )
      await schedulePerformance(
        origin,
        JSON.parse(readFileSync(localDirectory('test') + '/accounts.json', 'utf8')),
      )
      await noticePerformance(
        origin,
        JSON.parse(readFileSync(localDirectory('test') + '/accounts.json', 'utf8')),
      )
      await worklogPerformance(
        origin,
        JSON.parse(readFileSync(localDirectory('test') + '/accounts.json', 'utf8')),
      )
    }
  } else if (process.argv[2] === '--rendering') {
    local('up')
    await start()
    await rendering(origin, JSON.parse(readFileSync(localDirectory('test') + '/accounts.json', 'utf8')))
  } else await product()
} finally {
  try {
    await browser?.close()
    await stopServer()
  } finally {
    try {
      shutdownDatabase()
    } finally {
      lock.close()
    }
  }
}
