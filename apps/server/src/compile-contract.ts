import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parse } from 'yaml'

// Parse the same OpenAPI source for local, test and pilot servers before startup.
const source = readFileSync(resolve(__dirname, '../../../docs/architecture/openapi.yaml'), 'utf8')
const contract: { paths: Record<string, Record<string, Record<string, unknown>>> } = parse(source)
// An HR operation that does not say which part of the work it is would open to the wrong officers.
for (const [path, methods] of Object.entries(contract.paths))
  for (const [method, operation] of Object.entries(methods))
    if (
      path.startsWith('/hr/') !==
      ['records', 'leave', 'attendance'].includes(String(operation['x-hr-permission']))
    )
      throw Error(`x-hr-permission · ${method} ${path}`)
writeFileSync(resolve(__dirname, 'openapi.json'), JSON.stringify(contract))
// Package the raster wordmark for mail clients that block SVG or remote images.
copyFileSync(
  resolve(__dirname, '../../../packages/assets/src/wordmark-mail.png'),
  resolve(__dirname, 'wordmark-mail.png'),
)
