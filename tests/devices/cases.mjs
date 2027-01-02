import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'
import { api } from '../product/access.mjs'
import { activateIssuedAccount } from '../product/password-links.mjs'
import { seoulDay, workRules } from '../product/home.mjs'
import {
  button,
  dialog,
  menu,
  message,
  openRoom,
  shown,
  signIn,
  signOut,
  status,
  token,
  unread,
  until,
  write,
} from './scenarios.mjs'

/** Every leave takes a day of its own, whichever device asks for it. */
let taken = 0
const say = (from, room, body) =>
  from.post(`/rooms/${room.id}/messages`, { clientMessageId: crypto.randomUUID(), body, attachmentIds: [] })
/** A file that `from` puts into a conversation by way of the server. */
async function sayFile(from, room, name, type, bytes, body = '가상 자료예요') {
  const clientMessageId = crypto.randomUUID()
  const form = new FormData()
  form.set('parentType', 'messageDraft')
  form.set('roomId', room.id)
  form.set('clientMessageId', clientMessageId)
  form.set('file', new Blob([bytes], { type }), name)
  const { id } = await from.post('/attachments', form)
  await until(async () => (await from.get('/attachments/' + id)).state === 'clean', '검사를 마친다')
  return from.post(`/rooms/${room.id}/messages`, { clientMessageId, body, attachmentIds: [id] })
}
const driveFile = async (person, name, text, folderId) => {
  const body = new FormData()
  if (folderId) body.append('folderId', folderId)
  body.append('file', new Blob([text], { type: 'text/plain' }), name)
  return person.request('POST', '/drive/files', body, 201)
}
/** A folder of `owner` that `reader` may look into, and a way to change who shares it. */
async function shared(owner, reader) {
  const name = token('공유 자료')
  const sharedWith = [{ kind: 'member', id: reader.id, role: 'view' }]
  const folder = await owner.post('/drive/shares', { name, sharedWith }, 201)
  await driveFile(owner, '안내.txt', '가상 안내', folder.id)
  const change = async (people) => {
    const now = (await owner.get('/drive/shares')).items.find(({ id }) => id === folder.id)
    await owner.request('PUT', `/drive/shares/${folder.id}`, { sharedWith: people }, 200, {
      'If-Match': now.etag,
    })
  }
  return { folder, name, change }
}
const canUpload = (person, folderId) =>
  driveFile(person, token('시도') + '.txt', '가상', folderId).then(
    () => true,
    () => false,
  )
