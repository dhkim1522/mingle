import assert from 'node:assert/strict'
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
]
