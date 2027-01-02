import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import { seoulDay } from '../product/home.mjs'
import { dayText } from '../product/managed-login.mjs'
import { wait } from './browser.mjs'
import { leaveDay } from './company.mjs'

const button = (name, more) => ({ role: 'button', name, ...more })
const dialog = (name) => ({ role: 'dialog', ...(name ? { name } : {}) })
const nav = { role: 'navigation', name: '주 메뉴' }
const message = (text) => ({ role: 'article', has: text })
const room = (name) => button(undefined, { has: name, within: { role: 'complementary' } })
const token = (label) => `${label} ${randomUUID().slice(0, 6)}`

async function until(check, label, ms = wait) {
  const end = Date.now() + ms
  let last
  while (Date.now() < end) {
    last = await check()
    if (last) return last
    await pause(100)
  }
  assert.fail(label)
}

/** Opens a menu. A phone keeps the less used ones under 더보기, and hides the bar inside a conversation. */
export async function menu(device, name) {
  const direct = button(name, { within: nav })
  await until(
    async () => (await device.visible(direct)) || (await device.visible(button('더보기', { within: nav }))),
    `${device.title}에 메뉴가 보인다`,
  )
  if (await device.visible(direct)) return device.tap(direct)
  await device.tap(button('더보기', { within: nav }))
  await device.tap(button(name, { within: dialog('더보기') }))
}

const status = (device, path, membershipId) =>
  device.run(
    async ({ path, membershipId }) =>
      (await fetch('/v1' + path, { headers: { 'X-Membership-Id': membershipId } })).status,
    { path, membershipId },
  )

export async function signIn(device, person) {
  await device.open(device.origin + '/login')
  await device.see(button('로그인'))
  // An iPhone once had another password in the field than the one put there. Says so without the password.
  const fields = async () => {
    const [id, password] = [await device.value('아이디'), await device.value('비밀번호')]
    return { id: id === person.email, password: password === person.password, length: password.length }
  }
  let before
  for (let attempt = 0; attempt < 3 && !(before?.id && before.password); attempt++) {
    await device.fill('아이디', person.email)
    await device.fill('비밀번호', person.password)
    before = await fields()
    if (!(before.id && before.password))
      device.note(`로그인 칸에 넣은 값이 달라짐: ${JSON.stringify(before)}`)
  }
  await device.tap(button('로그인'))
  await device.see(nav).catch(async (error) => {
    const after = await fields().catch(() => '화면 없음')
    // Whether the request left at all, came back, and with what.
    const sent = await device
      .run(() => ({
        요청: performance
          .getEntriesByType('resource')
          .filter(({ name }) => name.includes('/v1/auth/'))
          .map(({ name, responseStatus, duration }) =>
            [name.split('/v1')[1].split('?')[0], responseStatus, Math.round(duration)].join(' '),
          ),
        버튼: document.querySelector('button[type=submit]')?.outerHTML.slice(0, 200),
        안내: [...document.querySelectorAll('[role=alert]')].map((one) => one.textContent),
      }))
      .catch((failed) => failed.message)
    throw Error(
      `${error.message}\n누르기 전 ${JSON.stringify(before)} 누른 뒤 ${JSON.stringify(after)} ${JSON.stringify(sent)}`,
      {
        cause: error,
      },
    )
  })
  device.person = person
}

async function signOut(device) {
  await device.run(async () => {
    const { token } = await (await fetch('/v1/auth/csrf?surface=app')).json()
    const { membershipId } = await (await fetch('/v1/auth/session')).json()
    await fetch('/v1/auth/sessions/current', {
      method: 'DELETE',
      headers: {
        'X-CSRF-Token': token,
        'X-Membership-Id': membershipId,
        'Idempotency-Key': Math.random().toString(36).slice(2).padEnd(16, '0'),
      },
    })
  })
  device.person = undefined
}

/** Puts a person on a device, whatever the scenario before left there. */
async function seat(device, person) {
  if (device.person === person) {
    await device.open(device.origin + '/app')
    await until(
      async () => (await device.visible(nav)) || (await device.visible(button('로그인'))),
      `${device.title}에 첫 화면이 뜬다`,
    )
    if (await device.visible(nav)) return
    // Nobody signed this person out. The next scenario signs in again, so that it can still run.
    device.person = undefined
    throw Error(`${device.title}에서 로그인이 풀려 있음`)
  }
  if (device.person) await signOut(device)
  await signIn(device, person)
}

async function openRoom(device, name) {
  await menu(device, '대화')
  // A phone goes straight to the conversation opened last, which covers the list.
  const back = button('대화 목록')
  await until(
    async () => (await device.visible(room(name))) || (await device.visible(back)),
    `${device.title}에 대화가 열린다`,
  )
  if (!(await device.visible(room(name)))) await device.tap(back)
  await device.tap(room(name))
  await device.see({ role: 'heading', name })
}

