import assert from 'node:assert/strict'
import { seoulDay } from '../product/home.mjs'
import {
  button,
  dialog,
  menu,
  message,
  openRoom,
  signIn,
  signOut,
  token,
  until,
  write,
} from './scenarios.mjs'

/** Every leave takes a day of its own, whichever device asks for it. */
let taken = 0
const say = (from, room, body) =>
  from.post(`/rooms/${room.id}/messages`, { clientMessageId: crypto.randomUUID(), body, attachmentIds: [] })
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
      // The address book asks once more, also for somebody with whom there is a conversation already.
      await device.tap(button('1:1 대화 시작', { within: dialog('새 대화') }))
      await device.see(message(text))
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
    async run({ device, me, company: { lead } }) {
      const { folder, name, change } = await shared(lead, me)
      await menu(device, '드라이브')
      await device.tap(button('공유 폴더'))
      await device.tap(button(undefined, { has: name, within: { role: 'main' } }))
      await device.see(row('안내.txt'))
      assert.equal(await canUpload(me, folder.id), false, '보기 권한으로는 올리지 못한다')
      await change([{ kind: 'member', id: me.id, role: 'edit' }])
      assert.equal(await canUpload(me, folder.id), true, '편집 권한으로는 올린다')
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
    // A day has one clock-in, so each device has somebody of its own.
    who: (key) => ({ android: 'designer', windows: 'lead' })[key] ?? 'member',
    title: '연결이 끊긴 채 누른 출근과 두 화면의 같은 시각',
    async run({ device, me, company: { hr } }) {
      const count = async () =>
        (await me.get(`/me/shifts?from=${seoulDay(-1)}&to=${seoulDay(1)}`)).items.length
      const before = await count()
      await menu(device, '홈')
      await device.see(button('출근하기'))
      await device.offline(true)
      await device.tap(button('출근하기'))
      await until(async () => !(await device.visible(button('출근하기'))), '누른 것이 화면에 남는다')
      await device.offline(false)
      // Nothing was recorded, and the screen says so and offers to try again.
      // The screen first looks whether it was recorded after all, and then offers to try again. Once each: the
      // button to clock out comes up in the same place.
      const recorded = async () => Boolean((await me.get('/me/shifts/current')).active)
      const [check, again] = [button('다시 확인'), button('다시 기록')]
      await until(
        async () => (await device.visible(check)) || (await device.visible(again)),
        '다시 할 수 있다',
      )
      if (await device.visible(check)) await device.tap(check)
      await device.tap(again)
      await until(recorded, '다시 연결되면 출근이 기록된다')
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
    },
  },
  {
    ids: ['M01', 'M02'],
    title: '다크 화면 저장과 취소',
    async run({ device, me }) {
      const mode = () => device.run(() => document.documentElement.dataset.mode)
      const settings = async () => {
        await menu(device, '개인 설정')
        await device.see(dialog('개인 설정'))
      }
      await settings()
      await device.tap(button(/다크/, { within: dialog() }))
      await device.tap(button('취소', { within: dialog() }))
      await until(async () => (await mode()) === 'light', '취소하면 원래대로다')
      await settings()
      await device.tap(button(/다크/, { within: dialog() }))
      await device.tap(button('저장', { within: dialog() }))
      await until(async () => (await mode()) === 'dark', '저장하면 어두워진다')
      await signOut(device)
      await signIn(device, me)
      await until(async () => (await mode()) === 'dark', '다시 로그인해도 그대로다')
      await settings()
      await device.tap(button(/라이트/, { within: dialog() }))
      await device.tap(button('저장', { within: dialog() }))
      await until(async () => (await mode()) === 'light', '되돌린다')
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
      await me.login(me.email, me.password, admin.tenantId)
      await signIn(device, me)
    },
  },
  {
    ids: ['R01', 'R02', 'R06'],
    title: '다른 회사의 자료와 사람을 볼 수 없음',
    async run({ device, me, company: { lead, stranger, dev } }) {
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
      const people = (await me.get('/members?limit=100')).items.map(({ id }) => id)
      assert.ok(!people.includes(stranger.id ?? stranger.actor?.id))
      await menu(device, '주소록')
      await device.see(button(undefined, { has: lead.name, within: { role: 'main' } }))
      assert.ok(
        !(await device.run((words) => document.body.innerText.includes(words), stranger.actor.displayName)),
      )
    },
  },
]
