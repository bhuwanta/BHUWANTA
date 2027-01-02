import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

const load = (file, mocks = {}) => {
  const exports = {}
  const { outputText } = ts.transpileModule(readFileSync(new URL('../' + file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
  new Function('require', 'exports', outputText)((id) => mocks[id], exports)
  return exports
}
const { leadInteractions } = load('src/lib/lead-activity.ts')
const show = (created_at, last_active_at) => {
  const { first, last } = leadInteractions({ created_at, last_active_at })
  return [first, last].map((t) => t && t.replace(/\s/g, ' '))
}

test('first and last interaction are shown in India time', () => {
  assert.deepEqual(show('2026-12-22T10:09:00Z', '2027-01-01T18:31:00Z'), ['Dec 22, 2026, 03:39 PM', 'Jan 2, 2027, 12:01 AM'])
})

test('a customer who has not come back has no last interaction', () => {
  const first = 'Dec 22, 2026, 03:39 PM'
  assert.deepEqual(show('2026-12-22T10:09:00Z', null), [first, null])
  assert.deepEqual(show('2026-12-22T10:09:00Z', '2026-12-22T10:09:00Z'), [first, null])
  assert.deepEqual(show('2026-12-22T10:09:05Z', '2026-12-22T10:09:40Z'), [first, null], 'same minute')
  assert.deepEqual(show('2026-12-22T10:09:00Z', '2026-12-20T10:09:00Z'), [first, null], 'never earlier than the first')
})
