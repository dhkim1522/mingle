import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
export const root = resolve(__dirname, '..')
export const test = process.env.MINGLE_INSTANCE === 'test'
export const port = test ? 49850 : 49840
export const host = '127.0.0.1'
export const origin = `http://${host}:${port}`
export const local = resolve(root, '.local', test ? 'test' : 'dev')
export const pgConfig = {
  host,
  port: port + 1,
  database: 'mingle',
  connectionTimeoutMillis: 4000,
  statement_timeout: 12000,
}
export function appSecrets(): { password: string; signing: string } {
  return JSON.parse(readFileSync(resolve(local, 'runtime.json'), 'utf8'))
}
