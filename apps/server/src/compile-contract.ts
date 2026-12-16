import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parse } from 'yaml'

// Parse the same OpenAPI source for local, test and pilot servers before startup.
const source = readFileSync(resolve(__dirname, '../../../docs/architecture/openapi.yaml'), 'utf8')
writeFileSync(resolve(__dirname, 'openapi.json'), JSON.stringify(parse(source)))
// Package the raster wordmark for mail clients that block SVG or remote images.
copyFileSync(
  resolve(__dirname, '../../../packages/assets/src/wordmark-mail.png'),
  resolve(__dirname, 'wordmark-mail.png'),
)
