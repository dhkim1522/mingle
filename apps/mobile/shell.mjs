import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const here = new URL('./', import.meta.url)
export const { version } = JSON.parse(readFileSync(new URL('package.json', here), 'utf8'))

/** The only server the app opens. The login cookie needs HTTPS, on this computer too. */
export function serverOrigin(value = 'https://mingle-staging-probe.onrender.com') {
  const url = new URL(value)
  if (url.origin !== value || url.protocol !== 'https:')
    throw Error('MINGLE_APP_SERVER는 경로가 없는 https 주소여야 합니다.')
  return url.origin
}
export const server = serverOrigin(process.env.MINGLE_APP_SERVER || undefined)

// Run before every sync. The connection failure page needs the address to try again.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const page = readFileSync(new URL('offline.html', here), 'utf8')
  if (!page.includes('__MINGLE_SERVER__')) throw Error('offline.html에 서버 주소 자리가 없습니다.')
  // Xcode keeps its own copy of the version.
  const project = readFileSync(new URL('ios/App/App.xcodeproj/project.pbxproj', here), 'utf8')
  if (!project.includes(`MARKETING_VERSION = ${version};`))
    throw Error('project.pbxproj의 MARKETING_VERSION을 package.json 버전과 맞추세요.')
  // iPhone refuses to start unless the start path `/app` also exists in the app's own files.
  mkdirSync(new URL('www/app/', here), { recursive: true })
  writeFileSync(new URL('www/index.html', here), page.replace('__MINGLE_SERVER__', server))
}
