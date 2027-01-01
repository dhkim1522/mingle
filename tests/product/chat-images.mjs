import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { loginPage } from './managed-login.mjs'

// 보낸 이미지는 그림으로, 다른 파일은 파일로 보인다. 원본은 열 때마다 서버가 권한을 확인한다.
export async function chatImages(browser, origin, keys) {
  const min = api(origin)
  await min.login('min', keys.min, 'sand')
  const people = (await min.get('/members')).items
  const idOf = (name) => people.find((m) => m.displayName === name).id
  const name = '이미지 확인 ' + randomUUID().slice(0, 6)
  await min.post('/rooms', {
    kind: 'group',
    name,
    otherMemberIds: [idOf('이윤서'), idOf('박솔')],
  })
  const contexts = await Promise.all([
    browser.newContext({ viewport: { width: 1440, height: 900 } }),
    browser.newContext({ viewport: { width: 390, height: 844 } }),
  ])
  const errors = []
  try {
    const open = async (context, alias) => {
      const page = await context.newPage()
      page.setDefaultTimeout(10000)
      page.on('pageerror', (error) => errors.push(error.message))
      await loginPage(page, origin, keys, alias)
      await page.getByRole('button', { name: '대화', exact: true }).click()
      await page.getByRole('button', { name: new RegExp(name) }).click()
      await expect(page.getByLabel('메시지 보내기')).toBeEnabled()
      return page
    }
    const [pc, phone] = await Promise.all([open(contexts[0], 'min'), open(contexts[1], 'yun')])
    const png = async (width, height, color, type = 'image/png') =>
      Buffer.from(
        await pc.evaluate(
          ([w, h, fill, mime]) => {
            const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h })
            const ctx = canvas.getContext('2d')
            ctx.fillStyle = fill
            ctx.fillRect(0, 0, w, h)
            return canvas.toDataURL(mime).split(',')[1]
          },
          [width, height, color, type],
        ),
        'base64',
      )
    const send = async (files, text = '') => {
      const picker = pc.getByLabel('파일 첨부', { exact: true })
      for (const [file, buffer] of files) {
        await picker.setInputFiles({
          name: file,
          mimeType: file.endsWith('.png') ? 'image/png' : file.endsWith('.jpg') ? 'image/jpeg' : 'text/plain',
          buffer,
        })
        await expect(pc.getByRole('button', { name: file + ' 제거' })).toBeVisible()
      }
      if (text) await pc.getByLabel('메시지 보내기').fill(text)
      await pc.getByRole('button', { name: '메시지 전송', exact: true }).click()
    }
    const picture = (page, file) => page.getByRole('button', { name: file + ' 크게 보기' })
    const drawn = (page, file) =>
      expect
        .poll(() =>
          picture(page, file)
            .locator('img')
            .evaluate((img) => img.complete && img.naturalWidth)
            .catch(() => 0),
        )
        .toBeGreaterThan(0)
    // 보내는 중인 메시지가 보낸 메시지로 바뀌는 순간에는 잡은 요소가 없어질 수 있어 다시 잰다.
    const boxOf = async (page, file) => {
      let box = null
      await expect
        .poll(async () => {
          box = await picture(page, file).boundingBox()
          return box !== null
        })
        .toBe(true)
      return box
    }
    const atBottom = (page) =>
      expect
        .poll(() =>
          page.locator('.msw-history').evaluate((box) => box.scrollHeight - box.clientHeight - box.scrollTop),
        )
        .toBeLessThanOrEqual(24)

    // 한 장: ‘첨부파일 1개’ 말풍선 없이 비율을 지킨 그림만 보이고, 아래쪽을 보던 위치도 유지한다.
    await send([['넓은 화면.png', await png(1200, 750, '#336699')]])
    for (const [page, width] of [
      [pc, 320],
      [phone, 240],
    ]) {
      await drawn(page, '넓은 화면.png')
      const box = await boxOf(page, '넓은 화면.png')
      assert.ok(Math.abs(box.width - width) <= 1, `그림 폭 ${box.width}`)
      assert.ok(Math.abs(box.height - width / 1.6) <= 1, `그림 높이 ${box.height}`)
      await expect(page.locator('.msw-history').getByText('첨부파일 1개')).toHaveCount(0)
      await atBottom(page)
    }

    // 여러 장과 글, 문서를 함께: 그림은 한 묶음, 문서는 파일로 남는다.
    const text = '화면 세 장이에요 ' + randomUUID().slice(0, 6)
    await send(
      [
        ['첫째.png', await png(1000, 700, '#993333')],
        ['둘째.jpg', await png(600, 900, '#339933', 'image/jpeg')],
        ['셋째.png', await png(700, 700, '#333399')],
        ['설명.txt', Buffer.from('가상 설명')],
      ],
      text,
    )
    for (const page of [pc, phone]) {
      const album = page.getByRole('article').filter({ hasText: text })
      await expect(album.locator('.mg-images .mg-image')).toHaveCount(3)
      for (const file of ['첫째.png', '둘째.jpg', '셋째.png']) await drawn(page, file)
      await expect(page.getByRole('button', { name: /설명\.txt/ })).toBeVisible()
      const [one, two, three] = await Promise.all(
        ['첫째.png', '둘째.jpg', '셋째.png'].map((file) => boxOf(page, file)),
      )
      assert.ok(one.width > two.width * 1.9 && Math.abs(two.y - three.y) <= 1, '묶음 배치가 다릅니다')
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        '가로로 넘칩니다',
      )
      await atBottom(page)
    }

    // 크게 보기: 화살표로 넘기고, 원본을 내려받고, Esc로 보던 그림에 돌아온다.
    await picture(pc, '첫째.png').click()
    const viewer = pc.getByRole('dialog')
    await expect(viewer).toContainText('1 / 3')
    await pc.keyboard.press('ArrowRight')
    await expect(viewer).toContainText('2 / 3')
    await expect(viewer.getByRole('heading', { name: '둘째.jpg' })).toBeVisible()
    await pc.keyboard.press('ArrowLeft')
    await pc.keyboard.press('ArrowLeft')
    await expect(viewer).toContainText('3 / 3')
    await expect(viewer.getByRole('button', { name: '내려받기' })).toBeEnabled()
    const [saved] = await Promise.all([
      pc.waitForEvent('download'),
      viewer.getByRole('button', { name: '내려받기' }).click(),
    ])
    assert.equal(saved.suggestedFilename(), '셋째.png')
    await pc.keyboard.press('Escape')
    await expect(viewer).toHaveCount(0)
    await expect(picture(pc, '첫째.png')).toBeFocused()

    // 불러오지 못하면 그 자리에서 다시 시도한다.
    const content = '**/v1/attachments/*/content'
    await phone.route(content, (route) => route.abort('connectionreset'))
    await send([['끊긴 화면.png', await png(800, 500, '#666666')]])
    await expect(phone.getByText('이미지를 불러오지 못했어요')).toBeVisible()
    await phone.unroute(content)
    await phone.getByRole('button', { name: '끊긴 화면.png 다시 시도' }).click()
    await drawn(phone, '끊긴 화면.png')

    // 이름만 이미지이거나 화소가 지나치게 많은 파일은 그리지 않고 다른 파일처럼 내려받는다.
    const huge = await png(8, 8, '#333333')
    huge.writeUInt32BE(60000, 16)
    huge.writeUInt32BE(60000, 20)
    await send([
      ['이름만 그림.png', Buffer.from('그림이 아닌 가상 자료')],
      ['너무 큰 그림.png', huge],
      ['이름을 바꾼 큰 그림.jpg', huge],
    ])
    for (const page of [pc, phone]) {
      for (const file of ['이름만 그림.png', '너무 큰 그림.png', '이름을 바꾼 큰 그림.jpg']) {
        await expect(page.locator('.mf-files').getByRole('button', { name: file })).toBeVisible()
        await expect(picture(page, file)).toHaveCount(0)
      }
      await expect(page.getByText('이미지를 불러오지 못했어요')).toHaveCount(0)
      await atBottom(page)
    }
    const [plain] = await Promise.all([
      phone.waitForEvent('download'),
      phone.locator('.mf-files').getByRole('button', { name: '이름만 그림.png' }).click(),
    ])
    assert.equal(plain.suggestedFilename(), '이름만 그림.png')

    // 글 없이 보낸 파일은 말풍선 없이 카드만 보이고, 긴 이름은 PC 두 줄, 휴대폰 세 줄까지 보인다.
    const plan = '2027년 상반기 제품 로드맵과 예산 배분 계획 검토용 최종본_v3.2.pdf'
    await send([[plan, Buffer.from('가상 계획')]])
    for (const [page, lines] of [
      [pc, 2],
      [phone, 3],
    ]) {
      const card = page.getByRole('article').filter({ hasText: plan })
      const label = card.locator('.mf-files b')
      await expect(label).toHaveText(plan)
      await expect(card.locator('.mg-bubble-body')).toHaveCount(0)
      await expect(card.locator('.mf-files small')).toHaveText('1KB')
      // 보내는 중인 메시지가 보낸 메시지로 바뀌면 재던 요소가 없어진다.
      let shown
      await expect
        .poll(async () => {
          shown = await label.evaluate((node) => ({
            cut: node.scrollHeight > node.clientHeight + 1,
            lines: Math.round(node.clientHeight / Number.parseFloat(getComputedStyle(node).lineHeight)),
          }))
          return shown.lines
        })
        .toBeGreaterThan(0)
      assert.ok(!shown.cut && shown.lines > 1 && shown.lines <= lines, `파일 이름 ${JSON.stringify(shown)}`)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    }

    // 여러 파일을 한 번에 고르면 순서대로 붙고, 다섯 개를 넘긴 파일은 이유와 함께 남는다.
    await pc.getByLabel('파일 첨부', { exact: true }).setInputFiles(
      [1, 2, 3, 4, 5, 6].map((n) => ({
        name: `묶음 ${n}.txt`,
        mimeType: 'text/plain',
        buffer: Buffer.from('가상 자료'),
      })),
    )
    await expect(pc.getByText('5개까지 첨부할 수 있어요')).toHaveCount(1)
    await expect(pc.getByRole('button', { name: '첨부 한도 5개' })).toBeDisabled()
    for (const n of [1, 2, 3, 4, 5])
      await expect(pc.getByRole('button', { name: `묶음 ${n}.txt 제거` })).toBeVisible()
    await pc.getByRole('button', { name: '메시지 전송', exact: true }).click()
    const bundle = phone.getByRole('article').filter({ hasText: '묶음 1.txt' })
    await expect(bundle.locator('.mf-files b')).toHaveText([1, 2, 3, 4, 5].map((n) => `묶음 ${n}.txt`))

    // 글에 적힌 주소는 새 창에서 열고, 다른 곳으로 가는 눈속임 주소는 글자로 둔다.
    const address = 'https://a.example.com/' + randomUUID().slice(0, 6)
    await pc.getByLabel('메시지 보내기').fill(address + '을 봐 주세요 https://naver.com@evil.example')
    await pc.getByRole('button', { name: '메시지 전송', exact: true }).click()
    for (const page of [pc, phone]) {
      const links = page.getByRole('article').filter({ hasText: address }).getByRole('link')
      await expect(links).toHaveText([address])
      assert.deepEqual(await links.evaluate((link) => [link.getAttribute('href'), link.target, link.rel]), [
        address,
        '_blank',
        'noopener noreferrer',
      ])
    }

    // 글 없이 보낸 이미지를 고치면 자동 문구가 아니라 빈 칸에서 글을 덧붙인다.
    const own = pc
      .getByRole('article')
      .filter({ has: pc.getByRole('button', { name: '끊긴 화면.png 크게 보기' }) })
    await own.hover()
    await own.getByRole('button', { name: '메시지 메뉴' }).click()
    // ‘첨부파일 1개’는 쓴 글이 아니므로 공지나 업무 제목으로 옮기지 않는다.
    await expect(pc.getByRole('menuitem', { name: '메시지 수정' })).toBeVisible()
    await expect(pc.getByRole('menuitem', { name: '공지로 등록' })).toHaveCount(0)
    await pc.getByRole('menuitem', { name: '업무 만들기' }).click()
    await expect(pc.getByRole('dialog').getByLabel('업무 제목')).toHaveValue('')
    await pc.keyboard.press('Escape')
    await expect(pc.getByRole('dialog')).toHaveCount(0)
    await own.hover()
    await own.getByRole('button', { name: '메시지 메뉴' }).click()
    await pc.getByRole('menuitem', { name: '메시지 수정' }).click()
    const field = pc.getByLabel('수정할 내용')
    await expect(field).toHaveValue('')
    await expect(pc.locator('.msw-answer')).toContainText('첨부파일 1개')
    await field.fill('덧붙인 설명')
    await pc.getByRole('button', { name: '저장', exact: true }).click()
    await expect(own.locator('.mg-bubble-body')).toHaveText('덧붙인 설명')
    await expect(own.locator('.mg-image')).toHaveCount(1)

    // 메시지를 고치면서 위쪽을 보는 동안 그림이 늦게 떠도 수정 중인 메시지로 끌려가지 않는다.
    let release
    const held = new Promise((resolve) => (release = resolve))
    await pc.route(content, async (route) => {
      await held
      await route.continue()
    })
    await pc.reload()
    await pc.getByRole('button', { name: '대화', exact: true }).click()
    await pc.getByRole('button', { name: new RegExp(name) }).click()
    const last = pc.getByRole('article').filter({ hasText: '덧붙인 설명' })
    await last.hover()
    await last.getByRole('button', { name: '메시지 메뉴' }).click()
    await pc.getByRole('menuitem', { name: '메시지 수정' }).click()
    await expect(field).toBeFocused()
    const history = pc.locator('.msw-history')
    const hidden = () =>
      history.evaluate(
        (box) =>
          box.querySelector('[data-editing="true"]').getBoundingClientRect().bottom -
          box.getBoundingClientRect().bottom,
      )
    // 첨부 정보를 모두 받아 그림 자리가 잡혀야 대화가 길어지고, 아래쪽 그림도 불러오기 시작한다.
    for (const file of ['넓은 화면.png', '첫째.png', '둘째.jpg', '셋째.png'])
      await expect(picture(pc, file)).toBeAttached()
    // 수정을 시작하면 두 프레임 뒤에 그 메시지를 한 번 화면에 맞춘다. 그다음에 위로 올린다.
    await pc.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))),
        ),
    )
    // 스크롤 이벤트는 한 프레임 늦게 온다. 그림이 그보다 먼저 떠도 방금 올린 자리를 지켜야 한다.
    await pc.evaluate(() => {
      window.lateScroll = (event) => event.stopImmediatePropagation()
      window.addEventListener('scroll', window.lateScroll, true)
    })
    await history.evaluate((box) => (box.scrollTop = 0))
    assert.ok((await hidden()) > 50, '수정 중인 메시지가 화면 밖에 있어야 합니다')
    release()
    for (const file of ['넓은 화면.png', '첫째.png', '둘째.jpg', '셋째.png']) await drawn(pc, file)
    assert.equal(await history.evaluate((box) => box.scrollTop), 0)
    await pc.evaluate(() => window.removeEventListener('scroll', window.lateScroll, true))
    await pc.unroute(content)

    // 서버가 원본을 거부하면 기억해 둔 축소 그림도 보여 주지 않는다. 거부 조건은 boundaries.mjs에서 확인한다.
    await phone.route(content, (route) => route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } }))
    await picture(phone, '끊긴 화면.png').click()
    await expect(phone.getByRole('dialog').getByRole('alert')).toContainText('열람할 수 없어요')
    await expect(phone.getByRole('dialog').locator('img')).toHaveCount(0)
    await phone.getByRole('dialog').getByRole('button', { name: '닫기' }).click()
    assert.deepEqual(errors, [])
  } finally {
    await Promise.all(contexts.map((context) => context.close()))
  }
}
