import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { catalogPath, changedScreens, checkUIEvidence, isProductUI } from './ui-evidence.mjs'

const { pull_request: pr } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'))
const base = pr.base.sha
assert.match(base, /^[0-9a-f]{40}$/)
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' })
const paths = git('diff', '--name-only', '--no-renames', '-z', base, 'HEAD').split('\0')
const changed = paths.some(isProductUI)
  ? changedScreens(paths, git('show', base + ':' + catalogPath), readFileSync(catalogPath, 'utf8'))
  : undefined
checkUIEvidence(paths, pr.body, changed)
console.log('PASS PR screen evidence')
