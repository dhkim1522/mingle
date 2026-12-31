import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { local, pilot } from './config'
import { type Access, ApiFailure, fail } from './core'
import { type StorageTarget, storageTarget } from './storage-target'

const keyFor = (tenant: string, id: string) => {
  if (![tenant, id].every((key) => /^[\w-]+$/.test(key))) fail(404, 'NOT_FOUND')
  return 'assets/' + tenant + '/' + id
}
function target(): StorageTarget {
  try {
    return storageTarget(process.env)
  } catch (error) {
    console.error('File storage settings:', error instanceof Error ? error.message : 'invalid')
    return fail(503, 'STORAGE')
  }
}
async function storage(method: 'GET' | 'PUT' | 'DELETE', key: string, data?: Buffer) {
  const { url, signer } = target()
  const res = await signer.fetch(`${url}/${key}`, {
    method,
    body: data as Uint8Array<ArrayBuffer> | undefined,
    headers: data ? { 'Content-Type': 'application/octet-stream' } : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  })
  if (!res.ok && !(method === 'DELETE' && res.status === 404))
    throw Object.assign(new ApiFailure(503, 'STORAGE'), { statusCode: res.status })
  return Buffer.from(await res.arrayBuffer())
}
async function putObject(tenant: string, id: string, bytes: Buffer) {
  const key = keyFor(tenant, id)
  if (pilot) {
    await storage('PUT', key, bytes)
    return
  }
  await mkdir(resolve(local, 'assets', tenant), { recursive: true, mode: 0o700 })
  await writeFile(resolve(local, key), bytes, { flag: 'wx', mode: 0o600 })
}
/** Stores a file from within a prepare() job. The attempt that records it sets `keeps`. */
export async function storeObject(ctx: Access, id: string, bytes: Buffer) {
  const { tenant } = ctx
  // Noted first: a request that ran out of time may have stored it all the same.
  ctx.stored?.push({ tenant, id })
  await putObject(tenant, id, bytes)
  return id
}
export function getObject(tenant: string, id: string) {
  const key = keyFor(tenant, id)
  return pilot ? storage('GET', key) : readFile(resolve(local, key))
}
export async function removeObject(tenant: string, id: string) {
  const key = keyFor(tenant, id)
  if (pilot) await storage('DELETE', key)
  else
    await unlink(resolve(local, key)).catch((err) => {
      if (err.code !== 'ENOENT') throw err
    })
}
