import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parse } from 'yaml'

// Parse the same OpenAPI source for local, test and pilot servers before startup.
const source = readFileSync(resolve(__dirname, '../../../docs/architecture/openapi.yaml'), 'utf8')
writeFileSync(resolve(__dirname, 'openapi.json'), JSON.stringify(parse(source)))
