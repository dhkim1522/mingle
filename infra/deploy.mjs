import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export function deployment({ STAGING_HOOK, STAGING_ORIGIN, TARGET_SHA }) {
  let hook
  try {
    hook = new URL(STAGING_HOOK)
  } catch {
    throw Error('Missing or malformed staging hook')
  }
  if (hook.origin !== 'https://api.render.com' || hook.username || hook.password ||
      !/^\/deploy\/srv-[a-z0-9]+$/.test(hook.pathname) || !hook.searchParams.get('key') ||
      !/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(STAGING_ORIGIN) || !/^[a-f0-9]{40}$/.test(TARGET_SHA)) {
    throw Error('Invalid staging target')
  }
  hook.searchParams.set('ref', TARGET_SHA)
  return { hook, origin: STAGING_ORIGIN, sha: TARGET_SHA }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const {hook, origin, sha} = deployment(process.env)
  delete process.env.STAGING_HOOK
  const response = await fetch(hook, {method:'POST', redirect:'error', signal:AbortSignal.timeout(20000)})
    .catch(() => { throw Error('Staging deployment request failed') })
  if (!response.ok) throw Error('Render response ' + response.status)
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('smoke.mjs', import.meta.url)), origin, sha],
    {stdio:'inherit', timeout:720000})
  process.exitCode = run.status ?? 1
}