async function write(device, text) {
  await device.fill('메시지 보내기', text)
  await device.tap(button('메시지 전송'))
}

const group = (from, name, others) =>
  from.post('/rooms', { kind: 'group', name, otherMemberIds: others.map(({ id }) => id) })
/** How many messages wait for this person. Earlier checks may have left some. */
const unread = async (device) =>
  Number((await device.describe(button('대화', { within: nav })))?.match(/안 읽음 (\d+)건/)?.[1] ?? 0)

export { button, dialog, message, nav, openRoom, seat, shown, signOut, status, token, unread, until, write }

/** The order in which a device shows these messages, each as often as it is shown. */
const shown = async (device, texts) =>
  (await device.texts({ role: 'article' })).flatMap((text) => texts.filter((one) => text.includes(one)))

const every = ['android', 'iphone', 'windows']

/** `cases` names the items of checklist.md that a scenario covers, and the devices that do them themselves. */
export const scenarios = [
  {
    title: '로그인과 다시 열기',
    cases: { A01: every, A02: every },
    async run({ all, step }) {
      await step('앱을 껐다 켜도 로그인이 남는다', () =>
        Promise.all(
          all.map(async (device) => {
            await device.restart()
            await device.see(nav)
          }),
        ),
      )
    },
  },
  {
    title: '1:1 대화',
    cases: { D01: ['windows'] },
    async run({ iphone, windows, company, step, arrival }) {
      const { member, lead } = company
      await member.post('/rooms', { kind: 'direct', otherMemberIds: [lead.id] }, [200, 201])
      await menu(windows, '업무')
      await openRoom(iphone, lead.name)
      const first = token('점심 먹고 회의할까요?')
      const before = await unread(windows)
      await step('보낸 대화가 새로고침 없이 안 읽음으로 뜬다', async () => {
        const arrived = arrival(windows)
        await write(iphone, first)
        await until(async () => (await unread(windows)) === before + 1, '상대의 안 읽음이 하나 늘어난다')
        arrived()
      })
      await step('읽으면 안 읽음이 사라진다', async () => {
        await openRoom(windows, member.name)
        await windows.see(message(first))
        await until(async () => (await unread(windows)) <= before, '안 읽음이 다시 줄어든다')
      })
      const second = token('네, 1시에 봐요')
      await step('답장이 열린 대화에 바로 뜬다', async () => {
        const arrived = arrival(iphone)
        await write(windows, second)
        await iphone.see(message(second))
        arrived()
      })
    },
  },
  {
    title: '네 사람이 동시에 보내는 단체 대화',
    cases: { D03: every },
    async run({ all, company, step }) {
      const { admin, lead, member, designer } = company
      const name = token('동시 대화')
      await group(admin, name, [lead, member, designer])
      await Promise.all(all.map((device) => openRoom(device, name)))
      const rounds = 3
      const sent = all.flatMap((_, who) => Array.from({ length: rounds }, (_, at) => `[${who}-${at}] 확인`))
      await step('모두 함께 보낸다', () =>
        Promise.all(
          all.map(async (device, who) => {
            for (let at = 0; at < rounds; at++) await write(device, `[${who}-${at}] 확인`)
          }),
        ),
      )
      await step('누락과 중복이 없고 순서가 같다', async () => {
        const orders = await Promise.all(
          all.map((device) =>
            until(async () => {
              const order = await shown(device, sent)
              return new Set(order).size === sent.length && order
            }, `${device.title}에 ${sent.length}개가 모두 보인다`),
          ),
        )
        for (const order of orders) {
          assert.equal(order.length, sent.length, '중복이 없다')
          assert.deepEqual(order, orders[0], '순서가 같다')
        }
      })
    },
  },
  {
    title: '사진 보내기',
    cases: { D24: ['android'] },
    async run({ all, android, mac, company, step }) {
      const { admin, lead, member, designer } = company
      const name = token('사진 대화')
      await group(designer, name, [admin, lead, member])
      await Promise.all(all.map((device) => openRoom(device, name)))
      const file = `시안-${randomUUID().slice(0, 6)}.png`
      const data = await mac.run(() => {
        const canvas = Object.assign(document.createElement('canvas'), { width: 320, height: 200 })
        const paint = canvas.getContext('2d')
        paint.fillStyle = '#2266cc'
        paint.fillRect(0, 0, 320, 200)
        return canvas.toDataURL('image/png').split(',')[1]
      })
      await step('안드로이드에서 사진을 보낸다', async () => {
        await android.attach('파일 첨부', {
          name: file,
          mimeType: 'image/png',
          buffer: Buffer.from(data, 'base64'),
        })
        await android.see(button(file + ' 제거'))
        await android.tap(button('메시지 전송'))
      })
      await step('모든 기기에서 같은 사진이 열린다', () =>
        Promise.all(
          all.map(async (device) => {
            await device.see(button(file + ' 크게 보기'))
            await until(
              () =>
                device.run((label) => {
                  const img = document.querySelector(`button[aria-label="${label}"] img`)
                  if (!img?.complete || !img.naturalWidth) return false
                  const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 })
                  const paint = canvas.getContext('2d')
                  paint.drawImage(img, 0, 0, 1, 1)
                  const [r, g, b] = paint.getImageData(0, 0, 1, 1).data
                  return Math.abs(r - 34) < 6 && Math.abs(g - 102) < 6 && Math.abs(b - 204) < 6
                }, file + ' 크게 보기'),
              `${device.title}에 사진이 보인다`,
            )
          }),
        ),
      )
    },
  },
  {
    title: '휴가 신청과 승인',
    async run({ iphone, windows, company, step }) {
      const { member, lead, hr } = company
      const date = seoulDay(21)
      const used = async () => {
        const { items } = await hr.get(`/hr/records/${member.id}/leave-balances`)
        return items
          .filter((row) => row.fromDate <= date && date < row.untilDate)
          .reduce((sum, row) => sum + row.usedMinutes, 0)
      }
      const before = await used()
      await step('아이폰에서 휴가를 신청한다', async () => {
        await menu(iphone, '근태')
        await iphone.tap(button('내 휴가'))
        await iphone.tap(button('휴가 신청'))
        const panel = dialog('휴가 신청')
        await iphone.fill('시작일', date, panel)
        await until(async () => (await iphone.value('마지막 날', panel)) === date, '마지막 날이 채워진다')
        await iphone.see(button(/^결재자/, { has: lead.name, within: panel }))
        await iphone.tap(button('결재 요청', { within: panel }))
        await iphone.gone(panel)
      })
      assert.equal(await used(), before, '승인 전에는 차감하지 않는다')
      await step('윈도우에서 승인한다', async () => {
        await menu(windows, '결재')
        await windows.tap(button(undefined, { has: '연차 신청' }))
        await windows.tap(button('승인', { within: dialog() }))
        await windows.tap(button('승인 확정', { within: dialog() }))
        await windows.gone(dialog())
      })
      await step('결과가 신청한 기기에 뜨고 한 번만 차감된다', async () => {
        await iphone.open(iphone.origin + '/app')
        await menu(iphone, '근태')
        await iphone.tap(button('내 휴가'))
        await iphone.see(button(undefined, { has: new RegExp(`${dayText(date)}[^]*승인 완료`) }))
        assert.equal((await used()) - before, leaveDay)
      })
    },
  },
  {
    title: '업무와 출퇴근',
    async run({ iphone, windows, company, step }) {
      const { member, lead, dev } = company
      const title = token('시안 검토')
      await lead.post(`/teams/${dev.id}/tasks`, { title, assigneeId: member.id, dueOn: seoulDay() })
      const state = `${title} 상태 변경`
      await step('맡은 업무의 상태가 두 기기에서 같다', async () => {
        await menu(iphone, '업무')
        await menu(windows, '업무')
        await until(async () => (await windows.value(state)) === 'todo', '팀장에게 업무가 보인다')
        await iphone.choose(state, '진행 중')
        await until(async () => (await windows.value(state)) === 'doing', '바뀐 상태가 뜬다')
      })
      await step('출근과 퇴근이 기록된다', async () => {
        await menu(iphone, '홈')
        await iphone.tap(button('출근하기'))
        await iphone.see(button('퇴근하기'))
        assert.ok((await member.get('/me/shifts/current')).active)
        assert.equal((await lead.get('/members/' + member.id)).presence?.state, 'working')
        await iphone.tap(button('퇴근하기'))
        await iphone.see({ role: 'region', name: '오늘의 근무', has: '퇴근 완료' })
        assert.equal((await member.get('/me/shifts/current')).active, null)
      })
    },
  },
  {
    title: '다른 팀과 다른 회사의 자료',
    async run({ android, company, step }) {
      const { lead, designer, stranger, dev, member, admin } = company
      const task = await lead.post(`/teams/${dev.id}/tasks`, { title: token('개발 일정') })
      const secret = await group(lead, token('개발팀 대화'), [member, admin])
      const closed = async (person) => {
        for (const path of [`/tasks/${task.id}`, `/teams/${dev.id}/tasks`, `/rooms/${secret.id}/messages`])
          assert.ok([403, 404].includes(await status(android, path, person.id)), path + ' 거부')
      }
      await step('디자인팀 직원에게 열리지 않는다', async () => {
        await menu(android, '업무')
        await android.gone({ role: 'button', has: task.title })
        await closed(designer)
      })
      await step('다른 회사 직원에게 열리지 않는다', async () => {
        await seat(android, stranger)
        await closed(stranger)
      })
    },
  },
  {
    title: '연결이 끊긴 동안 온 대화',
    cases: { D29: ['android'], D30: ['android'] },
    async run({ android, iphone, company, step }) {
      const { member, designer, hr } = company
      const name = token('끊김 대화')
      await group(member, name, [designer, hr])
      await Promise.all([openRoom(android, name), openRoom(iphone, name)])
      const texts = ['연결 전', '끊긴 사이 하나', '끊긴 사이 둘', '끊긴 사이 셋'].map(token)
      await write(iphone, texts[0])
      await android.see(message(texts[0]))
      const own = token('끊긴 채 보낸 말')
      await step('끊긴 동안에는 오지 않는다', async () => {
        await android.offline(true)
        for (const text of texts.slice(1)) {
          await write(iphone, text)
          await iphone.see(message(text))
        }
        await write(android, own)
        assert.deepEqual(await shown(android, texts), texts.slice(0, 1))
      })
      await step('다시 연결하면 빠짐없이 한 번씩 보인다', async () => {
        await android.offline(false)
        await until(
          async () => (await shown(android, texts)).length >= texts.length,
          '놓친 대화가 모두 온다',
          40_000,
        )
        assert.deepEqual(await shown(android, texts), texts)
        if (await android.visible(button('전송 실패, 메뉴 열기'))) {
          await android.tap(button('전송 실패, 메뉴 열기'))
          await android.tap({ role: 'menuitem', name: '다시 보내기' })
        }
        await iphone.see(message(own), 40_000)
        assert.equal((await shown(iphone, [own])).length, 1)
      })
    },
  },
  {
    title: '한 사람이 두 기기에서',
    cases: { D31: ['android', 'windows'] },
    async run({ android, windows, iphone, company, step }) {
      const { lead, member } = company
      await seat(android, lead)
      await member.post('/rooms', { kind: 'direct', otherMemberIds: [lead.id] }, [200, 201])
      await menu(windows, '업무')
      await menu(android, '업무')
      await openRoom(iphone, lead.name)
      const text = token('자료 보냈어요')
      const before = await unread(windows)
      await step('두 기기에 안 읽음이 뜬다', async () => {
        await write(iphone, text)
        for (const device of [windows, android])
          await until(async () => (await unread(device)) === before + 1, `${device.title}에 안 읽음이 뜬다`)
      })
      await step('휴대폰에서 읽으면 PC에서도 사라진다', async () => {
        await openRoom(android, member.name)
        await android.see(message(text))
        await until(async () => (await unread(windows)) <= before, 'PC의 안 읽음도 줄어든다')
      })
    },
  },
  {
    title: '팀과 권한 변경',
    cases: { N09: ['iphone'], N10: ['iphone'] },
    async run({ mac, iphone, company, step }) {
      const { member, dev, design } = company
      const edit = async (change) => {
        await mac.open(mac.origin + '/admin')
        await mac.tap(button('조직 관리'))
        await mac.tap(button(undefined, { has: member.email }))
        await mac.tap(button(/^소속·역할/, { within: dialog() }))
        await change()
        await mac.tap(button('다음', { within: dialog() }))
        await mac.tap(button('저장', { within: dialog() }))
        await mac.gone(dialog())
      }
      const administrator = { role: 'checkbox', name: '관리자', within: dialog() }
      const closes = () => iphone.see(button('다시 로그인'), 20_000)
      const reply = (path) => status(iphone, path, member.id)
      await menu(iphone, '업무')
      assert.equal(await reply(`/teams/${dev.id}/tasks`), 200)
      assert.equal(await reply('/admin/overview'), 403)
      await step('관리자 권한을 주면 다시 로그인한 뒤 관리자 자료가 열린다', async () => {
        await edit(() => mac.tap(administrator))
        await closes()
        await signIn(iphone, member)
        assert.equal(await reply('/admin/overview'), 200)
      })
      await step('권한을 회수하고 팀을 바꾸면 열려 있던 화면이 닫힌다', async () => {
        await edit(async () => {
          await mac.tap(administrator)
          await mac.choose('주 소속 조직', design.name, dialog())
        })
        await closes()
      })
      await step('다시 로그인하면 새 팀의 자료만 열린다', async () => {
        await signIn(iphone, member)
        assert.equal(await reply('/admin/overview'), 403)
        assert.equal(await reply(`/teams/${design.id}/tasks`), 200)
        assert.ok([403, 404].includes(await reply(`/teams/${dev.id}/tasks`)))
      })
    },
  },
]
