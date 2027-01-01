import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import Ajv from 'ajv/dist/2020'
import addFormats from 'ajv-formats'
import type { Schema } from '@mingle/contracts'
import type { Request } from 'express'
import { root } from './config'
import { fail, type Reply } from './core'

interface Definition {
  $ref?: string
  type?: string
}
interface Parameter extends Definition {
  name: string
  in: string
  required: boolean
  schema: Definition
}
interface Payload extends Definition {
  content?: { 'application/json'?: { schema: Definition }; 'multipart/form-data'?: unknown }
}
interface Operation {
  operationId: string
  'x-access': string
  'x-hr-permission'?: NonNullable<Schema['Roles']['hrPermissions']>[number]
  parameters?: Parameter[]
  requestBody?: Payload
  responses: Record<string, Payload>
}
interface Contract {
  paths: Record<string, Record<string, Operation>>
  components: {
    schemas: Record<string, Definition>
    responses: Record<string, Payload>
    parameters: Record<string, Parameter>
  }
}
const spec: Contract = JSON.parse(readFileSync(resolve(root, 'dist/openapi.json'), 'utf8'))
const ajv = new Ajv({ strict: false, ownProperties: true, validateFormats: true })
addFormats(ajv)
ajv.addFormat('password', true)
/** The same rule as `format: email` in the contract. */
export const isEmail = ajv.compile<string>({ type: 'string', format: 'email', maxLength: 254 })
ajv.addSchema({ components: { schemas: spec.components.schemas } }, 'urn:mingle:contract')
function validator(schema: Definition) {
  const check = schema.$ref ? ajv.getSchema('urn:mingle:contract' + schema.$ref) : ajv.compile(schema)
  if (!check) throw Error('Schema not found')
  return check
}
function payload(ref?: Payload) {
  const contents = ref?.$ref ? spec.components.responses[ref.$ref.split('/').pop() ?? ''] : ref
  const schema = contents?.content?.['application/json']?.schema
  return schema ? validator(schema) : null
}
const routes = Object.entries(spec.paths).flatMap(([pattern, methods]) =>
  Object.entries(methods).map(([method, def]) => {
    const params = (def.parameters ?? []).map((p) => {
      const param = p.$ref ? spec.components.parameters[p.$ref.split('/').pop() ?? ''] : p
      return { ...param, validate: validator(param.schema) }
    })
    return {
      method: method.toUpperCase(),
      pattern: new RegExp('^/v1' + pattern.replace(/\{(\w+)\}/g, '(?<$1>[^/]+)') + '$'),
      params,
      def,
    }
  }),
)
const operations = routes.map(({ def }) => def)
/** What an officer with only some of the HR work needs for an operation. */
export const hrPermissions = new Map(operations.map((def) => [def.operationId, def['x-hr-permission']]))
/** Their body carries a file, read and checked before the contract sees the request. */
export const fileOperations = new Set(
  operations.filter((def) => def.requestBody?.content?.['multipart/form-data']).map((def) => def.operationId),
)
export function route(req: Request) {
  const found =
    routes.find((r) => r.method === req.method && r.pattern.test(req.path)) ?? fail(404, 'NOT_FOUND')
  const { def } = found
  const params = found.pattern.exec(req.path)?.groups ?? {}
  const query: Record<string, string> = {}
  for (const [key, value] of Object.entries(req.query)) {
    if (typeof value !== 'string' || !found.params.some((p) => p.in === 'query' && p.name === key))
      fail(400, 'BAD_REQUEST')
    query[key] = value
  }
  for (const p of found.params) {
    const value = p.in === 'header' ? req.get(p.name) : p.in === 'path' ? params[p.name] : query[p.name]
    if (value === undefined) {
      if (p.required) {
        if (p.name === 'If-Match') fail(428, 'PRECONDITION_REQUIRED')
        if (p.name === 'X-Tenant-Session') continue // Rejected and audited against the authenticated session.
        fail(400, 'BAD_REQUEST')
      }
      continue
    }
    if (p.schema.type === 'integer' && !/^\d+$/.test(value)) fail(400, 'BAD_REQUEST')
    if (!p.validate(p.schema.type === 'integer' ? Number(value) : value)) fail(400, 'BAD_REQUEST')
  }
  const validate = payload(def.requestBody)
  if (!fileOperations.has(def.operationId)) {
    if (def.requestBody && !req.is('application/json')) fail(415, 'UNSUPPORTED_MEDIA')
    if (validate ? !validate(req.body) : def.requestBody || req.body !== undefined) fail(422, 'INVALID_INPUT')
  }
  const op = def.operationId
  const surface: 'platform' | 'app' =
    req.path.startsWith('/v1/platform/') || (op === 'getCsrf' && query.surface === 'platform')
      ? 'platform'
      : 'app'
  return {
    op,
    params,
    query,
    access: def['x-access'],
    surface,
    body: req.body,
    match: req.get('If-Match'),
    assertResult(reply: Reply) {
      const expected = def.responses[reply.status]
      const check = payload(expected)
      if (!expected || (check ? !check(JSON.parse(JSON.stringify(reply.body))) : reply.body !== undefined)) {
        console.error('Invalid response', op, check?.errors?.[0]?.instancePath, check?.errors?.[0]?.keyword)
        fail(503, 'INVALID_RESULT')
      }
    },
  }
}
