import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const here = new URL('./', import.meta.url)
// The Windows app shows the same connection screen, which also holds the server address.
const screen = new URL('../../packages/assets/app/', here)
const page = readFileSync(new URL('index.html', screen), 'utf8')
const [, staging] = page.match(/data-server="([^"]+)"/)
export const { version } = JSON.parse(readFileSync(new URL('package.json', here), 'utf8'))

/** The only server the app opens. The login cookie needs HTTPS, on this computer too. */
export function serverOrigin(value = staging) {
  const url = new URL(value)
  if (url.origin !== value || url.protocol !== 'https:')
    throw Error('MINGLE_APP_SERVER는 경로가 없는 https 주소여야 합니다.')
  return url.origin
}
export const server = serverOrigin(process.env.MINGLE_APP_SERVER || undefined)

// Run before every sync.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Xcode keeps its own copy of the version.
  const project = readFileSync(new URL('ios/App/App.xcodeproj/project.pbxproj', here), 'utf8')
  if (!project.includes(`MARKETING_VERSION = ${version};`))
    throw Error('project.pbxproj의 MARKETING_VERSION을 package.json 버전과 맞추세요.')
  const www = new URL('www/', here)
  rmSync(www, { recursive: true, force: true })
  cpSync(screen, www, { recursive: true })
  writeFileSync(new URL('index.html', www), page.replace(staging, server))
}
