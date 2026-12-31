import assert from 'node:assert/strict'
import { api } from './access.mjs'
import { fixture } from './managed-login.mjs'

const screens = [
  '/me',
  '/rooms',
  '/teams',
  '/notifications',
  '/members?limit=100',
  '/groups',
  '/approvals?box=mine',
  '/me/leave-balances',
  '/me/shifts/current',
  '/me/shift-corrections',
  '/me/home',
  '/me/shift-gaps',
  '/drive/items',
  '/drive/usage',
]
// Somebody's save holds the company for as long as it takes. Colleagues go on looking at everything meanwhile.
export async function readsGoOn(origin, keys) {
  const min = api(origin)
  await min.login('min', keys.min, 'sand')
  const { items: members } = await min.get('/members?limit=100')
  const yun = members.find(({ displayName }) => displayName === '윤슬') ?? members.at(-1)
  const room = await min.post('/rooms', { kind: 'direct', otherMemberIds: [yun.id] })
  const { items: teams } = await min.get('/teams')
  const paths = [
    ...screens,
    `/rooms/${room.id}/messages`,
    `/rooms/${room.id}/notices`,
    `/teams/${teams[0].id}/projects`,
    `/teams/${teams[0].id}/tasks`,
  ]
  // What is due is written down by the first look, which has to take its turn. Get that over with.
  for (const path of paths) await min.get(path)
  await fixture(origin, async (db) => {
    await db.query("BEGIN; SELECT 1 FROM tenants WHERE id='sand' FOR UPDATE")
    try {
      for (const path of paths) {
        const from = performance.now()
        await min.get(path)
        const ms = performance.now() - from
        assert.ok(ms < 1500, `${path} waited ${Math.round(ms)}ms for a save`)
      }
    } finally {
      await db.query('ROLLBACK')
    }
  })
}