const match = (one) => ({ 'If-Match': one.etag })
/** Files a document. Each step is the people who have to agree in it. */
async function file(author, title, steps, references = []) {
  const draft = await author.post('/approvals', { title, body: '가상 본문' })
  const { version } = (await author.get('/me/policies')).approval
  const stages = steps.map((people) => ({
    mode: people.length > 1 ? 'parallel' : 'sequential',
    approverIds: people.map(({ id }) => id),
  }))
  const body = { policyVersion: version, stages, referenceIds: references.map(({ id }) => id) }
  return author.post(`/approvals/${draft.id}/submit`, body, 200, match(draft))
}
async function decide(person, { id }, decision = 'approve', wanted = 200) {
  const doc = await person.get('/approvals/' + id)
  const step = doc.steps.find(({ state, approverId }) => state === 'active' && approverId === person.id)
  const reason = decision === 'reject' ? { reason: '가상 사유' } : {}
  return person.post(
    `/approvals/${id}/decisions`,
    { stepId: (step ?? doc.steps[0]).id, decision, ...reason },
    wanted,
    match(doc),
  )
}
/** A day of leave through the server, waiting for `approvers` one after the other. */
async function askLeave(me, date, approvers, more = {}) {
  const period = {
    leaveType: 'annual',
    unit: 'day',
    workMode: 'fixed',
    startsAt: `${date}T09:00:00+09:00`,
    endsAt: `${date}T18:00:00+09:00`,
  }
  const seen = await me.post('/me/leave-preview', { ...period, ...more }, 200)
  const { workPolicyVersion, leavePolicyVersion } = seen
  const input = { period, reason: '가상 사유', workPolicyVersion, leavePolicyVersion, ...more }
  const leave = await me.post('/me/leaves', input)
  const draft = await me.get('/approvals/' + leave.approvalId)
  const { version } = (await me.get('/me/policies')).approval
  const stages = approvers.map(({ id }) => ({ mode: 'sequential', approverIds: [id] }))
  await me.post(
    `/approvals/${draft.id}/submit`,
    { policyVersion: version, stages, referenceIds: [] },
    200,
    match(draft),
  )
  return leave
}
/** Signs the server client of a person in again after the company ended its session. */
const back = async (person, company) => {
  // The token belongs to the session that is gone.
  await person.get('/auth/csrf?surface=app')
  await person.login(person.email, person.password, company)
}
const cancelEvent = async (person, { id }) => {
  const path = '/company/events/' + id
  await person.post(path + '/cancel', undefined, [200, 204], match(await person.get(path)))
}
/** Asks the server as the app itself does, with the login of the app. */
const asApp = (device, person, method, path, body) =>
  device.run(
    async ({ member, method, path, body }) => {
      const { token } = await (await fetch('/v1/auth/csrf?surface=app')).json()
      const reply = await fetch('/v1' + path, {
        method,
        headers: {
          'X-Membership-Id': member,
          'X-CSRF-Token': token,
          'Content-Type': 'application/json',
          'Idempotency-Key': Math.random().toString(36).slice(2).padEnd(16, '0'),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      })
      return { status: reply.status, body: reply.status === 204 ? null : await reply.json() }
    },
    { member: person.id, method, path, body },
  )
/** The push settings of this device. An app turns them on by itself after the login. */
async function pushOn(device, person) {
  const id = () => device.run(() => localStorage.getItem('mingle.notification-device.v1'))
  const read = async () => (await asApp(device, person, 'GET', `/notifications/devices/${await id()}`)).body
  await until(async () => (await id()) && (await read())?.enabled, '로그인하면 푸시가 켜진다', 30_000)
  return {
    id: await id(),
    options: (await read()).options,
    async set(change) {
      const { options } = await read()
      const subscription = await device.run(
        // A phone has a token of its own that the server sends to.
        () => globalThis.Capacitor?.nativePromise('Push', 'register', {}) ?? { platform: 'windows' },
      )
      const path = `/notifications/devices/${await id()}`
      const { status } = await asApp(device, person, 'PUT', path, {
        options: { ...options, ...change },
        subscription,
      })
      assert.equal(status, 200)
    },
  }
}
/** A person of their own with the app open on a menu other than the conversation. */
async function listener(device, { admin, dev }) {
  const person = await admin.colleague('ps' + crypto.randomUUID().slice(0, 4), '푸시', [dev.id])
  if (device.person) await signOut(device)
  await signIn(device, person)
  await menu(device, '업무')
  return { person, push: await pushOn(device, person) }
}
const count = async (device, words) => (await device.notes()).filter((text) => text.includes(words)).length
/** Notes with the same words cannot be told apart, so this waits for one more than there were, and for no second. */
async function oneMore(device, company, words, act, what) {
  const before = await count(device, words)
  await act()
  await until(
    async () => {
      await company.push()
      return (await count(device, words)) > before
    },
    what,
    40_000,
  )
  await company.push()
  await pause(3000)
  assert.equal(await count(device, words), before + 1, what + ', 한 번만')
}
/** Time for what was sent to arrive, where nothing is to come. */
const settle = async (company) => {
  await company.push()
  await pause(5000)
}
const clockIn = async (person) => {
  const workPolicyVersion = (await person.get('/me/policies')).work.version
  return person.post('/me/shifts', { mode: 'fixed', location: 'office', workPolicyVersion })
}
const usedLeave = async (hr, { id }) =>
  (await hr.get(`/hr/records/${id}/leave-balances`)).items.reduce((sum, one) => sum + one.usedMinutes, 0)
const inbox = async (person) =>
  (await person.get('/approvals?box=inbox&limit=100')).items.map(({ title }) => title)
const openDocument = async (device, title) => {
  await device.tap(button(undefined, { has: title, within: { role: 'main' } }))
  await device.see(dialog())
}
const direct = (from, to) => from.post('/rooms', { kind: 'direct', otherMemberIds: [to.id] }, [200, 201])
/** Chooses from the menu of a row: a menu on a PC, a sheet of buttons on a phone. */
async function choose(device, name) {
  const [item, pressed] = [{ role: 'menuitem', name }, button(name, { within: { role: 'dialog' } })]
  await until(
    async () => (await device.visible(item)) || (await device.visible(pressed)),
    `${name} 메뉴가 뜬다`,
  )
  await device.tap((await device.visible(item)) ? item : pressed)
}
/** The teams are beside the board on a PC, and in a field behind a button on a phone. */
async function pickTeam(device, name) {
  const team = button(new RegExp(`^${name}`), { within: { role: 'complementary' } })
  const more = button('팀·프로젝트')
  await until(async () => (await device.visible(team)) || (await device.visible(more)), '팀이 보인다')
  if (await device.visible(team)) return device.tap(team)
  // The one on the screen is chosen already, and choosing it again is nothing a person does.
  if (await device.visible({ role: 'heading', name })) return
  const field = { role: 'combobox', name: '업무 팀' }
  if (!(await device.visible(field))) await device.tap(more)
  await device.choose('업무 팀', name)
}
const says = (device, words) => device.run((text) => document.body.innerText.includes(text), words)
const row = (name) => ({ role: 'listitem', has: name })

/**
 * Checks that one device does alone, while everybody else acts through the server. `ids` are items of
 * checklist.md, `who` the person on the device (가람 unless said otherwise), `on` the apps that have the item.
 */
export const cases = [
  {
    ids: ['B07'],
    title: '모든 메뉴 열기',
    async run({ device }) {
      for (const name of ['대화', '메일', '업무', '일정', '드라이브', '주소록', '결재', '근태', '홈']) {
        await menu(device, name)
        await until(
          async () =>
            (await device.run(() => document.querySelector('main')?.innerText.trim().length ?? 0)) > 0,
          `${name} 화면이 열린다`,
        )
        const text = await device.run(() => document.body.innerText)
        assert.doesNotMatch(text, /불러오지 못했|문제가 발생|오류가 발생/, name)
        const wide = await device.run(() => document.documentElement.scrollWidth - innerWidth)
        assert.ok(wide <= 1, `${name} 화면이 가로로 넘침`)
      }
    },
  },
  {
    ids: ['C03', 'D02'],
    title: '주소록에서 기존 1:1 대화 열기',
    async run({ device, company: { lead }, me }) {
      const text = token('먼저 나눈 말')
      const room = await direct(lead, me)
      await say(lead, room, text)
      await menu(device, '주소록')
      await device.tap(button(undefined, { has: lead.name, within: { role: 'main' } }))
      await device.tap(button('1:1 대화', { within: dialog('구성원 프로필') }))
      await device.see(message(text))
      // One that was hidden comes back to the list with it, each time and without opening the app again.
      const hidden = async () => (await me.get('/rooms')).items.find(({ id }) => id === room.id).hidden
      await device.open(device.origin + '/app')
      for (const time of ['처음', '다시']) {
        await menu(device, '주소록')
        await me.request('PUT', `/rooms/${room.id}/hidden`, { hidden: true }, 204)
        assert.equal(await hidden(), true)
        // The open app has to hear of it first.
        await pause(1500)
        await device.tap(button(undefined, { has: lead.name, within: { role: 'main' } }))
        await device.tap(button('1:1 대화', { within: dialog('구성원 프로필') }))
        await device.see(message(text))
        await until(async () => !(await hidden()), `숨긴 대화가 목록에 돌아온다: ${time}`)
        if (await device.visible(button('대화 목록'))) await device.tap(button('대화 목록'))
      }
      assert.equal((await direct(me, lead)).id, room.id)
    },
  },
  {
    ids: ['D06'],
    title: '답장과 원문 이동',
    async run({ device, company: { lead, designer }, me }) {
      const [name, first, answer] = [token('답장 방'), token('원문'), token('답장')]
      const room = await lead.post('/rooms', { kind: 'group', name, otherMemberIds: [me.id, designer.id] })
      await say(lead, room, first)
      await openRoom(device, name)
      await device.tap(button('메시지 메뉴', { within: message(first) }))
      await device.tap({ role: 'menuitem', name: '답장' })
      await write(device, answer)
      await device.see(message(answer))
      for (let n = 0; n < 20; n++) await say(lead, room, `사이에 온 말 ${n}`)
      await device.see(message('사이에 온 말 19'))
      await device.tap(button(/원문으로 이동/, { within: message(answer) }))
      await until(
        () => device.run((text) => document.activeElement?.innerText.includes(text) ?? false, first),
        '원문으로 이동한다',
      )
    },
  },
  {
    ids: ['D32'],
    title: '긴 글, 여러 줄, 이모지와 링크',
    async run({ device, company: { lead, designer }, me }) {
      const name = token('글자 방')
      const room = await lead.post('/rooms', { kind: 'group', name, otherMemberIds: [me.id, designer.id] })
      const text = `첫 줄 👩‍💻🇰🇷\n둘째 줄 https://example.com/a?b=1\n${'띄어쓰기없이아주긴글'.repeat(60)}`
      await say(lead, room, text)
      await openRoom(device, name)
      await device.see(message('첫 줄 👩‍💻🇰🇷'))
      await device.see({ role: 'link', name: 'https://example.com/a?b=1' })
      assert.ok(
        (await device.run(() => document.documentElement.scrollWidth - innerWidth)) <= 1,
        '가로로 넘침',
      )
      await write(device, '👍 확인했어요\n둘째 줄')
      const mine = (await me.get(`/rooms/${room.id}/messages`)).items.map(({ body }) => body)
      await until(
        async () =>
          (await me.get(`/rooms/${room.id}/messages`)).items.some(
            ({ body }) => body === '👍 확인했어요\n둘째 줄',
          ),
        `보낸 글이 그대로 저장된다 (${mine.length})`,
      )
    },
  },
  {
    ids: ['H01', 'H02'],
    title: '드라이브에 올리고 폴더로 옮기기',
    async run({ device, me }) {
      const [folder, file] = [token('자료'), token('회의록') + '.txt']
      await menu(device, '드라이브')
      await device.attach('올릴 파일', {
        name: file,
        mimeType: 'text/plain',
        buffer: Buffer.from('가상 회의록'),
      })
      await device.see(row(file))
      await device.tap(button(/새 폴더/, { within: { role: 'main' } }))
      await device.fill('폴더 이름', folder, dialog())
      await device.tap(button('만들기', { within: dialog() }))
      await device.gone(dialog())
      await device.tap(button(file + ' 메뉴'))
      await choose(device, '이동')
      await device.tap(button(folder, { within: dialog() }))
      await device.tap(button('이동', { within: dialog() }))
      await device.gone(dialog())
      const { items } = await me.get('/drive/items?limit=100')
      const inside = await me.get(
        `/drive/items?limit=100&folderId=${items.find((one) => one.name === folder).id}`,
      )
      assert.deepEqual(
        inside.items.map(({ name }) => name),
        [file],
      )
      const received = await device.run(
        async ({ path, membershipId }) =>
          (await fetch(path, { headers: { 'X-Membership-Id': membershipId } })).text(),
        { path: `/v1/drive/files/${inside.items[0].id}/content`, membershipId: me.id },
      )
      assert.equal(received, '가상 회의록', '받은 파일이 원본과 같다')
      await device.tap(button(folder + ' 메뉴'))
      await choose(device, '이름 변경')
      await device.fill('폴더 이름', folder + ' 새 이름', dialog())
      await device.tap(button(/저장|변경/, { within: dialog() }))
      await device.gone(dialog())
      await device.see(row(folder + ' 새 이름'))
    },
  },
  {
    ids: ['A09'],
    title: '로그아웃한 뒤 이전 자료가 보이지 않음',
    async run({ device, company: { lead }, me }) {
      const text = token('로그아웃 전')
      await say(lead, await direct(lead, me), text)
      await openRoom(device, lead.name)
      await device.see(message(text))
      await signOut(device)
      await device.open(device.origin + '/login')
      await device.see(button('로그인'))
      await device.run(() => history.back())
      await until(
        // The page may be on its way to the login screen.
        () => device.run((words) => !document.body.innerText.includes(words), text).catch(() => false),
        '이전 대화가 보이지 않는다',
      )
      await device.open(device.origin + '/login')
      await signIn(device, me)
    },
  },
  {
    ids: ['H04', 'H09', 'H10'],
    title: '드라이브 검색, 삭제, 복원과 비우기',
    async run({ device, me, company: { lead } }) {
      const word = token('분기자료')
      const upload = (person, name) => driveFile(person, name, '가상 자료')
      await upload(me, `${word} 내 파일.txt`)
      await upload(lead, `${word} 남의 파일.txt`)
      const found = (await me.request('POST', '/drive/search', { query: word }, 200)).items
      assert.deepEqual(
        found.map(({ name }) => name),
        [`${word} 내 파일.txt`],
      )
      await menu(device, '드라이브')
      const file = `${word} 내 파일.txt`
      await device.see(row(file))
      const trashed = async () => (await me.get('/drive/trash?limit=100')).items.map(({ name }) => name)
      await device.tap(button(file + ' 메뉴'))
      await choose(device, '삭제')
      await until(async () => (await trashed()).includes(file), '휴지통으로 간다')
      await device.gone(row(file))
      // Put back from the screen, deleted again, and then the trash is emptied.
      await device.tap(button('휴지통'))
      await device.tap(button(file + ' 복원'))
      await until(async () => !(await trashed()).includes(file), '복원된다')
      const [back] = (await me.request('POST', '/drive/search', { query: word }, 200)).items
      await me.request('DELETE', `/drive/items/${back.id}`, undefined, 204, { 'If-Match': back.etag })
      await device.open(device.origin + '/app')
      await menu(device, '드라이브')
      await device.tap(button('휴지통'))
      await device.see(row(file))
      await device.tap(button('비우기'))
      await device.tap(button(/비우기/, { within: dialog() }))
      await until(async () => (await trashed()).length === 0, '휴지통이 빈다')
      const kept = (await lead.request('POST', '/drive/search', { query: word }, 200)).items
      assert.equal(kept.length, 1, '다른 사람의 파일은 남는다')
    },
  },
  {
    ids: ['H06'],
    title: '공유 폴더의 보기·편집 권한',
    async run({ device, me, company: { lead, dev } }) {
      const { folder, name, change } = await shared(lead, me)
      await menu(device, '드라이브')
      await device.tap(button('공유 폴더'))
      await device.tap(button(undefined, { has: name, within: { role: 'main' } }))
      await device.see(row('안내.txt'))
      assert.equal(await canUpload(me, folder.id), false, '보기 권한으로는 올리지 못한다')
      await change([{ kind: 'member', id: me.id, role: 'edit' }])
      assert.equal(await canUpload(me, folder.id), true, '편집 권한으로는 올린다')
      await change([{ kind: 'team', id: dev.id, role: 'view' }])
      assert.equal(await canUpload(me, folder.id), false, '팀에 준 보기 권한으로도 올리지 못한다')
      await me.get(`/drive/folders/${folder.id}`)
    },
  },
  {
    ids: ['H08'],
    title: '공유를 해제하면 열린 화면에서도 막힘',
    async run({ device, me, company: { lead } }) {
      const { folder, name, change } = await shared(lead, me)
      await menu(device, '드라이브')
      await device.tap(button('공유 폴더'))
      await device.tap(button(undefined, { has: name, within: { role: 'main' } }))
      await device.see(row('안내.txt'))
      await change([])
      await me.get(`/drive/folders/${folder.id}`, 404)
      await device.gone(row('안내.txt'))
    },
  },
  {
    ids: ['K01'],
    title: '기안을 올리고 승인 결과 받기',
    async run({ device, me, company: { lead } }) {
      const title = token('물품 기안')
      await menu(device, '결재')
      await device.tap(button('새 기안'))
      await device.tap(button('다음', { within: dialog() }))
      await device.fill('문서 제목', title, dialog())
      await device.fill('본문', '가상 본문', dialog())
      await device.tap(button('다음', { within: dialog() }))
      await device.tap(button(/^결재자/, { within: dialog() }))
      await device.tap({ role: 'checkbox', name: new RegExp(lead.name) })
      await device.tap(button('다음', { within: dialog() }))
      await device.tap(button('결재 요청', { within: dialog() }))
      await until(async () => (await inbox(lead)).includes(title), '결재자에게 간다')
      const doc = (await lead.get('/approvals?box=inbox&limit=100')).items.find((one) => one.title === title)
      await decide(lead, doc)
      await until(
        async () =>
          (await me.get('/notifications?limit=30')).items.some(({ targetId }) => targetId === doc.id),
        '결과 알림이 온다',
      )
    },
  },
  {
    ids: ['K02', 'K05'],
    who: 'lead',
    title: '순차 결재의 차례와 회수할 수 있는 때',
    async run({ device, me, company: { member, admin } }) {
      const title = token('순차 문서')
      const doc = await file(member, title, [[me], [admin]])
      assert.ok(!(await inbox(admin)).includes(title), '차례 전에는 열리지 않는다')
      const early = await file(member, token('회수할 문서'), [[me]])
      await member.post(`/approvals/${early.id}/withdraw`, undefined, 200, match(early))
      await menu(device, '결재')
      await openDocument(device, title)
      await device.tap(button('승인', { within: dialog() }))
      await device.tap(button('승인 확정', { within: dialog() }))
      await device.gone(dialog())
      await until(async () => (await inbox(admin)).includes(title), '다음 결재자에게 간다')
      const now = await member.get('/approvals/' + doc.id)
      await member.post(`/approvals/${doc.id}/withdraw`, undefined, 409, match(now))
    },
  },
  {
    ids: ['K03'],
    who: 'lead',
    title: '병렬 합의와 반려',
    async run({ device, me, company: { member, admin } }) {
      const [agreed, refused] = [token('함께 합의'), token('한 명 반려')]
      const one = await file(member, agreed, [[me, admin]])
      const other = await file(member, refused, [[me, admin]])
      await decide(admin, one)
      assert.equal((await member.get('/approvals/' + one.id)).state, 'pending')
      await decide(me, one)
      assert.equal((await member.get('/approvals/' + one.id)).state, 'approved')
      await menu(device, '결재')
      await openDocument(device, refused)
      await device.tap(button('반려', { within: dialog() }))
      await device.fill('반려 사유', '가상 사유', dialog())
      await device.tap(button('반려 확정', { within: dialog() }))
      await device.gone(dialog())
      assert.equal((await member.get('/approvals/' + other.id)).state, 'rejected')
      assert.ok(!(await inbox(admin)).includes(refused))
    },
  },
  {
    ids: ['K07', 'K21'],
    title: '참조자는 읽기만, 관계없는 사람은 열지 못함',
    async run({ device, me, company: { lead, admin, designer, stranger } }) {
      const title = token('참조 문서')
      const doc = await file(lead, title, [[admin]], [me])
      await menu(device, '결재')
      await device.tap(button('참조'))
      await openDocument(device, title)
      for (const name of ['승인', '반려', '회수'])
        assert.ok(!(await device.visible(button(name, { within: dialog() }))))
      await designer.get('/approvals/' + doc.id, 404)
      await stranger.get('/approvals/' + doc.id, 404)
    },
  },
  {
    ids: ['F01', 'F02'],
    title: '업무 배정 알림과 상태 이동',
    async run({ device, me, company: { lead, dev } }) {
      const title = token('배정한 업무')
      const task = await lead.post(`/teams/${dev.id}/tasks`, { title, assigneeId: me.id })
      await menu(device, '업무')
      await device.see(button(title))
      await until(
        async () =>
          (await me.get('/notifications?limit=30')).items.some(({ targetId }) => targetId === task.id),
        '담당자에게 알린다',
      )
      for (const [name, status] of [
        ['진행 중', 'doing'],
        ['완료', 'done'],
      ]) {
        await device.choose(`${title} 상태 변경`, name)
        await until(
          async () => (await lead.get('/tasks/' + task.id)).status === status,
          `${name}(으)로 바뀐다`,
        )
      }
      const all = (await lead.get(`/teams/${dev.id}/tasks?limit=100`)).items
      assert.equal(all.filter((one) => one.title === title).length, 1)
    },
  },
  {
    ids: ['F04'],
    title: '메시지에서 업무 만들기',
    async run({ device, me, company: { lead, admin, dev, designer } }) {
      const [name, secret, title] = [token('업무 방'), token('원문 내용'), token('공개할 업무')]
      const room = await admin.post('/rooms', { kind: 'group', name, otherMemberIds: [me.id, designer.id] })
      await say(admin, room, secret)
      await openRoom(device, name)
      await device.tap(button('메시지 메뉴', { within: message(secret) }))
      await device.tap({ role: 'menuitem', name: '업무 만들기' })
      await device.fill('업무 제목', title, dialog())
      await device.tap(button('팀에 공유', { within: dialog() }))
      const find = async () =>
        (await lead.get(`/teams/${dev.id}/tasks?limit=100`)).items.find((one) => one.title === title)
      await until(async () => Boolean(await find()), '팀에 보인다')
      const task = await find()
      assert.ok(
        !JSON.stringify(await lead.get('/tasks/' + task.id)).includes(secret),
        '원문은 공개되지 않는다',
      )
      await lead.get(`/tasks/${task.id}/source`, 404)
      await me.get(`/tasks/${task.id}/source`)
    },
  },
  {
    ids: ['F16'],
    who: 'designer',
    title: '다른 팀의 업무를 볼 수 없음',
    async run({ device, me, company: { lead, dev } }) {
      const title = token('개발팀 업무')
      const task = await lead.post(`/teams/${dev.id}/tasks`, { title })
      await menu(device, '업무')
      assert.ok(!(await device.run((words) => document.body.innerText.includes(words), title)))
      await me.get('/tasks/' + task.id, 404)
      await me.get(`/teams/${dev.id}/tasks`, 404)
      assert.ok(
        !(await me.get('/notifications?limit=100')).items.some(({ targetId }) => targetId === task.id),
      )
    },
  },
  {
    ids: ['J01', 'J08'],
    title: '휴가 신청부터 두 단계 승인, 차감과 부재 표시까지',
    async run({ device, me, company: { lead, admin, hr } }) {
      const date = seoulDay(30 + (taken++ % 200))
      const used = async () =>
        (await hr.get(`/hr/records/${me.id}/leave-balances`)).items.reduce(
          (sum, one) => sum + one.usedMinutes,
          0,
        )
      const before = await used()
      await menu(device, '근태')
      await device.tap(button('내 휴가'))
      await device.tap(button('휴가 신청'))
      const panel = dialog('휴가 신청')
      await device.fill('시작일', date, panel)
      await until(async () => (await device.value('마지막 날', panel)) === date, '마지막 날이 채워진다')
      await device.tap(button(/^결재자/, { within: panel }))
      await device.tap({ role: 'checkbox', name: new RegExp(admin.name) })
      // The open list lies over the button on a phone.
      await device.tap(button(/^결재자/, { within: panel }))
      await device.gone({ role: 'checkbox', name: new RegExp(admin.name) })
      await device.tap(button('결재 요청', { within: panel }))
      await device.gone(panel)
      const mine = (await me.get('/me/leaves?limit=100')).items
      const leave = mine.find(({ period }) => JSON.stringify(period).includes(date))
      const doc = { id: leave.approvalId }
      await decide(lead, doc)
      assert.equal(await used(), before, '첫 승인만으로는 차감하지 않는다')
      await decide(admin, doc)
      assert.equal(await used(), before + 540, '최종 승인에 한 번만 차감한다')
      const shown = JSON.stringify(
        await lead.get(`/company/calendar?from=${date}&to=${seoulDay(31 + taken - 1)}`),
      )
      assert.ok(shown.includes(me.name), '일정에 부재가 보인다')
      assert.ok(!shown.includes('연차'), '휴가 종류는 보이지 않는다')
    },
  },
  {
    ids: ['I01', 'I03'],
    // A day has one clock-in. 가람 has theirs in the scenario about the whole day.
    who: (key) => (key === 'windows' ? 'lead' : 'designer'),
    title: '연결이 끊긴 채 누른 출근과 두 화면의 같은 시각',
    async run({ device, me, company: { hr } }) {
      const count = async () =>
        (await me.get(`/me/shifts?from=${seoulDay(-1)}&to=${seoulDay(1)}`)).items.length
      const before = await count()
      await menu(device, '홈')
      await device.see(button('출근하기'))
      // The server records it, but the answer never arrives.
      device.line.loseAnswers(true)
      await device.tap(button('출근하기'))
      const recorded = async () => Boolean((await me.get('/me/shifts/current')).active)
      await until(recorded, '서버에는 기록된다')
      await device.offline(true)
      device.line.loseAnswers(false)
      await until(async () => !(await device.visible(button('출근하기'))), '누른 것이 화면에 남는다')
      await device.offline(false)
      const check = button('다시 확인')
      const settled = async () => (await device.visible(check)) || (await device.visible(button('퇴근하기')))
      await until(settled, '이어서 확인한다')
      if (await device.visible(check)) await device.tap(check)
      await device.see(button('퇴근하기'))
      await device.tap(button('퇴근하기'))
      await until(async () => !(await me.get('/me/shifts/current')).active, '퇴근이 기록된다')
      assert.equal(await count(), before + 1, '근무는 한 건이다')
      const last = (await me.get(`/me/shifts?from=${seoulDay(-1)}&to=${seoulDay(1)}`)).items.find(
        ({ endedAt }) => endedAt,
      )
      const seen = JSON.stringify(
        await hr.get(`/hr/attendance/days?from=${seoulDay()}&to=${seoulDay(1)}&limit=100`),
      )
      assert.ok(seen.includes(last.startedAt), '인사 담당자에게도 같은 시각이 보인다')
      const clock = new Date(last.startedAt).toLocaleTimeString('ko-KR', {
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
        timeZone: 'Asia/Seoul',
      })
      await until(() => says(device, clock), '홈에 같은 시각이 보인다')
      await menu(device, '근태')
      await until(() => says(device, clock), '근태에도 같은 시각이 보인다')
    },
  },
  {
    ids: ['G02', 'G03', 'G08'],
    title: '공개 대상에서 빠지면 일정이 바로 사라짐',
    async run({ device, me, company: { lead, dev, design, designer } }) {
      const title = token('자정을 넘는 회의')
      const input = {
        kind: 'meeting',
        title,
        startsAt: `${seoulDay()}T23:00:00+09:00`,
        endsAt: `${seoulDay(1)}T01:00:00+09:00`,
        location: '',
        attendeeIds: [me.id, designer.id],
        audienceTeamIds: [dev.id],
        timeZone: 'Asia/Seoul',
      }
      const event = await lead.post('/company/events', input)
      await designer.get('/company/events/' + event.id, 404)
      for (const at of [0, 1]) {
        const days = await me.get(`/company/calendar?from=${seoulDay(at)}&to=${seoulDay(at + 1)}`)
        assert.ok(JSON.stringify(days).includes(title), '두 날짜에 모두 보인다')
      }
      await menu(device, '일정')
      const visible = () => device.run((words) => document.body.innerText.includes(words), title)
      await until(visible, '일정에 보인다')
      const now = await lead.get('/company/events/' + event.id)
      await lead.patch('/company/events/' + event.id, { audienceTeamIds: [design.id] }, now.etag)
      await until(async () => !(await visible()), '열어 둔 화면에서 사라진다')
      // Attendees show as being in a meeting while it lasts, which other checks must not meet.
      await cancelEvent(lead, event)
      const long = token('사흘 행사')
      const edge = (at) => `${seoulDay(at)}T00:00:00+09:00`
      const days = { ...input, title: long, allDay: true, startsAt: edge(30), endsAt: edge(33) }
      await lead.post('/company/events', days)
      for (const [at, wanted] of [
        [30, true],
        [32, true],
        [33, false],
      ]) {
        const listed = await me.get(`/company/calendar?from=${seoulDay(at)}&to=${seoulDay(at + 1)}`)
        assert.equal(JSON.stringify(listed).includes(long), wanted, `${at}일 뒤`)
      }
    },
  },
  {
    ids: ['M01', 'M02'],
    title: '화면 모드, 강조색과 글자 크기의 저장과 취소',
    async run({ device, me }) {
      const mode = () => device.run(() => document.documentElement.dataset.mode)
      const look = () =>
        device.run(() => {
          const { mode, theme, textSize } = document.documentElement.dataset
          return [mode, theme, textSize].join()
        })
      const settings = async () => {
        await menu(device, '개인 설정')
        await device.see(dialog('개인 설정'))
      }
      await settings()
      await device.tap(button(/다크/, { within: dialog() }))
      await device.tap(button('취소', { within: dialog() }))
      await until(async () => (await mode()) === 'light', '취소하면 원래대로다')
      const before = await look()
      const larger = { role: 'switch', name: '본문 글자 크게', within: dialog() }
      await settings()
      await device.tap(button(/다크/, { within: dialog() }))
      await device.tap(button('오션', { within: dialog() }))
      await device.tap(larger)
      await device.tap(button('저장', { within: dialog() }))
      await until(async () => (await look()) === 'dark,ocean,large', '저장하면 바뀐다')
      await signOut(device)
      await signIn(device, me)
      await until(async () => (await look()) === 'dark,ocean,large', '다시 로그인해도 그대로다')
      await settings()
      await device.tap(button(/라이트/, { within: dialog() }))
      await device.tap(button('회사 기본', { within: dialog() }))
      await device.tap(larger)
      await device.tap(button('저장', { within: dialog() }))
      await until(async () => (await look()) === before, '되돌린다')
    },
  },
  {
    ids: ['N11', 'A11'],
    who: 'designer',
    title: '계정을 정지하면 열린 화면이 끊기고 복직하면 다시 씀',
    async run({ device, me, company: { admin, design } }) {
      const path = '/admin/members/' + me.id
      const before = await admin.get(path)
      const set = async (change) => admin.patch(path, change, (await admin.get(path)).etag)
      await menu(device, '홈')
      await set({ status: 'suspended' })
      await device.see(button(/로그인/))
      await device.open(device.origin + '/login')
      await device.fill('아이디', me.email)
      await device.fill('비밀번호', me.password)
      await device.tap(button('로그인'))
      await device.see({ role: 'alert' })
      await set({ status: 'active', roles: before.roles, teamIds: [design.id] })
      // The server client of this person was signed out as well.
      await back(me, admin.tenantId)
      await signIn(device, me)
    },
  },
  {
    ids: ['R01', 'R02'],
    title: '다른 회사의 자료와 사람을 볼 수 없음',
    async run({ device, me, company: { admin, lead, stranger, dev } }) {
      const room = await direct(lead, me)
      const task = await lead.post(`/teams/${dev.id}/tasks`, { title: token('차단 업무') })
      const doc = await file(me, token('차단 문서'), [[lead]])
      const drive = await driveFile(me, token('차단') + '.txt', '가상')
      for (const path of [
        `/rooms/${room.id}/messages`,
        `/tasks/${task.id}`,
        `/approvals/${doc.id}`,
        `/drive/files/${drive.id}/content`,
        `/members/${me.id}`,
        `/teams/${dev.id}/tasks`,
      ])
        await stranger.get(path, 404)
      const at = (hour) => `${seoulDay()}T${hour}:00:00+09:00`
      const event = await me.post('/company/events', {
        kind: 'meeting',
        title: token('차단 회의'),
        startsAt: at(10),
        endsAt: at(11),
        location: '',
        attendeeIds: [],
        audienceTeamIds: [dev.id],
        timeZone: 'Asia/Seoul',
      })
      const to = [{ address: lead.email }]
      const mail = await me.post('/mail/drafts', { to, cc: [], bcc: [], subject: '가상', body: '가상' })
      for (const path of [`/company/events/${event.id}`, `/mail/drafts/${mail.id}`])
        await stranger.get(path, 404)
      await cancelEvent(me, event)
      // Nobody of another company can be brought in anywhere either.
      const other = stranger.id
      const refused = [403, 404, 409, 422]
      await me.post('/rooms', { kind: 'direct', otherMemberIds: [other] }, refused)
      const group = await me.post('/rooms', {
        kind: 'group',
        name: token('모임'),
        otherMemberIds: [lead.id, admin.id],
      })
      await me.post(`/rooms/${group.id}/members`, { memberIds: [other] }, refused)
      const sharedWith = [{ kind: 'member', id: other, role: 'view' }]
      await me.post('/drive/shares', { name: token('공유'), sharedWith }, refused)
      const draft = await me.post('/approvals', { title: token('남의 결재자'), body: '가상' })
      const { version } = (await me.get('/me/policies')).approval
      const stages = [{ mode: 'sequential', approverIds: [other] }]
      const route = { policyVersion: version, stages, referenceIds: [] }
      await me.post(`/approvals/${draft.id}/submit`, route, refused, match(draft))
      assert.ok(!JSON.stringify(await me.get('/mail/people')).includes(stranger.actor.displayName))
      const people = (await me.get('/members?limit=100')).items.map(({ id }) => id)
      assert.ok(!people.includes(stranger.id ?? stranger.actor?.id))
      await menu(device, '주소록')
      await device.see(button(undefined, { has: lead.name, within: { role: 'main' } }))
      assert.ok(
        !(await device.run((words) => document.body.innerText.includes(words), stranger.actor.displayName)),
      )
    },
  },
  {
    ids: ['B05'],
    who: 'teamless',
    title: '소속 팀이 없을 때의 안내',
    async run({ device }) {
      await menu(device, '업무')
      await until(
        () => device.run(() => /팀/.test(document.querySelector('main')?.innerText ?? '')),
        '안내가 보인다',
      )
      const text = await device.run(() => document.querySelector('main').innerText)
      assert.match(text, /관리자|배정|요청/, text.slice(0, 200))
    },
  },
  {
    ids: ['C04'],
    who: 'designer',
    title: '주소록에 인사 정보가 없음',
    async run({ device, me, company: { member } }) {
      await menu(device, '주소록')
      await device.tap(button(undefined, { has: member.name, within: { role: 'main' } }))
      await device.see(dialog('구성원 프로필'))
      assert.doesNotMatch(await device.run(() => document.body.innerText), /사번|입사|계약|퇴근 시각/)
      const card = await me.get('/members/' + member.id)
      for (const field of ['employeeNumber', 'joinedOn', 'rank', 'roles', 'personalEmail'])
        assert.ok(!(field in card), field)
      await me.get('/hr/records/' + member.id, 403)
    },
  },
  {
    ids: ['D33'],
    title: '보내지 않은 글이 있으면 떠나기 전에 물음',
    async run({ device, company: { lead }, me }) {
      await direct(lead, me)
      const asks = () => device.run(() => !dispatchEvent(new Event('beforeunload', { cancelable: true })))
      await openRoom(device, lead.name)
      await device.fill('메시지 보내기', '아직 보내지 않은 글')
      await until(asks, '물어본다')
      await device.fill('메시지 보내기', '')
      await until(async () => !(await asks()), '지우면 묻지 않는다')
    },
  },
  {
    ids: ['E04', 'E07'],
    title: '쓰던 메일을 이어 써서 파일과 함께 보내기',
    async run({ device, company: { lead } }) {
      const subject = token('이어 쓴 메일')
      await menu(device, '메일')
      await device.tap(button(/^(메일 )?쓰기$/))
      await device.fill('받는 사람', lead.email + ',')
      await device.fill('제목', subject)
      await pause(2500)
      await device.restart()
      await menu(device, '메일')
      // The mailboxes are beside the list on a PC and behind its title on a phone.
      const folders = button(/메일함 선택$/)
      await until(
        async () => (await device.visible(folders)) || (await device.visible(button(/^임시 저장/))),
        '메일함이 보인다',
      )
      if (await device.visible(folders)) {
        await device.tap(folders)
        await device.tap({ role: 'menuitem', name: /^임시 저장/ })
      } else await device.tap(button(/^임시 저장/))
      await device.tap(button(undefined, { has: subject, within: { role: 'main' } }))
      await until(async () => (await device.value('제목')) === subject, '제목이 남아 있다')
      const bytes = Buffer.from('가상 첨부 ' + subject)
      await device.attach('파일 첨부', { name: '첨부.txt', mimeType: 'text/plain', buffer: bytes })
      await until(() => says(device, '첨부.txt'), '첨부가 보인다')
      await pause(1500)
      await device.tap(button('전송'))
      let mail
      const arrived = async () => {
        mail = (await lead.get('/mail?folder=inbox')).items.find((one) => one.subject === subject)
        return Boolean(mail)
      }
      await until(arrived, '메일이 도착한다', 40_000)
      const full = await lead.get('/mail/' + mail.id)
      const received = await lead.get(`/mail/${mail.id}/files/${full.files[0].id}`)
      assert.equal(received.toString(), bytes.toString())
    },
  },
  {
    ids: ['F05', 'F17'],
    who: 'both',
    title: '겸직한 두 팀의 업무와 대상 팀 변경',
    async run({ device, me, company: { admin, dev, design, lead } }) {
      const [one, two] = [token('개발 쪽'), token('디자인 쪽')]
      await me.post(`/teams/${dev.id}/tasks`, { title: one })
      await me.post(`/teams/${design.id}/tasks`, { title: two })
      await menu(device, '업무')
      for (const [team, title] of [
        [dev.name, one],
        [design.name, two],
      ]) {
        await pickTeam(device, team)
        await device.see(button(title))
      }
      const [name, text] = [token('겸직 방'), token('업무가 될 말')]
      const project = await lead.post(`/teams/${dev.id}/projects`, { name: token('개발 프로젝트') })
      const room = await admin.post('/rooms', { kind: 'group', name, otherMemberIds: [me.id, lead.id] })
      await say(admin, room, text)
      await openRoom(device, name)
      await device.tap(button('메시지 메뉴', { within: message(text) }))
      await device.tap({ role: 'menuitem', name: '업무 만들기' })
      await device.choose(/^공개할 팀/, dev.name, dialog())
      await device.tap(button(/^담당자/, { within: dialog() }))
      await device.tap({ role: 'radio', name: new RegExp(lead.name) })
      await device.see(button(/^담당자/, { has: lead.name, within: dialog() }))
      const chosen = () =>
        device.run(() => document.querySelector('[role="dialog"] select[name="project"]')?.value)
      if (!(await device.visible({ role: 'combobox', name: /^프로젝트/, within: dialog() })))
        await device.tap(button('상세 설정', { within: dialog() }))
      await device.choose(/^프로젝트/, project.name, dialog())
      assert.equal(await chosen(), project.id)
      await device.choose(/^공개할 팀/, design.name, dialog())
      await device.gone(button(/^담당자/, { has: lead.name, within: dialog() }))
      await until(async () => !(await chosen()), '프로젝트도 비운다')
      await device.tap(button('닫기', { within: dialog() }))
    },
  },
  {
    ids: ['F08', 'F12'],
    who: 'lead',
    title: '업무 날짜 규칙과 프로젝트 보관·복원',
    async run({ device, me, company: { dev } }) {
      const tasks = `/teams/${dev.id}/tasks`
      await me.post(tasks, { title: '늦은 시작', startOn: seoulDay(2), dueOn: seoulDay(1) }, 422)
      await me.post(tasks, { title: '시작만', startOn: seoulDay() }, 422)
      const name = token('프로젝트')
      const made = await me.post(`/teams/${dev.id}/projects`, { name })
      const renamed = await me.patch('/projects/' + made.id, { name: name + ' 개편' }, made.etag)
      const kept = await me.patch('/projects/' + made.id, { archived: true }, renamed.etag)
      await me.post(tasks, { title: '보관한 프로젝트에', projectId: made.id }, [409, 422])
      await me.patch('/projects/' + made.id, { archived: false }, kept.etag)
      await me.post(tasks, { title: token('다시 연 프로젝트'), projectId: made.id })
      await menu(device, '업무')
      await until(() => says(device, name + ' 개편'), '프로젝트가 보인다')
    },
  },
  {
    ids: ['L01', 'L04'],
    title: '알림 목록에서 해당 자료 열기',
    async run({ device, me, company: { lead, dev } }) {
      const title = token('알림 업무')
      await me.post(`/teams/${dev.id}/tasks`, { title: token('내가 만든 업무'), assigneeId: me.id })
      const task = await lead.post(`/teams/${dev.id}/tasks`, { title, assigneeId: me.id })
      await menu(device, '홈')
      await device.tap(button('알림'))
      await device.tap(button(undefined, { has: title }))
      await device.see(dialog())
      assert.equal(await device.value('업무 제목', dialog()), title)
      const notices = (await me.get('/notifications?limit=100')).items
      assert.ok(notices.some(({ targetId }) => targetId === task.id))
      assert.ok(!JSON.stringify(notices).includes('내가 만든 업무'), '직접 한 일은 알리지 않는다')
    },
  },
  {
    ids: ['O04', 'O07', 'O10'],
    on: ['web'],
    title: '조직별 예외, 금액 구간과 정책 알림',
    async run({ company: { another } }) {
      const admin = await another('정책 시험')
      const top = await admin.post('/admin/teams', { name: '본부' })
      const below = await admin.post('/admin/teams', { name: '아래 팀', parentId: top.id })
      const [direct, under] = [
        await admin.colleague('ga', '가람', [top.id]),
        await admin.colleague('na', '나래', [below.id]),
      ]
      const publish = async (kind, rules, wanted = 200) =>
        admin.request(
          'PUT',
          '/admin/policies/' + kind,
          { rules, reason: '가상 사유', effectiveFrom: seoulDay() },
          wanted,
          match(await admin.get('/admin/policies/' + kind)),
        )
      await publish('work', { ...workRules, targetTeamIds: [top.id] })
      assert.ok((await direct.get('/me/policies')).work, '직접 소속한 사람에게 적용된다')
      assert.ok(!(await under.get('/me/policies')).work, '하위 조직에는 적용되지 않는다')
      const route = (minKrw, maxExclusiveKrw) => ({
        minKrw,
        maxExclusiveKrw,
        stages: [{ mode: 'sequential', approverIds: [direct.id] }],
      })
      const approval = (amountRoutes) => ({
        enabledModes: ['sequential', 'amountRoute'],
        parallelRule: 'all',
        amountRoutes,
      })
      await publish('approval', approval([route(0, 1000), route(2000, null)]), 422)
      await publish('approval', approval([route(0, 2000), route(1000, null)]), 422)
      await publish('approval', approval([route(0, 1000), route(1000, null)]))
      const kinds = JSON.stringify((await direct.get('/notifications?limit=100')).items)
      assert.match(kinds, /policy/, '정책 발행을 알린다')
    },
  },
  {
    ids: ['P05', 'P08'],
    on: ['web'],
    title: '끝난 계약과 줄어든 담당 범위',
    async run({ company: { admin, member, dev, design } }) {
      const base = { admin: false, hrAll: false, leadTeamIds: [] }
      const hr = await admin.colleague('pa', '파랑', [design.id], { ...base, hrTeamIds: [dev.id] })
      const contracts = `/hr/records/${member.id}/contracts`
      const input = {
        title: token('계약'),
        validFrom: seoulDay(-50),
        validTo: seoulDay(-1),
        reason: '가상 등록',
      }
      const made = await hr.post(contracts, input)
      const form = new FormData()
      form.set('parentType', 'contractVersion')
      form.set('parentId', made.versionId)
      form.set('file', new Blob(['가상 계약'], { type: 'text/plain' }), '계약.txt')
      await hr.post('/attachments', form)
      const versions = `/hr/contracts/${made.id}/versions`
      await until(
        async () => ['ended', 'expired'].includes((await hr.get(versions)).items[0].status),
        '종료일이 지나면 끝난 계약이다',
      )
      const path = '/admin/members/' + hr.id
      const now = await admin.get(path)
      await admin.patch(path, { roles: { ...now.roles, hrTeamIds: [design.id] } }, now.etag)
      await hr.get(versions, 401)
      await hr.get('/auth/csrf?surface=app')
      await hr.login(hr.email, hr.password, admin.tenantId)
      await hr.get(versions, 403)
      await hr.get(contracts, 403)
    },
  },
  {
    ids: ['Q05'],
    on: ['web'],
    title: '운영자가 할 수 없는 일',
    async run({ company: { owner, admin, lead, member } }) {
      const doc = await file(member, token('운영자 시험'), [[lead]])
      const scope = await owner.client.post('/platform/tenant-sessions', {
        tenantId: admin.tenantId,
        password: owner.password,
        reason: '가상 지원',
      })
      const headers = { 'X-Tenant-Session': scope.scopeId }
      for (const kind of ['mail', 'drive', 'groups'])
        await owner.client.get('/platform/data/' + kind, [400, 403, 404, 422], headers)
      for (const path of ['/mail?folder=inbox', '/drive/items', '/approvals/' + doc.id])
        await owner.client.get(path, [400, 401, 403], headers)
      await owner.client.post('/me/shifts', {}, [400, 401, 403], headers)
      await owner.client.post(
        `/approvals/${doc.id}/decisions`,
        { decision: 'approve' },
        [400, 401, 403],
        headers,
      )
      assert.equal((await member.get('/approvals/' + doc.id)).state, 'pending')
    },
  },
  {
    ids: ['H07'],
    who: 'designer',
    title: '팀에 공유한 폴더와 팀 이동',
    async run({ device, me, company: { admin, lead, design, dev } }) {
      const below = await admin.post('/admin/teams', { name: token('디자인 1파트'), parentId: design.id })
      const inside = await admin.colleague('pt' + crypto.randomUUID().slice(0, 4), '파트원', [below.id])
      const name = token('팀 자료')
      const sharedWith = [{ kind: 'team', id: design.id, role: 'view' }]
      const folder = await lead.post('/drive/shares', { name, sharedWith })
      await inside.get('/drive/folders/' + folder.id)
      await menu(device, '드라이브')
      await device.tap(button('공유 폴더'))
      await device.see(button(undefined, { has: name, within: { role: 'main' } }))
      const path = '/admin/members/' + inside.id
      await admin.patch(path, { teamIds: [dev.id] }, (await admin.get(path)).etag)
      await back(inside, admin.tenantId)
      await inside.get('/drive/folders/' + folder.id, 404)
      await me.get('/drive/folders/' + folder.id)
    },
  },
  {
    ids: ['Q06'],
    who: null,
    title: '회사를 정지하면 앱이 끊기고 재개하면 다시 씀',
    async run({ device, company: { another, owner } }) {
      const admin = await another('정지 시험')
      const team = await admin.post('/admin/teams', { name: '가상 팀' })
      const person = await admin.colleague('ga', '가람', [team.id])
      if (device.person) await signOut(device)
      await signIn(device, person)
      const path = '/platform/tenants/' + admin.tenantId
      const set = async (state) => {
        const now = (await owner.client.get('/platform/tenants')).items.find(
          ({ id }) => id === admin.tenantId,
        )
        await owner.client.patch(path, { state, reason: '가상 사유', password: owner.password }, now.etag)
      }
      await set('suspended')
      await device.see(button(/로그인/))
      await set('active')
      await signIn(device, person)
      await signOut(device)
    },
  },
  {
    ids: ['S12'],
    who: null,
    title: '긴 이름, 많은 업무와 긴 대화',
    async run({ device, company: { admin, lead, designer } }) {
      // A team of its own: a full board would slow down every check that comes after.
      const team = await admin.post('/admin/teams', { name: token('업무가 많은 팀') })
      const person = await admin.colleague('lo' + crypto.randomUUID().slice(0, 4), '많음', [team.id])
      if (device.person) await signOut(device)
      await signIn(device, person)
      const long = '아주긴업무제목'.repeat(20)
      for (let n = 0; n < 40; n++)
        await person.post(`/teams/${team.id}/tasks`, { title: `${long} ${n}`, assigneeId: person.id })
      const name = token('아주긴대화방이름'.repeat(6))
      const room = await lead.post('/rooms', {
        kind: 'group',
        name,
        otherMemberIds: [person.id, designer.id],
      })
      for (let n = 0; n < 80; n++) await say(lead, room, `${n}번째 말 ${'가나다'.repeat(n % 30)}`)
      const fits = () => device.run(() => document.documentElement.scrollWidth - innerWidth <= 1)
      await menu(device, '업무')
      await until(() => says(device, long), '업무가 보인다')
      assert.ok(await fits(), '업무 화면이 넘치지 않는다')
      await openRoom(device, name)
      // With so many unread it opens at the first of them.
      await device.see(message(/번째 말/))
      assert.ok(await fits(), '대화 화면이 넘치지 않는다')
      await device.open(device.origin + '/app')
      await menu(device, '홈')
      assert.ok(await fits(), '홈 화면이 넘치지 않는다')
      await signOut(device)
    },
  },
  {
    ids: ['T01'],
    who: null,
    title: '입사: 계정 발급부터 첫 출근까지',
    async run({ device, company: { admin, dev, lead } }) {
      const id = crypto.randomUUID().slice(0, 6)
      const { accounts } = await admin.post('/admin/accounts', {
        accounts: [
          {
            username: 'new' + id,
            personalEmail: `new${id}@example.com`,
            displayName: '새봄' + id,
            teamIds: [dev.id],
            roles: { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [] },
          },
        ],
      })
      const [account] = accounts
      const password = crypto.randomUUID()
      if (device.person) await signOut(device)
      // Accounts here get their first password by mail, which a check of its own covers on the screen.
      await activateIssuedAccount(device.server, api(device.server), account, password)
      await signIn(device, { email: account.email, password })
      const name = token('환영 방')
      await lead.post('/rooms', { kind: 'group', name, otherMemberIds: [account.id, admin.id] })
      await openRoom(device, name)
      await write(device, '안녕하세요, 잘 부탁드립니다')
      await device.see(message('안녕하세요, 잘 부탁드립니다'))
      // A conversation on a phone covers the menu.
      await device.open(device.origin + '/app')
      await menu(device, '홈')
      await device.tap(button('출근하기'))
      await device.see(button('퇴근하기'))
      assert.equal((await lead.get('/members/' + account.id)).presence?.state, 'working')
      const phoneNumber = '02-555-0199'
      await device.run(
        async ({ workPhone, membershipId }) => {
          const { token } = await (await fetch('/v1/auth/csrf?surface=app')).json()
          const headers = {
            'Content-Type': 'application/json',
            'X-CSRF-Token': token,
            'X-Membership-Id': membershipId,
            'Idempotency-Key': Math.random().toString(36).slice(2).padEnd(16, '0'),
          }
          await fetch('/v1/me/phone', { method: 'PUT', headers, body: JSON.stringify({ workPhone }) })
        },
        { workPhone: phoneNumber, membershipId: account.id },
      )
      assert.equal(
        (await lead.get('/members/' + account.id)).workPhone,
        phoneNumber,
        '프로필이 동료에게 보인다',
      )
      await signOut(device)
    },
  },
  {
    ids: ['T04', 'T05', 'A11', 'N09'],
    who: null,
    title: '인사 이동과 퇴사',
    async run({ device, company: { admin, both, dev, design, designer, lead, member } }) {
      const person = await admin.colleague('yu' + crypto.randomUUID().slice(0, 4), '유진', [dev.id])
      const [old, fresh] = [token('이전 팀 업무'), token('새 팀 업무')]
      const boss = await admin.colleague('bo' + crypto.randomUUID().slice(0, 4), '새팀장', [design.id], {
        leadTeamIds: [design.id],
      })
      // The route of this form is whoever leads the team of its author.
      const routed = await admin.post('/admin/approval-forms', {
        name: token('조직장 결재'),
        fields: [{ id: 'reason', label: '사유', kind: 'text', required: true }],
        approverIds: [],
        referenceIds: [],
        active: true,
        leadRoute: true,
      })
      const approvers = async () => (await person.get('/approval-forms')).leadApproverIds
      assert.deepEqual(await approvers(), [lead.id])
      const task = await lead.post(`/teams/${dev.id}/tasks`, { title: old, assigneeId: person.id })
      const room = await direct(person, member)
      await say(person, room, '가상 인사말')
      if (device.person) await signOut(device)
      await signIn(device, person)
      await menu(device, '업무')
      await until(() => says(device, old), '이전 팀의 업무가 보인다')
      const path = '/admin/members/' + person.id
      await admin.patch(path, { teamIds: [design.id] }, (await admin.get(path)).etag)
      await device.see(button(/로그인/))
      await signIn(device, person)
      await designer.post(`/teams/${design.id}/tasks`, { title: fresh })
      await menu(device, '업무')
      await until(() => says(device, fresh), '새 팀의 업무가 보인다')
      assert.ok(!(await says(device, old)), '이전 팀의 업무가 보이지 않는다')
      await back(person, admin.tenantId)
      assert.deepEqual(await approvers(), [boss.id], '새 팀의 조직장이 결재한다')
      const asked = await person.post('/approvals', {
        title: token('새 팀 기안'),
        body: '',
        formId: routed.id,
        formVersion: routed.version,
        values: { reason: '확인' },
      })
      const { version } = (await person.get('/me/policies')).approval
      await person.post(`/approvals/${asked.id}/submit`, { policyVersion: version }, 200, match(asked))
      assert.ok((await inbox(boss)).includes(asked.title))
      const leave = '/admin/members/' + boss.id
      await admin.patch(leave, { status: 'departed' }, (await admin.get(leave)).etag)
      // Work and a decision of theirs are still open when they leave.
      const open = await designer.post(`/teams/${design.id}/tasks`, {
        title: token('인계할 업무'),
        assigneeId: person.id,
      })
      const waiting = await file(member, token('퇴사자 결재'), [[person]])
      await admin.patch(path, { status: 'departed', handoverId: both.id }, (await admin.get(path)).etag)
      assert.equal((await designer.get('/tasks/' + open.id)).assigneeId, both.id, '업무를 넘겨받는다')
      assert.equal((await member.get('/approvals/' + waiting.id)).state, 'systemClosed', '결재를 정리한다')
      await device.see(button(/로그인/))
      await device.open(device.origin + '/login')
      await device.fill('아이디', person.email)
      await device.fill('비밀번호', person.password)
      await device.tap(button('로그인'))
      await device.see({ role: 'alert' })
      device.person = undefined
      assert.ok(
        (await member.get(`/rooms/${room.id}/messages`)).items.some(({ body }) => body === '가상 인사말'),
      )
      assert.ok(await lead.get('/tasks/' + task.id))
      assert.ok(!(await lead.get('/members?limit=100')).items.some(({ id }) => id === person.id))
    },
  },
  {
    ids: ['K15'],
    title: '양식의 모든 입력 항목',
    async run({ device, me, company: { admin, lead, dev } }) {
      const name = token('종합 양식')
      const field = (kind, more = {}) => ({ id: kind, label: `${kind} 칸`, kind, required: false, ...more })
      const form = await admin.post('/admin/approval-forms', {
        name,
        description: '',
        fields: [
          field('text'),
          field('longText'),
          field('number'),
          field('amount'),
          field('date'),
          field('period'),
          field('choice', { options: ['가', '나'] }),
          field('multiChoice', { options: ['다', '라'] }),
          field('member'),
          field('department', { required: true }),
          field('table', { columns: [{ id: 'item', label: '항목', kind: 'text' }] }),
          field('file'),
          field('notice', { text: '가상 안내' }),
          field('divider'),
        ],
        approverIds: [lead.id],
        referenceIds: [],
        active: true,
      })
      const title = token('종합 문서')
      const values = {
        text: '짧은 글',
        longText: '긴 글 첫 줄\n둘째 줄',
        number: 12,
        amount: 34000,
        date: '2027-03-02',
        period: '2027-03-02/2027-03-03',
        choice: '나',
        multiChoice: ['다', '라'],
        member: [lead.id],
        department: [dev.id],
        table: [{ item: '표의 값' }],
      }
      const draft = await me.post('/approvals', {
        title,
        body: '',
        formId: form.id,
        formVersion: form.version,
        values,
      })
      const upload = new FormData()
      upload.set('parentType', 'approval')
      upload.set('parentId', draft.id)
      upload.set('file', new Blob(['가상 파일'], { type: 'text/plain' }), '첨부.txt')
      const proof = await me.post('/attachments', upload)
      await menu(device, '결재')
      await device.tap(button('내 기안'))
      await openDocument(device, title)
      // A filled draft goes on with its approvers, one step after the fields.
      await device.tap(button('이전', { within: dialog() }))
      await until(async () => (await device.value(/^text 칸/, dialog())) === '짧은 글', '적은 값이 남아 있다')
      await device.fill(/^text 칸/, '고친 글', dialog())
      await device.fill(/^number 칸/, '56', dialog())
      await device.fill(/^date 칸/, '2027-03-04', dialog())
      await device.tap(button('다음', { within: dialog() }))
      await device.tap(button('다음', { within: dialog() }))
      await device.tap(button('결재 요청', { within: dialog() }))
      await until(async () => (await inbox(lead)).includes(title), '결재자에게 간다')
      const sent = (await lead.get('/approvals?box=inbox&limit=100')).items.find((one) => one.title === title)
      const filed = await lead.get('/approvals/' + sent.id)
      assert.ok(filed.attachmentIds.includes(proof.id), '첨부가 함께 간다')
      assert.deepEqual(filed.values, { ...values, text: '고친 글', number: 56, date: '2027-03-04' })
    },
  },
  {
    ids: ['T02'],
    who: null,
    title: '평일: 출근, 대화에서 업무, 지출 결재와 퇴근',
    async run({ device, company: { admin, dev, lead } }) {
      const person = await admin.colleague('wd' + crypto.randomUUID().slice(0, 4), '평일', [dev.id])
      if (device.person) await signOut(device)
      await signIn(device, person)
      await menu(device, '홈')
      await device.tap(button('출근하기'))
      await device.see(button('퇴근하기'))
      const [text, title] = [token('자료 부탁해요'), token('지출 기안')]
      await say(lead, await direct(lead, person), text)
      await openRoom(device, lead.name)
      await device.tap(button('메시지 메뉴', { within: message(text) }))
      await device.tap({ role: 'menuitem', name: '업무 만들기' })
      await device.tap(button('팀에 공유', { within: dialog() }))
      await device.gone(dialog())
      await device.open(device.origin + '/app')
      await menu(device, '업무')
      await device.see(button(text))
      for (const state of ['진행 중', '완료']) await device.choose(`${text} 상태 변경`, state)
      const done = async () =>
        (await lead.get(`/teams/${dev.id}/tasks?limit=100`)).items.find((one) => one.title === text)
          ?.status === 'done'
      await until(done, '팀에도 완료로 보인다')
      const doc = await file(person, title, [[lead]])
      await decide(lead, doc)
      await menu(device, '결재')
      await device.tap(button('내 기안'))
      await device.see(button(undefined, { has: title }))
      await menu(device, '홈')
      await device.tap(button('퇴근하기'))
      await device.see({ role: 'region', name: '오늘의 근무', has: '퇴근 완료' })
      await signOut(device)
    },
  },
  {
    ids: ['T03'],
    title: '휴가: 승인, 날짜 변경, 부재와 잔액',
    async run({ device, me, company: { lead, admin, hr } }) {
      const [first, second] = [260 + taken++, 290 + taken++].map((days) => seoulDay(days))
      const used = async () =>
        (await hr.get(`/hr/records/${me.id}/leave-balances`)).items.reduce(
          (sum, one) => sum + one.usedMinutes,
          0,
        )
      const before = await used()
      const ask = async (date, more = {}) => {
        const period = {
          leaveType: 'annual',
          unit: 'day',
          workMode: 'fixed',
          startsAt: `${date}T09:00:00+09:00`,
          endsAt: `${date}T18:00:00+09:00`,
        }
        const { workPolicyVersion, leavePolicyVersion } = await me.post(
          '/me/leave-preview',
          { ...period, ...more },
          200,
        )
        const leave = await me.post('/me/leaves', {
          period,
          reason: '가상 사유',
          workPolicyVersion,
          leavePolicyVersion,
          ...more,
        })
        const draft = await me.get('/approvals/' + leave.approvalId)
        const { version } = (await me.get('/me/policies')).approval
        const stages = [lead, admin].map(({ id }) => ({ mode: 'sequential', approverIds: [id] }))
        await me.post(
          `/approvals/${draft.id}/submit`,
          { policyVersion: version, stages, referenceIds: [] },
          200,
          match(draft),
        )
        return leave
      }
      const absent = async (date) => {
        const next = new Date(Date.parse(date) + 86400000).toISOString().slice(0, 10)
        return JSON.stringify(await lead.get(`/company/calendar?from=${date}&to=${next}`)).includes(me.name)
      }
      const leave = await ask(first)
      for (const person of [lead, admin]) await decide(person, { id: leave.approvalId })
      assert.ok(await absent(first))
      const moved = await ask(second, { replacesId: leave.id })
      await decide(lead, { id: moved.approvalId })
      assert.ok((await absent(first)) && !(await absent(second)), '승인 전에는 기존 휴가가 남는다')
      await decide(admin, { id: moved.approvalId })
      assert.ok(!(await absent(first)) && (await absent(second)), '승인되면 한 번에 바뀐다')
      assert.equal(await used(), before + 540, '하루만 차감한다')
      await menu(device, '근태')
      await device.tap(button('내 휴가'))
      const shown = `${Number(second.slice(5, 7))}월 ${Number(second.slice(8))}일`
      await until(() => says(device, shown), '바뀐 날짜가 보인다')
    },
  },
  {
    ids: ['S01'],
    on: ['android', 'iphone'],
    app: true,
    title: '연결할 수 없을 때의 안내와 다시 시도',
    async run({ device }) {
      await device.offline(true)
      await device.restart({ offline: true })
      await until(
        () =>
          device.run(() => /연결(하지 못했|되지 않았)어요/.test(document.body.innerText)).catch(() => false),
        '안내가 보인다',
        40_000,
      )
      await device.offline(false)
      await device.tap(button('다시 시도'))
      await until(
        async () => device.visible({ role: 'navigation', name: '주 메뉴' }).catch(() => false),
        '보던 화면으로 돌아온다',
        40_000,
      )
    },
  },
  {
    ids: ['S02', 'S06'],
    on: ['android', 'iphone'],
    app: true,
    title: '키보드와 시스템 막대에 가려지지 않음',
    async run({ device, me, company: { lead } }) {
      await direct(lead, me)
      const inside = (label) =>
        device.run((name) => {
          const one = [...document.querySelectorAll('button')].find(
            (item) =>
              (item.getAttribute('aria-label') ?? item.innerText.trim()) === name && item.offsetParent,
          )
          const box = one.getBoundingClientRect()
          return box.top >= 0 && box.bottom <= visualViewport.height
        }, label)
      assert.ok(await inside('홈'), '하단 메뉴가 화면 안에 있다')
      const covered = await device.run(() => {
        const probe = document.createElement('div')
        probe.style.cssText =
          'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)'
        document.body.append(probe)
        const { paddingTop, paddingBottom } = getComputedStyle(probe)
        probe.remove()
        const [top, bottom] = [Number.parseFloat(paddingTop), innerHeight - Number.parseFloat(paddingBottom)]
        return [...document.querySelectorAll('header button, nav button')]
          .filter((item) => item.offsetParent)
          .filter((item) => {
            const box = item.getBoundingClientRect()
            return box.top < top || box.bottom > bottom + 1
          })
          .map((item) => item.getAttribute('aria-label') ?? item.innerText)
      })
      assert.deepEqual(covered, [], '상태 표시줄과 하단 막대에 가려진 버튼이 없다')
      await openRoom(device, lead.name)
      const full = await device.run(() => visualViewport.height)
      await device.tap({ role: 'textbox', name: '메시지 보내기' })
      await until(
        async () => (await device.run(() => visualViewport.height)) < full - 100,
        '키보드가 올라온다',
      )
      await until(() => inside('메시지 전송'), '전송 버튼이 키보드 위에 있다')
    },
  },
  {
    ids: ['S03'],
    // The simulator does not take a made-up swipe from the edge. An iPhone in the hand has to show it.
    on: ['android'],
    app: true,
    title: '뒤로 가기',
    async run({ device, me, company: { lead } }) {
      await direct(lead, me)
      await menu(device, '업무')
      await device.see({ role: 'heading', name: /개발팀/ })
      await menu(device, '결재')
      await device.see(button('새 기안'))
      await device.goBack()
      await device.see(button('새 업무'))
    },
  },
  {
    ids: ['S04'],
    app: true,
    title: '다른 앱에 다녀와도 쓰던 글과 최신 대화',
    async run({ device, me, company: { lead } }) {
      const [draft, text] = [token('쓰던 글'), token('그사이 온 말')]
      const room = await direct(lead, me)
      await openRoom(device, lead.name)
      await device.fill('메시지 보내기', draft)
      const back = device.away()
      await say(lead, room, text)
      await back
      await device.see(message(text))
      assert.equal(await device.value('메시지 보내기'), draft)
      await device.fill('메시지 보내기', '')
    },
  },
  {
    ids: ['S05'],
    on: ['android', 'iphone'],
    app: true,
    title: '가로로 돌리기',
    async run({ device }) {
      try {
        await device.turn(true)
        await until(() => device.run(() => innerWidth > innerHeight), '가로가 된다')
        for (const name of ['홈', '업무', '결재']) {
          await menu(device, name)
          assert.ok(await device.run(() => document.documentElement.scrollWidth - innerWidth <= 1), name)
        }
      } finally {
        await device.turn(false)
      }
      await until(() => device.run(() => innerWidth < innerHeight), '세로로 돌아온다')
    },
  },
  {
    ids: ['S08'],
    on: ['android', 'iphone'],
    app: true,
    title: '밖의 링크는 기본 브라우저로',
    async run({ device, me, company: { lead } }) {
      const room = await direct(lead, me)
      const address = 'https://example.com/' + token('a').replace(' ', '')
      await say(lead, room, address)
      await openRoom(device, lead.name)
      // The page waits for a move that happens in another app.
      await device.tap({ role: 'link', name: /example\.com/ }).catch(() => {})
      await until(async () => (await device.front()) !== device.own, '다른 앱이 열린다')
      await device.away()
      // The tool still waits for the page to move on, which it never does. The page itself can be asked.
      await until(() => says(device, address), '보던 대화로 돌아온다')
    },
  },
  {
    ids: ['J05'],
    on: ['web'],
    title: '이어지는 두 시간 휴가',
    async run({ company: { another } }) {
      const admin = await another('시간 휴가')
      const team = await admin.post('/admin/teams', { name: '가상 팀' })
      const person = await admin.colleague('ga', '가람', [team.id])
      const publish = async (kind, rules) =>
        admin.request(
          'PUT',
          '/admin/policies/' + kind,
          { rules, reason: '가상 사유', effectiveFrom: seoulDay() },
          200,
          match(await admin.get('/admin/policies/' + kind)),
        )
      await publish('approval', { enabledModes: ['sequential'], parallelRule: 'all', amountRoutes: [] })
      await publish('work', workRules)
      await publish('leave', {
        enabledUnits: ['day', 'hour'],
        allowOverlap: false,
        targetTeamIds: [],
        leaveTypes: [
          {
            code: 'free',
            name: '공가',
            paid: true,
            usesBalance: false,
            grantMode: 'none',
            carryLimitMinutes: 0,
            periodBasis: 'hireDate',
          },
        ],
      })
      let day = 10
      while ([0, 6].includes(new Date(seoulDay(day)).getUTCDay())) day++
      const ask = async (from, until, wanted) => {
        const period = {
          leaveType: 'free',
          unit: 'hour',
          workMode: 'fixed',
          startsAt: `${seoulDay(day)}T${from}:00+09:00`,
          endsAt: `${seoulDay(day)}T${until}:00+09:00`,
        }
        const seen = await person.post('/me/leave-preview', period, wanted)
        if (wanted !== 200) return
        const { workPolicyVersion, leavePolicyVersion } = seen
        const input = { period, reason: '가상 사유', workPolicyVersion, leavePolicyVersion }
        const draft = await person.get('/approvals/' + (await person.post('/me/leaves', input)).approvalId)
        const { version } = (await person.get('/me/policies')).approval
        const stages = [{ mode: 'sequential', approverIds: [admin.id] }]
        const body = { policyVersion: version, stages, referenceIds: [] }
        await person.post(`/approvals/${draft.id}/submit`, body, 200, match(draft))
      }
      await ask('09:00', '10:00', 200)
      await ask('10:00', '11:00', 200)
      await ask('10:00', '12:00', 409)
    },
  },
  {
    ids: ['A13'],
    title: '로그인 기한이 지나면 화면을 지우고 다시 로그인',
    async run({ device, me, company: { db, admin } }) {
      await menu(device, '결재')
      await device.see(button('새 기안'))
      await db((base) =>
        base.query(
          "UPDATE sessions SET expires_at=now()-interval '1 minute' WHERE tenant_id=$1 AND member_id=$2",
          [admin.tenantId, me.id],
        ),
      )
      await device.tap(button('새 기안')).catch(() => {})
      const again = button('다시 로그인')
      await until(
        async () => {
          if (await device.visible(again)) return true
          await device.run(() => dispatchEvent(new Event('focus'))).catch(() => {})
          return false
        },
        '다시 로그인하라고 알린다',
        90_000,
      )
      assert.ok(!(await device.visible(button('새 기안'))), '보던 화면을 지운다')
      await device.tap(again)
      await device.fill('아이디', me.email)
      await device.fill('비밀번호', me.password)
      await device.tap(button('로그인'))
      await menu(device, '결재')
      await device.see(button('새 기안'))
      await back(me, admin.tenantId)
    },
  },
  {
    ids: ['B01'],
    who: null,
    title: '홈의 업무, 결재, 근태 요청과 새 메일',
    async run({ device, company: { admin, member } }) {
      // A leader of their own: home shows a few of what has waited longest, and others have older ones.
      const team = await admin.post('/admin/teams', { name: token('홈 팀') })
      const roles = { leadTeamIds: [team.id] }
      const me = await admin.colleague('hl' + crypto.randomUUID().slice(0, 4), '홈팀장', [team.id], roles)
      if (device.person) await signOut(device)
      await signIn(device, me)
      const [task, doc, subject] = [token('오늘 마감'), token('기다리는 결재'), token('안 읽은 메일')]
      await me.post(`/teams/${team.id}/tasks`, { title: task, assigneeId: me.id, dueOn: seoulDay() })
      await file(member, doc, [[me]])
      const worker = await admin.colleague('at' + crypto.randomUUID().slice(0, 4), '정정인', [team.id])
      const shift = await clockIn(worker)
      const to = [{ address: me.email }]
      const draft = await member.post('/mail/drafts', { to, cc: [], bcc: [], subject, body: '가상' })
      await member.post(`/mail/drafts/${draft.id}/send`, undefined, 204, match(draft))
      const start = new Date(Date.parse(shift.startedAt) - 600_000).toISOString()
      const ask = { requestedStart: start, reason: '가상 사유' }
      await worker.post(`/me/shifts/${shift.id}/correction-requests`, ask, 201, match(shift))
      await device.open(device.origin + '/app')
      await menu(device, '홈')
      for (const words of [task, doc, worker.actor.displayName]) await until(() => says(device, words), words)
      await until(() => says(device, subject), subject, 60_000)
      await device.tap(button(undefined, { has: doc, within: { role: 'main' } }))
      await device.see(dialog())
      await device.open(device.origin + '/app')
      await signOut(device)
    },
  },
  {
    ids: ['D19', 'D21'],
    title: '고정한 방의 자리와 다시 초대된 뒤의 대화',
    async run({ device, me, company: { lead, designer } }) {
      const [name, before, after] = [token('나갔다 온 방'), token('나가기 전'), token('돌아온 뒤')]
      const room = await lead.post('/rooms', { kind: 'group', name, otherMemberIds: [me.id, designer.id] })
      await say(lead, room, before)
      await me.request('DELETE', `/rooms/${room.id}/membership`, undefined, 204)
      assert.ok(!(await me.get('/rooms')).items.some(({ id }) => id === room.id))
      await lead.post(`/rooms/${room.id}/members`, { memberIds: [me.id] }, [200, 201])
      await say(lead, room, after)
      const newer = await lead.post('/rooms', {
        kind: 'group',
        name: token('더 새로운 방'),
        otherMemberIds: [me.id, designer.id],
      })
      await say(lead, newer, '가상')
      await me.request('PUT', `/rooms/${room.id}/preferences`, { pinned: true, alerts: 'all' }, 200)
      await device.open(device.origin + '/app')
      await openRoom(device, name)
      await device.see(message(after))
      assert.ok(!(await device.visible(message(before))), '나가기 전 대화는 보이지 않는다')
      const first = (await me.get('/rooms')).items.find(({ pinned }) => pinned)
      assert.equal(first.id, room.id)
      const back = button('대화 목록')
      if (await device.visible(back)) await device.tap(back)
      const place = (words) => device.run((text) => document.body.innerText.indexOf(text), words)
      await until(async () => {
        const [pinned, other] = [await place(name), await place(newer.name)]
        return pinned >= 0 && other > pinned
      }, '고정한 방이 위에 있다')
    },
  },
  {
    ids: ['F01'],
    title: '화면에서 업무를 만들어 담당자와 날짜 정하기',
    async run({ device, company: { lead, dev } }) {
      const title = token('직접 만든 업무')
      await menu(device, '업무')
      await device.tap(button('새 업무'))
      await device.fill('업무 제목', title, dialog())
      await device.fill('마감일 (선택)', seoulDay(3), dialog())
      await device.tap(button(/^담당자/, { within: dialog() }))
      await device.tap({ role: 'radio', name: new RegExp(lead.name) })
      await device.tap(button('만들기', { within: dialog() }))
      await device.gone(dialog())
      await device.see(button(title))
      const made = (await lead.get(`/teams/${dev.id}/tasks?limit=100`)).items.find(
        (one) => one.title === title,
      )
      assert.deepEqual([made.assigneeId, made.dueOn], [lead.id, seoulDay(3)])
      const told = async () =>
        (await lead.get('/notifications?limit=100')).items.some(({ targetId }) => targetId === made.id)
      await until(told, '담당자에게 알린다')
    },
  },
  {
    ids: ['I09'],
    who: null,
    title: '정정을 반려하면 사유가 보이고 기록은 그대로',
    async run({ device, company: { admin, dev, lead } }) {
      const person = await admin.colleague('co' + crypto.randomUUID().slice(0, 4), '정정', [dev.id])
      const shift = await clockIn(person)
      const ask = {
        requestedStart: new Date(Date.parse(shift.startedAt) - 600_000).toISOString(),
        reason: '가상 사유',
      }
      const request = await person.post(`/me/shifts/${shift.id}/correction-requests`, ask, 201, match(shift))
      const reason = '출입 기록과 달라요'
      await lead.post(
        `/me/shift-reviews/${request.id}/decisions`,
        { decision: 'reject', reason },
        200,
        match(request),
      )
      assert.equal(
        (await person.get('/me/shifts/' + shift.id)).effectiveStartedAt ?? shift.startedAt,
        shift.startedAt,
      )
      if (device.person) await signOut(device)
      await signIn(device, person)
      await menu(device, '근태')
      const day = new Date(shift.startedAt).toLocaleDateString('ko-KR', {
        month: 'long',
        day: 'numeric',
        timeZone: 'Asia/Seoul',
      })
      await device.tap(button(undefined, { has: day, within: { role: 'main' } }))
      await until(() => says(device, reason), '반려 사유가 보인다')
      await device.open(device.origin + '/app')
      await signOut(device)
    },
  },
  {
    ids: ['J07', 'J14'],
    on: ['web'],
    title: '반려한 휴가의 잔액과 두 번 보낸 승인',
    async run({ me, company: { lead, hr } }) {
      const before = await usedLeave(hr, me)
      const refused = await askLeave(me, seoulDay(320 + taken++), [lead])
      await decide(lead, { id: refused.approvalId }, 'reject')
      assert.equal(await usedLeave(hr, me), before, '반려하면 그대로다')
      const wanted = await askLeave(me, seoulDay(320 + taken++), [lead])
      const doc = await lead.get('/approvals/' + wanted.approvalId)
      const send = () =>
        lead.post(`/approvals/${doc.id}/decisions`, { stepId: doc.steps[0].id, decision: 'approve' }, 200, {
          ...match(doc),
          'Idempotency-Key': key,
        })
      const key = crypto.randomUUID()
      await send()
      await send()
      assert.equal(await usedLeave(hr, me), before + 540, '한 번만 차감한다')
    },
  },
  {
    ids: ['K04'],
    title: '반려 사유와 반려된 문서의 재기안',
    async run({ device, me, company: { lead, admin } }) {
      const title = token('반려될 기안')
      const doc = await file(me, title, [[lead]])
      const now = await lead.get('/approvals/' + doc.id)
      const silent = { stepId: now.steps[0].id, decision: 'reject' }
      await lead.post(`/approvals/${doc.id}/decisions`, silent, 422, match(now))
      await decide(lead, doc, 'reject')
      await menu(device, '결재')
      await device.tap(button('내 기안'))
      await openDocument(device, title)
      await device.see({ role: 'dialog', has: '가상 사유' })
      await device.tap(button('재기안', { within: dialog() }))
      await device.fill(/^본문/, '고쳐서 다시 올림', dialog())
      await device.tap(button('다음', { within: dialog() }))
      await device.tap(button(/^결재자/, { within: dialog() }))
      await device.tap({ role: 'checkbox', name: new RegExp(admin.name) })
      await device.tap(button(/^결재자/, { within: dialog() }))
      await device.tap(button('다음', { within: dialog() }))
      await device.tap(button('결재 요청', { within: dialog() }))
      await until(async () => (await inbox(admin)).includes(title), '새 결재선으로 간다')
      assert.equal((await me.get('/approvals/' + doc.id)).state, 'rejected', '이전 문서는 그대로다')
    },
  },
  {
    ids: ['K22'],
    on: ['web'],
    title: '결재 첨부를 열 수 있는 사람',
    async run({ me, company: { lead, admin, designer } }) {
      const draft = await me.post('/approvals', { title: token('첨부 문서'), body: '가상' })
      const form = new FormData()
      form.set('parentType', 'approval')
      form.set('parentId', draft.id)
      form.set('file', new Blob(['가상 영수증'], { type: 'text/plain' }), '영수증.txt')
      const proof = await me.post('/attachments', form)
      await until(async () => (await me.get('/attachments/' + proof.id)).state === 'clean', '검사를 마친다')
      const ready = await me.get('/approvals/' + draft.id)
      const { version } = (await me.get('/me/policies')).approval
      const stages = [{ mode: 'sequential', approverIds: [lead.id] }]
      const route = { policyVersion: version, stages, referenceIds: [admin.id] }
      await me.post(`/approvals/${draft.id}/submit`, route, 200, match(ready))
      const path = `/attachments/${proof.id}/content`
      for (const person of [lead, admin]) assert.equal((await person.get(path)).toString(), '가상 영수증')
      await designer.get(path, [403, 404])
    },
  },
  {
    ids: ['L03'],
    who: null,
    title: '볼 수 없게 된 알림은 제목과 개수에서 빠짐',
    async run({ device, company: { admin, lead, dev, design } }) {
      const person = await admin.colleague('nt' + crypto.randomUUID().slice(0, 4), '알림인', [dev.id])
      const title = token('곧 못 볼 업무')
      await lead.post(`/teams/${dev.id}/tasks`, { title, assigneeId: person.id })
      const before = await person.get('/notifications?limit=100')
      assert.ok(JSON.stringify(before).includes(title))
      const path = '/admin/members/' + person.id
      await admin.patch(path, { teamIds: [design.id] }, (await admin.get(path)).etag)
      if (device.person) await signOut(device)
      await signIn(device, person)
      await device.tap(button('알림'))
      assert.ok(!(await says(device, title)), '제목이 보이지 않는다')
      const after = await device.run(
        async (membershipId) =>
          (
            await fetch('/v1/notifications?limit=100', { headers: { 'X-Membership-Id': membershipId } })
          ).text(),
        person.id,
      )
      assert.ok(!after.includes(title))
      assert.equal(before.unreadCount, 1)
      assert.equal(JSON.parse(after).unreadCount, 0, '개수에서도 빠진다')
      await device.open(device.origin + '/app')
      await signOut(device)
    },
  },
  {
    ids: ['R06'],
    who: null,
    title: '같은 아이디를 쓰는 두 회사의 로그인',
    async run({ device, company: { another } }) {
      const people = []
      for (const label of ['같은 아이디 가', '같은 아이디 나']) {
        const admin = await another(label)
        const team = await admin.post('/admin/teams', { name: '가상 팀' })
        people.push(await admin.colleague('same', label.at(-1) + '직원', [team.id]))
      }
      assert.equal(people[0].email.split('@')[0], people[1].email.split('@')[0])
      if (device.person) await signOut(device)
      for (const person of people) {
        await signIn(device, person)
        const name = (await person.get('/me')).membership.tenantName
        await until(() => says(device, name), '자기 회사로 들어간다')
        await signOut(device)
      }
      await device.open(device.origin + '/login')
      await device.fill('아이디', people[0].email)
      await device.fill('비밀번호', people[1].password)
      await device.tap(button('로그인'))
      await device.see({ role: 'alert' })
    },
  },
  {
    ids: ['K20', 'O02', 'O03', 'O06', 'P02'],
    on: ['web'],
    title: '정책의 동시 발행과 예약, 결재자 정지, 퇴사일',
    async run({ company: { another } }) {
      const admin = await another('발행 시험')
      const team = await admin.post('/admin/teams', { name: '가상 팀' })
      await admin.patch('/admin/catalog', { ranks: ['사원'] }, (await admin.get('/catalog')).etag)
      const person = await admin.colleague('ga', '가람', [team.id])
      const boss = await admin.colleague('ra', '라온', [team.id])
      const hr = await admin.colleague('hr', '다온', [team.id], { hrAll: true })
      const at = (kind) => admin.get('/admin/policies/' + kind)
      const publish = async (kind, rules, effectiveFrom = seoulDay()) =>
        admin.request(
          'PUT',
          '/admin/policies/' + kind,
          { rules, reason: '가상', effectiveFrom },
          200,
          match(await at(kind)),
        )
      const approval = { enabledModes: ['sequential'], parallelRule: 'all', amountRoutes: [] }
      const leave = {
        enabledUnits: ['day'],
        allowOverlap: false,
        targetTeamIds: [],
        leaveTypes: [
          {
            code: 'free',
            name: '공가',
            paid: true,
            usesBalance: false,
            grantMode: 'none',
            carryLimitMinutes: 0,
            periodBasis: 'hireDate',
          },
        ],
      }
      for (const [kind, rules] of Object.entries({ work: workRules, leave, approval }))
        await publish(kind, rules)

      // Two that are published together: one is out of date, so neither changes.
      const [work, rest] = [await at('work'), await at('leave')]
      const policy = (rules) => ({ rules, reason: '가상', effectiveFrom: seoulDay() })
      const batch = {
        work: { expectedTag: work.etag, policy: policy({ ...work.rules, flexibleNote: undefined }) },
        leave: { expectedTag: '"stale"', policy: policy({ ...rest.rules, allowOverlap: true }) },
      }
      await admin.post('/admin/policies/publish', batch, [409, 412])
      assert.deepEqual(
        [(await at('work')).version, (await at('leave')).version],
        [work.version, rest.version],
      )

      // Planned for tomorrow: today's rules stay.
      const today = (await person.get('/me/policies')).leave
      await publish('leave', { ...rest.rules, allowOverlap: true }, seoulDay(1))
      assert.equal((await person.get('/me/policies')).leave.version, today.version)

      // A filed document keeps its route, and ends when who decides on it is suspended.
      const doc = await file(person, token('정책 전 문서'), [[boss]])
      await publish('approval', { ...approval, enabledModes: ['sequential', 'parallel'] })
      const kept = await person.get('/approvals/' + doc.id)
      assert.deepEqual([kept.state, kept.steps.map(({ approverId }) => approverId)], ['pending', [boss.id]])
      const path = '/admin/members/' + boss.id
      await admin.patch(path, { status: 'suspended' }, (await admin.get(path)).etag)
      assert.equal((await person.get('/approvals/' + doc.id)).state, 'systemClosed')
      const told = async () =>
        (await person.get('/notifications?limit=100')).items.some(({ targetId }) => targetId === doc.id)
      await until(told, '기안자에게 알린다')

      // The last day in the people record leaves the account as it is.
      const record = await hr.post('/hr/records', {
        memberId: person.id,
        position: '사원',
        department: '가상 팀',
        joinedOn: seoulDay(-100),
        endedOn: null,
        reason: '등록',
      })
      const account = await admin.get('/admin/members/' + person.id)
      const change = { endedOn: seoulDay(-1), effectiveFrom: seoulDay(-1), reason: '가상 퇴사' }
      await hr.patch('/hr/records/' + person.id, change, record.etag)
      const [log] = (await hr.get(`/hr/records/${person.id}/history`)).items
      assert.ok(log.changes.some(({ field }) => field === 'endedOn') && log.at && log.actorId === hr.id)
      const after = await admin.get('/admin/members/' + person.id)
      assert.deepEqual(
        [after.status, after.roles, after.teamIds],
        [account.status, account.roles, account.teamIds],
      )
    },
  },
  {
    ids: ['L01'],
    who: null,
    title: '대화, 결재, 일정, 근태와 정책 알림에서 자료 열기',
    async run({ device, company: { admin, dev, lead } }) {
      const person = await admin.colleague('al' + crypto.randomUUID().slice(0, 4), '알림받이', [dev.id])
      const [said, doc, event] = [token('부른 말'), token('알림 결재'), token('알림 일정')]
      const otherMemberIds = [person.id, admin.id]
      const room = await lead.post('/rooms', { kind: 'group', name: token('부르는 방'), otherMemberIds })
      await say(lead, room, `@알림받이 ${said}`)
      await file(lead, doc, [[person]])
      await lead.post(`/teams/${dev.id}/events`, {
        title: event,
        startsAt: `${seoulDay(1)}T10:00:00+09:00`,
        endsAt: `${seoulDay(1)}T11:00:00+09:00`,
        timeZone: 'Asia/Seoul',
      })
      const shift = await clockIn(person)
      const start = new Date(Date.parse(shift.startedAt) - 600_000).toISOString()
      const ask = { requestedStart: start, reason: '가상 사유' }
      const request = await person.post(`/me/shifts/${shift.id}/correction-requests`, ask, 201, match(shift))
      const answer = { decision: 'reject', reason: '출입 기록과 달라요' }
      await lead.post(`/me/shift-reviews/${request.id}/decisions`, answer, 200, match(request))
      // The same modes in another order: a new version that changes nothing for the other checks.
      const now = await admin.get('/admin/policies/approval')
      const rules = { ...now.rules, enabledModes: now.rules.enabledModes.toReversed() }
      const policy = { rules, reason: '가상 사유', effectiveFrom: seoulDay() }
      await admin.request('PUT', '/admin/policies/approval', policy, 200, match(now))
      const notices = async () => (await person.get('/notifications?limit=100')).items
      const kinds = ['message', 'approval', 'calendar', 'correction', 'policy']
      await until(async () => {
        const seen = (await notices()).map(({ kind }) => kind)
        return kinds.every((kind) => seen.includes(kind))
      }, '다섯 가지가 모두 온다')
      if (device.person) await signOut(device)
      await signIn(device, person)
      for (const [words, shown] of [
        // What the list itself does not say, so that only the opened item can show it.
        ['회원님을 멘션', said],
        [doc, '가상 본문'],
        [event, '10:00'],
        ['정정', answer.reason],
        ['회사 정책', '적용'],
      ]) {
        await device.open(device.origin + '/app')
        await device.tap(button('알림'))
        await device.tap(button(new RegExp(words), { within: { role: 'region', name: '알림 목록' } }))
        await until(() => says(device, shown), `${words} 알림이 자료를 연다`)
      }
      await device.open(device.origin + '/app')
      await signOut(device)
    },
  },
  {
    ids: ['D01', 'D31'],
    title: '새 대화가 바로 오고, 다른 기기에서 읽으면 안 읽음이 사라짐',
    async run({ device, me, company: { lead } }) {
      const room = await direct(lead, me)
      const mine = async () => (await me.get('/rooms')).items.find(({ id }) => id === room.id)
      // On a phone the conversation covers the menu.
      const away = async () => {
        if (await device.visible(button('대화 목록'))) await device.tap(button('대화 목록'))
        await menu(device, '업무')
      }
      await openRoom(device, lead.name)
      const [live, later, last] = [token('열어 둔 채'), token('다른 화면에서'), token('다른 기기에서')]
      await say(lead, room, live)
      await device.see(message(live))
      await write(device, token('답장'))
      await until(async () => !(await mine()).unreadCount, '열어 둔 대화는 읽은 것이 된다')
      await away()
      // What was read just now takes a moment to leave the menu.
      const total = async () =>
        (await me.get('/rooms')).items.reduce((sum, { unreadCount }) => sum + (unreadCount ?? 0), 0)
      await until(async () => (await unread(device)) === (await total()), '메뉴의 숫자가 서버와 같다')
      const before = await unread(device)
      await say(lead, room, later)
      await until(async () => (await unread(device)) === before + 1, '안 읽음이 뜬다')
      await openRoom(device, lead.name)
      await device.see(message(later))
      await until(async () => !(await mine()).unreadCount, '읽으면 읽은 것이 된다')
      // The same person reads on another device.
      await away()
      await until(async () => (await unread(device)) === before, '안 읽음이 사라진다')
      const sent = await say(lead, room, last)
      await until(async () => (await unread(device)) === before + 1, '안 읽음이 다시 뜬다')
      await me.request('PUT', `/rooms/${room.id}/read`, { seq: sent.seq }, [200, 204])
      await until(async () => (await unread(device)) === before, '다른 기기에서 읽어도 사라진다')
    },
  },
  {
    ids: ['D24'],
    title: '사진을 보내고 모두가 같은 사진을 엶',
    async run({ device, me, company: { lead } }) {
      const room = await direct(lead, me)
      await openRoom(device, lead.name)
      const name = `${token('시안')}.png`
      const paint = (color) =>
        device.run((fill) => {
          const canvas = Object.assign(document.createElement('canvas'), { width: 2400, height: 1500 })
          const brush = canvas.getContext('2d')
          brush.fillStyle = fill
          brush.fillRect(0, 0, 2400, 1500)
          return canvas.toDataURL('image/png').split(',')[1]
        }, color)
      // The picture itself, in its own colour and in a size that no preview has.
      const opens = async (file, color) => {
        await device.see(button(file + ' 크게 보기'), 40_000)
        await device.tap(button(file + ' 크게 보기'))
        await until(
          () =>
            device.run((wanted) => {
              const image = [...document.querySelectorAll('[role=dialog] img')].find(
                ({ complete, naturalWidth }) => complete && naturalWidth === 2400,
              )
              if (!image) return false
              const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 })
              const brush = canvas.getContext('2d')
              brush.drawImage(image, 0, 0, 1, 1)
              const got = [...brush.getImageData(0, 0, 1, 1).data]
              return wanted.every((value, at) => Math.abs(value - got[at]) < 6)
            }, color),
          `${file}이(가) 크게 열린다`,
        )
        await device.open(device.origin + '/app')
      }
      const picture = Buffer.from(await paint('#2266cc'), 'base64')
      await device.attach('파일 첨부', { name, mimeType: 'image/png', buffer: picture })
      await device.see(button(name + ' 제거'))
      await device.tap(button('메시지 전송'))
      let received
      await until(async () => {
        const { items } = await lead.get(`/rooms/${room.id}/messages?limit=100`)
        const files = await Promise.all(
          items
            .flatMap(({ attachmentIds }) => attachmentIds ?? [])
            .map((id) => lead.get('/attachments/' + id)),
        )
        received = files.find((one) => one.name === name)
        return received
      }, '상대에게 간다')
      const original = await lead.get(`/attachments/${received.id}/content`)
      assert.ok(original.equals(picture), '상대가 받은 사진이 보낸 사진과 같다')
      await opens(name, [34, 102, 204])
      // And one that comes from somebody else.
      const other = `${token('답')}.png`
      await sayFile(lead, room, other, 'image/png', Buffer.from(await paint('#cc6622'), 'base64'))
      await openRoom(device, lead.name)
      await opens(other, [204, 102, 34])
    },
  },
  {
    ids: ['D29', 'D30'],
    title: '연결이 끊긴 동안 온 대화와 보낸 대화',
    async run({ device, me, company: { lead } }) {
      const room = await direct(lead, me)
      await openRoom(device, lead.name)
      const texts = ['끊기기 전', '끊긴 사이 하나', '끊긴 사이 둘', '끊긴 사이 셋'].map(token)
      await say(lead, room, texts[0])
      await device.see(message(texts[0]))
      const own = token('끊긴 채 보낸 말')
      await device.offline(true)
      for (const text of texts.slice(1)) await say(lead, room, text)
      await write(device, own)
      assert.deepEqual(await shown(device, texts), texts.slice(0, 1))
      const arrived = async () =>
        (await lead.get(`/rooms/${room.id}/messages?limit=50`)).items.filter(({ body }) => body === own)
          .length
      assert.equal(await arrived(), 0, '끊긴 동안에는 가지 않는다')
      await device.offline(false)
      await until(
        async () => (await shown(device, texts)).length >= texts.length,
        '놓친 대화가 모두 온다',
        40_000,
      )
      assert.deepEqual(await shown(device, texts), texts)
      await until(async () => (await arrived()) > 0, '보낸 말이 저절로 간다', 40_000)
      assert.equal(await arrived(), 1, '한 번만 간다')
      assert.equal((await shown(device, [own])).length, 1)
      // A conversation that stays open reads what comes, also for the next device of the same person.
      await device.open(device.origin + '/app')
    },
  },
  {
    ids: ['N10'],
    who: null,
    title: '관리자 권한을 주고 회수하면 바로 적용',
    async run({ device, company: { admin, dev } }) {
      const person = await admin.colleague('ro' + crypto.randomUUID().slice(0, 4), '권한', [dev.id])
      if (device.person) await signOut(device)
      await signIn(device, person)
      const path = '/admin/members/' + person.id
      const change = async (on) => {
        // The reason comes over the live connection. Before there is one, the app only learns that the login ended.
        const connects = () =>
          device.run(() =>
            performance
              .getEntriesByType('resource')
              // Safari records no status, and a request that never connected has 0.
              .some(
                ({ name, responseStatus: code = 200 }) =>
                  name.endsWith('/realtime/tickets') && code >= 200 && code < 300,
              ),
          )
        await until(connects, '실시간 연결을 맺는다')
        await pause(1500)
        const now = await admin.get(path)
        await admin.patch(path, { roles: { ...now.roles, admin: on } }, now.etag)
        await device.see({ role: 'heading', name: '관리자가 내 정보를 변경했어요' })
      }
      const reply = () => status(device, '/admin/overview', person.id)
      assert.equal(await reply(), 403)
      await change(true)
      await signIn(device, person)
      assert.equal(await reply(), 200)
      await change(false)
      await signIn(device, person)
      assert.equal(await reply(), 403)
      await signOut(device)
    },
  },
  {
    ids: ['S07'],
    on: ['android', 'iphone'],
    app: true,
    title: '내려받은 파일이 휴대폰에 저장됨',
    async run({ device, me }) {
      const name = `mingle-${crypto.randomUUID().slice(0, 8)}.txt`
      const body = `가상 자료 ${crypto.randomUUID()}`
      await driveFile(me, name, body)
      await menu(device, '드라이브')
      await device.tap(button(name + ' 메뉴'))
      await choose(device, '내려받기')
      assert.equal(await device.saved(name), body, '저장된 파일이 원본과 같다')
      await device.see(row(name))
    },
  },
  {
    ids: ['L10', 'L12'],
    on: ['windows', 'android'],
    app: true,
    push: true,
    who: null,
    title: '다른 화면을 볼 때의 1:1 대화 푸시와 미리보기',
    async run({ device, company }) {
      const { lead } = company
      const { person, push } = await listener(device, company)
      const room = await direct(lead, person)
      const [hidden, shownText] = [token('숨긴 말'), token('보이는 말')]
      await oneMore(device, company, '새 메시지가 도착했어요.', () => say(lead, room, hidden), '푸시가 뜬다')
      // And while the app is out of sight, with the same words once more.
      let failed
      try {
        await device.leave()
        await oneMore(
          device,
          company,
          '새 메시지가 도착했어요.',
          () => say(lead, room, token('안 보는 동안')),
          '앱을 보고 있지 않아도 뜬다',
        )
      } catch (error) {
        failed = error
      }
      // Also after a failure, or nothing could be pressed in the checks that come next. Both are told then.
      await device.back().catch((error) => {
        failed = failed ? Error(`${failed.message} / ${error.message}`, { cause: failed }) : error
      })
      if (failed) throw failed
      const all = (await device.notes()).join()
      assert.ok(!all.includes(hidden) && !all.includes(lead.name), '보낸 사람과 내용이 보이지 않는다')
      await push.set({ preview: 'full' })
      await oneMore(
        device,
        company,
        shownText,
        () => say(lead, room, shownText),
        '미리보기를 켜면 내용이 보인다',
      )
      assert.ok((await device.notes()).some((text) => text.includes(lead.name) && text.includes(shownText)))
      await signOut(device)
    },
  },
  {
    ids: ['L11'],
    on: ['android'],
    app: true,
    push: true,
    who: null,
    title: '푸시를 누르면 닫힌 앱, 뒤에 있는 앱, 열린 앱에서 해당 자료가 열림',
    async run({ device, company }) {
      const { lead, dev } = company
      const { person } = await listener(device, company)
      const [said, work, paper] = [token('누를 대화'), token('누를 업무'), token('누를 결재')]
      const room = await direct(lead, person)
      await device.leave()
      await oneMore(device, company, '새 메시지가 도착했어요.', () => say(lead, room, said), '닫힌 앱에 온다')
      await device.openNote('새 메시지가 도착했어요.')
      await device.see(message(said))
      await device.open(device.origin + '/app')
      await device.behind()
      await oneMore(
        device,
        company,
        '업무 알림이 도착했어요.',
        () => lead.post(`/teams/${dev.id}/tasks`, { title: work, assigneeId: person.id }),
        '뒤에 있는 앱에 온다',
      )
      await device.openNote('업무 알림이 도착했어요.')
      await device.see(dialog('업무 상세'))
      assert.equal(await device.value('업무 제목', dialog()), work)
      await device.open(device.origin + '/app')
      await oneMore(
        device,
        company,
        '결재 알림이 도착했어요.',
        () => file(lead, paper, [[person]]),
        '열린 앱에 온다',
      )
      await device.openNote('결재 알림이 도착했어요.')
      await device.see({ role: 'heading', name: paper })
      await signOut(device)
    },
  },
  {
    ids: ['L08'],
    on: ['android'],
    app: true,
    push: true,
    who: null,
    title: '볼 수 없게 된 자료와 로그아웃한 계정의 알림은 열리지 않음',
    async run({ device, company }) {
      const { lead, member, admin, db } = company
      const { person, push } = await listener(device, company)
      await push.set({ pushTypes: [...push.options.pushTypes, 'group'] })
      const name = token('나갈 방')
      const room = await lead.post('/rooms', {
        kind: 'group',
        name,
        otherMemberIds: [person.id, member.id],
      })
      const secret = token('못 볼 말')
      const arrived = '새 메시지가 도착했어요.'
      await oneMore(device, company, arrived, () => say(lead, room, secret), '볼 수 있을 때 온다')
      await person.request('DELETE', `/rooms/${room.id}/membership`, undefined, 204)
      await device.openNote(arrived)
      await device.see({ role: 'alert', has: '열람 권한이 없는 알림' })
      assert.equal(await device.visible(message(secret)), false)
      // The login runs out while the app is closed, so the phone still shows what came before.
      const talk = await direct(lead, person)
      const own = token('이전 계정의 말')
      await device.open(device.origin + '/app')
      await oneMore(device, company, arrived, () => say(lead, talk, own), '로그인한 동안 온다')
      await device.leave()
      await db((base) =>
        base.query(
          "UPDATE sessions SET expires_at=now()-interval '1 minute' WHERE tenant_id=$1 AND member_id=$2",
          [admin.tenantId, person.id],
        ),
      )
      await device.openNote(arrived)
      await device.see(button('로그인'))
      device.person = undefined
      const other = await admin.colleague('ps' + crypto.randomUUID().slice(0, 4), '다음 사람', [
        company.dev.id,
      ])
      await signIn(device, other)
      await pause(3000)
      assert.equal(
        await device.visible(message(own)),
        false,
        '다음 사람에게 이전 계정의 대화가 열리지 않는다',
      )
      // The app forgets what was pressed when it signs in again, and does not ask the server about it.
      const refused = { role: 'alert', has: '열람 권한이 없는 알림' }
      assert.equal(await device.visible(refused), false, '이전 계정이 누른 알림을 열려고 하지 않는다')
      await signOut(device)
    },
  },
  {
    ids: ['L07'],
    on: ['android'],
    app: true,
    push: true,
    who: null,
    title: '첫 로그인 뒤 알림 권한을 묻고, 거절해도 나머지 기능을 씀',
    async run({ device, company }) {
      const { lead, dev, admin } = company
      const person = await admin.colleague('ps' + crypto.randomUUID().slice(0, 4), '거절', [dev.id])
      if (device.person) await signOut(device)
      await device.fresh()
      try {
        await signIn(device, person)
        await device.refuse()
        const room = await direct(lead, person)
        const said = token('권한 없이 받은 말')
        await say(lead, room, said)
        await settle(company)
        assert.deepEqual(await device.notes(), [], '거절한 기기에는 뜨지 않는다')
        await openRoom(device, lead.name)
        await device.see(message(said))
        const answer = token('권한 없이 보낸 말')
        await write(device, answer)
        await device.see(message(answer))
        // It asks once, and the settings say where to allow it later.
        await device.restart()
        await menu(device, '개인 설정')
        await device.tap(button('알림', { within: dialog() }))
        await device.see({ role: 'switch', name: '이 기기 푸시 알림', within: dialog() })
        await until(
          async () => (await device.texts(dialog())).join().includes('기기 설정의 알림에서 밍글을 허용'),
          '허용하는 방법을 알려 준다',
        )
        await signOut(device)
      } finally {
        await device.allow()
        await device.restart()
      }
    },
  },
  {
    ids: ['L13', 'L17'],
    on: ['windows', 'android'],
    app: true,
    push: true,
    who: null,
    title: '처음부터 오는 푸시의 종류와 나오지 않는 내용',
    async run({ device, company }) {
      const { lead, member, dev } = company
      const { person, push } = await listener(device, company)
      const usual = ['direct', 'mail', 'assigned', 'approvalRequest', 'attendance']
      assert.deepEqual([...push.options.pushTypes].sort(), [...usual].sort(), '처음 켜져 있는 종류')
      await push.set({ preview: 'full' })
      const secret = token('원문')
      const shift = await clockIn(person)
      const start = new Date(Date.parse(shift.startedAt) - 600_000).toISOString()
      const ask = { requestedStart: start, reason: secret }
      const request = await person.post(`/me/shifts/${shift.id}/correction-requests`, ask, 201, match(shift))
      const answer = { decision: 'reject', reason: secret }
      for (const [words, act] of [
        ['결재 알림이 도착했어요.', () => file(lead, secret, [[person]])],
        [
          '근태 알림이 도착했어요.',
          () => lead.post(`/me/shift-reviews/${request.id}/decisions`, answer, 200, match(request)),
        ],
        [
          '업무 알림이 도착했어요.',
          () => lead.post(`/teams/${dev.id}/tasks`, { title: secret, assigneeId: person.id }),
        ],
        [
          '새 메일이 도착했어요.',
          async () => {
            const to = [{ address: person.email }]
            const draft = await lead.post('/mail/drafts', {
              to,
              cc: [],
              bcc: [],
              subject: secret,
              body: secret,
            })
            await lead.post(`/mail/drafts/${draft.id}/send`, undefined, 204, match(draft))
          },
        ],
      ])
        await oneMore(device, company, words, act, words)
      // The other kinds stay silent until they are switched on.
      const room = await lead.post('/rooms', {
        kind: 'group',
        name: token('조용한 방'),
        otherMemberIds: [person.id, member.id],
      })
      const others = [
        ['가상 그룹 대화', () => say(lead, room, `가상 그룹 대화 ${crypto.randomUUID()}`)],
        [
          '업무 알림이 도착했어요.',
          () => lead.post(`/teams/${dev.id}/tasks`, { title: secret, assigneeId: member.id }),
        ],
        ['결재 알림이 도착했어요.', async () => decide(lead, await file(person, secret, [[lead]]))],
        [
          '일정이 변경됐어요.',
          () =>
            lead.post(`/teams/${dev.id}/events`, {
              title: secret,
              startsAt: `${seoulDay(1)}T10:00:00+09:00`,
              endsAt: `${seoulDay(1)}T11:00:00+09:00`,
              timeZone: 'Asia/Seoul',
            }),
        ],
      ]
      const counts = () => Promise.all(others.map(([words]) => count(device, words)))
      const before = await counts()
      for (const [, act] of others) await act()
      await settle(company)
      assert.deepEqual(await counts(), before, '켜지 않은 종류는 오지 않는다')
      await push.set({
        preview: 'full',
        pushTypes: [...usual, 'group', 'team', 'approvalResult', 'calendar'],
      })
      for (const [words, act] of others) await oneMore(device, company, words, act, `켜면 온다: ${words}`)
      // A message that is only a file says that there is one, and not its name.
      const talk = await direct(lead, person)
      await oneMore(
        device,
        company,
        '첨부파일 1개',
        () => sayFile(lead, talk, secret + '.txt', 'text/plain', '가상 자료', '첨부파일 1개'),
        '파일만 보낸 대화도 온다',
      )
      assert.ok(!(await device.notes()).some((text) => text.includes(secret)), '원문이 나오지 않는다')
      await signOut(device)
    },
  },
  {
    ids: ['L19'],
    on: ['windows', 'android'],
    app: true,
    push: true,
    who: null,
    title: '읽었거나 처리했거나 오래된 항목은 푸시하지 않음',
    async run({ device, company }) {
      const { lead, dev, db } = company
      const { person, push } = await listener(device, company)
      await push.set({ preview: 'full' })
      const room = await direct(lead, person)
      const [read, old, last] = [token('이미 읽은 말'), token('오래된 말'), token('마지막 말')]
      const { seq } = await say(lead, room, read)
      await person.request('PUT', `/rooms/${room.id}/read`, { seq }, [200, 204])
      const work = { title: token('바로 끝낸 업무'), assigneeId: person.id }
      const task = await lead.post(`/teams/${dev.id}/tasks`, work)
      await lead.patch('/tasks/' + task.id, { status: 'done' }, task.etag)
      await say(lead, room, old)
      // As if the sending had been held up for more than the fifteen minutes.
      const late = await db((base) =>
        base.query(
          `UPDATE push_deliveries q SET expires_at=q.expires_at-interval '15 minutes' FROM notices n JOIN messages m
             ON m.tenant_id=n.tenant_id AND m.id=n.target_id
            WHERE n.tenant_id=q.tenant_id AND n.id=q.notice_id AND q.member_id=$1 AND m.body=$2`,
          [person.id, old],
        ),
      )
      assert.equal(late.rowCount, 1, '보내기로 되어 있던 푸시가 있다')
      await settle(company)
      assert.deepEqual(await device.notes(), [], '읽었거나 끝냈거나 오래된 것은 오지 않는다')
      await oneMore(device, company, last, () => say(lead, room, last), '다음 대화는 온다')
      assert.equal((await device.notes()).length, 1)
      await signOut(device)
    },
  },
  {
    ids: ['L20', 'L23'],
    on: ['windows', 'android'],
    app: true,
    push: true,
    who: null,
    title: '기기마다 한 번씩 오고, 끈 기기는 다시 로그인해도 꺼져 있음',
    async run({ device, company }) {
      const { lead, db } = company
      const { person, push } = await listener(device, company)
      await push.set({ preview: 'full' })
      const room = await direct(lead, person)
      // Another Windows PC of the same person, which only the server knows.
      const other = crypto.randomUUID()
      const path = `/notifications/devices/${other}`
      const { options } = await person.get(path)
      await person.request('PUT', path, { options, subscription: { platform: 'windows' } }, 200)
      const sentTo = (body) =>
        db(async (base) =>
          (
            await base.query(
              `SELECT q.device_id FROM push_deliveries q JOIN notices n ON n.tenant_id=q.tenant_id AND n.id=q.notice_id
               JOIN messages m ON m.tenant_id=n.tenant_id AND m.id=n.target_id WHERE q.member_id=$1 AND m.body=$2`,
              [person.id, body],
            )
          ).rows
            .map(({ device_id }) => device_id)
            .sort(),
        )
      const [both, one, still] = [token('두 기기'), token('한 기기'), token('꺼진 뒤')]
      await oneMore(device, company, both, () => say(lead, room, both), '이 기기에 온다')
      assert.deepEqual(await sentTo(both), [push.id, other].sort(), '기기마다 한 번씩 보낸다')
      const toggle = { role: 'switch', name: '이 기기 푸시 알림', within: dialog() }
      const settings = async () => {
        await menu(device, '개인 설정')
        await device.tap(button('알림', { within: dialog() }))
        await device.see(toggle)
      }
      await settings()
      await device.tap(toggle)
      await device.tap(button('저장', { within: dialog() }))
      await device.gone(dialog())
      await say(lead, room, one)
      await settle(company)
      await until(async () => (await sentTo(one)).length > 0, '다른 기기에는 보낸다')
      assert.deepEqual(await sentTo(one), [other], '끈 기기에는 보내지 않는다')
      assert.equal(await count(device, one), 0, '끈 기기에는 뜨지 않는다')
      await signOut(device)
      await signIn(device, person)
      await menu(device, '업무')
      await pause(3000)
      await say(lead, room, still)
      await settle(company)
      assert.deepEqual(await sentTo(still), [other], '다시 로그인해도 이 기기에는 보내지 않는다')
      assert.equal(await count(device, still), 0, '다시 로그인해도 꺼져 있다')
      // On again for the checks that come after.
      await settings()
      await device.tap(toggle)
      await device.tap(button('저장', { within: dialog() }))
      await device.gone(dialog())
      await signOut(device)
    },
  },
]
