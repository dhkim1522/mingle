import { expect } from '@playwright/test'

const updatedBy = { kind: 'member', membershipId: 'yun', displayName: '이윤서' }
const link = 'https://example.com/' + 'a'.repeat(170)
const later = (date, days) => new Date(Date.parse(date) + days * 864e5).toISOString().slice(0, 10)

// Every state of a save that lost the race. Only the answers change, so the sample data stays as it is.
export function editConflictLayout({ page, origin, dialog, click, width, inspect }) {
  let author
  const field = (label) => dialog.getByLabel(new RegExp('^\\s*' + label))

  async function state(id, { path, latest, open, edit, message, notes }) {
    const url = origin + '/v1' + path
    const answer = async (route) => {
      if (route.request().method() === 'PATCH')
        return route.fulfill({ status: 412, json: { status: 412, code: 'VERSION_CONFLICT' } })
      const item = await latest(route)
      return route.fulfill({ json: { ...item, version: item.version + 1, etag: '"next"' } })
    }
    await open()
    await edit()
    await page.route(url, answer)
    try {
      await click('저장', dialog)
      const notice = dialog.locator('.edit-notice')
      await expect(notice).toHaveText(message)
      await expect(dialog.locator('.edit-saved').filter({ visible: true })).toHaveText(notes)
      await inspect(id)
      for (const w of [1440, 390, 320]) {
        await width(w)
        // The notice stays readable above the fields that scroll under it.
        const readable = await notice.evaluate((node) => {
          const modal = node.closest('[role="dialog"]')
          modal.scrollTop = modal.scrollHeight
          const { left, top, width, height } = node.getBoundingClientRect()
          const front = document.elementFromPoint(left + width / 2, top + height / 2)
          const { backgroundColor } = getComputedStyle(node)
          return node.contains(front) && !/transparent|rgba\(.*, 0\)/.test(backgroundColor)
        })
        expect(readable, `${id} · ${w}px에서 안내가 가려지거나 뒤가 비칩니다`).toBe(true)
        await expect(notice).toBeInViewport({ ratio: 0.99 })
        await expect(dialog.getByRole('button', { name: '다시 저장' })).toBeInViewport({ ratio: 0.99 })
      }
    } finally {
      await page.unroute(url, answer)
    }
    await width(1440)
    await page.keyboard.press('Escape')
    await click('나가기')
    await expect(dialog).toHaveCount(0)
  }

  return {
    /** Starts on the team board. */
    async tasks() {
      const task = (theirs) => ({
        path: '/tasks/questions',
        open: () => click(/자주 묻는 질문/),
        edit: async () => {
          const due = field('마감일')
          await due.fill(later(await due.inputValue(), 3))
        },
        latest: async (route) => {
          const item = await (await route.fetch()).json()
          author = item.createdBy
          return { ...item, updatedBy, dueOn: later(item.dueOn, 1), ...theirs }
        },
      })
      const due = /^이윤서님이 저장한 값 · .*월 \d+일$/
      await state('task-conflict', {
        ...task(),
        message: '이윤서님이 먼저 수정했어요. 마감일을 확인해 주세요.',
        notes: [due],
      })
      const many = task({ title: link })
      await state('task-conflict-many', {
        ...many,
        edit: async () => {
          await many.edit()
          await field('업무 제목').fill('자주 묻는 질문 12월 업데이트')
        },
        message: '이윤서님이 먼저 수정했어요. 표시한 칸 2개를 확인해 주세요.',
        notes: ['이윤서님이 저장한 값 · ' + link, due],
      })
      await state('task-conflict-unknown', {
        ...task({ updatedBy: undefined }),
        message: '다른 사람이 먼저 수정했어요. 마감일을 확인해 주세요.',
        notes: [/^먼저 저장된 값 · .*월 \d+일$/],
      })
    },
    /** Runs after `tasks`, on the company calendar. The sample has no company event, so the list answers with one. */
    async audience() {
      const today = await page.evaluate(() => new Date().toISOString().slice(0, 10))
      const event = {
        id: 'conflict-sample',
        version: 1,
        etag: '"first"',
        kind: 'company',
        createdBy: author,
        editable: true,
        title: '신제품 발표 준비',
        startsAt: today + 'T05:00:00.000Z',
        endsAt: today + 'T06:30:00.000Z',
        allDay: false,
        location: '본관 3층 회의실',
        audienceTeamIds: ['design'],
        attendeeIds: [],
        timeZone: 'Asia/Seoul',
      }
      const refresh = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      const chip = page.locator('.msw-grid .mg-schedule-item').filter({ hasText: event.title })
      const list = origin + '/v1/company/calendar?*'
      const listed = async (route) => {
        const { items } = await (await route.fetch()).json()
        await route.fulfill({ json: { items: [...items, { type: 'company', event }] } })
      }
      await page.route(list, listed)
      try {
        await refresh()
        await state('event-audience-changed', {
          path: '/company/events/' + event.id,
          open: () => chip.first().click(),
          edit: () => field('장소').fill('본관 2층 회의실'),
          latest: () => ({ ...event, updatedBy, audienceTeamIds: ['design', 'product'] }),
          message: '이윤서님이 공개 대상을 수정했어요. 확인한 뒤 다시 저장해 주세요.',
          notes: ['바꾸기 전 값 · 디자인팀'],
        })
      } finally {
        await page.unroute(list, listed)
      }
      await refresh()
      await expect(chip).toHaveCount(0)
    },
  }
}
