import assert from 'node:assert/strict'

// Each of these lays fields out side by side. A field also counts the check box or button in its row.
const rows = '.msw-pair, .biz-pair, .when-pair, .biz-columns, .biz-table tr'
const parts = '.mg-field, .mg-pick-field, .mg-check, .mg-icon'

/** Where every field of a row sits, from the corner of that row. */
const measure = (tracked) =>
  tracked.evaluate((all) =>
    all.map(({ row, part }) => {
      const base = row.getBoundingClientRect()
      const box = part.getBoundingClientRect()
      return { x: box.x - base.x, y: box.y - base.y, width: box.width, height: box.height }
    }),
  )

// An error grows only below its own field. Fields that shared a line before it keep their place and size.
// Fields that wrapped to a lower line may move down together, but not sideways or apart.
export async function fieldsHold({ page, root, label, provoke, widths = [1440, 390], resize }) {
  const to = resize ?? ((width) => page.setViewportSize({ width, height: width < 800 ? 844 : 900 }))
  const tracked = await root.evaluateHandle(
    (el, [rows, parts]) =>
      [...el.querySelectorAll(rows)].flatMap((row, at) =>
        [...row.querySelectorAll(parts)]
          .filter((part) => part.getClientRects().length)
          .map((part) => ({
            row,
            part,
            at,
            name: part.getAttribute('aria-label') || part.id || part.className,
          })),
      ),
    [rows, parts],
  )
  const names = await tracked.evaluate((all) => all.map(({ at, name }) => ({ at, name })))
  assert.ok(names.length > 1, `${label}: 나란한 칸을 찾지 못했습니다`)
  const before = new Map()
  for (const width of widths) {
    await to(width)
    before.set(width, await measure(tracked))
  }
  await to(widths[0])
  await provoke()
  // Without an error beside another field the comparison would prove nothing.
  const beside = await root.evaluate(
    (el, rows) => [...el.querySelectorAll('.mg-field-error')].filter((x) => x.closest(rows)).length,
    rows,
  )
  assert.ok(beside > 0, `${label}: 나란한 칸에 오류가 뜨지 않았습니다`)
  assert.ok(
    await tracked.evaluate((all) => all.every(({ part }) => part.isConnected)),
    `${label}: 오류가 뜨면서 칸이 새로 그려졌습니다`,
  )
  for (const width of widths) {
    await to(width)
    const old = before.get(width)
    const now = await measure(tracked)
    names.forEach(({ at, name }, i) => {
      const line = names.findIndex((other, j) => other.at === at && Math.abs(old[j].y - old[i].y) < 1)
      const moved = {
        x: now[i].x - old[i].x,
        y: now[i].y - now[line].y - (old[i].y - old[line].y),
        width: now[i].width - old[i].width,
        height: now[i].height - old[i].height,
      }
      assert.ok(
        Object.values(moved).every((by) => Math.abs(by) < 1),
        `${label} ${width}px: 오류가 뜨자 ‘${name}’ 칸이 움직였습니다 ${JSON.stringify(moved)}`,
      )
    })
  }
  await to(widths[0])
  await tracked.dispose()
}
