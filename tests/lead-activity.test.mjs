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
const { activeLabel } = load('src/lib/lead-activity.ts', { '@/lib/timezone': load('src/lib/timezone.ts') })

test('a returning customer is labelled by India days, and a new lead is not', () => {
  const now = new Date('2026-12-27T09:30:00Z')
  const label = (last_active_at, created_at = '2026-11-21T14:58:00Z') => activeLabel({ created_at, last_active_at }, now)
  assert.equal(label('2026-12-27T09:14:00Z'), 'Active today')
  assert.equal(label('2026-12-26T18:31:00Z'), 'Active today', '12:01 am in India')
  assert.equal(label('2026-12-26T18:29:00Z'), 'Active yesterday')
  assert.equal(label('2026-12-24T06:00:00Z'), 'Active 24 Dec')
  assert.equal(label('2026-11-21T17:00:00Z'), null, 'same day')
  assert.equal(label(null), null)
  assert.equal(label('2025-12-24T06:00:00Z', '2025-01-01T00:00:00Z'), 'Active 24 Dec 2025')
})
