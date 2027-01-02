import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

const load = (file, mocks) => {
  const exports = {}
  const { outputText } = ts.transpileModule(readFileSync(new URL('../' + file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
  new Function('require', 'exports', outputText)((id) => mocks[id] ?? {}, exports)
  return exports
}
const page = { project_id: 'p1', page_id: '1', page_name: 'Page', access_token: 'tok' }
const run = async (live, saved = [], more = {}) => {
  const calls = { upserts: [], updates: [] }
  const db = { from: (table) => {
    const q = { select: () => q, in: async () => ({ data: saved, error: null }), upsert: async (rows) => { calls.upserts.push(...rows); return { error: null } }, update: (v) => { calls.updates.push([table, v]); return q }, eq: () => q, then: (ok) => ok({ error: null }) }
    return q
  } }
  const { syncPageForms } = load('src/lib/meta-forms-sync.ts', { '@/lib/meta': { fetchPageLeadForms: async () => live } })
  return { result: await syncPageForms(db, { ...page, ...more }, 'Client'), ...calls }
}
const form = (id, status) => ({ id, name: id, status, leads_count: 1 })

test('statuses follow Facebook, and the CRM switch stays as the user set it', async () => {
  const { result, upserts, updates } = await run({ success: true, forms: [form('a', 'ARCHIVED'), form('b', 'ACTIVE'), form('c', 'ACTIVE'), form('d', 'ARCHIVED'), form('e', 'ACTIVE')] },
    [{ form_id: 'a', is_active: true, status: 'ACTIVE' }, { form_id: 'b', is_active: false, status: 'ACTIVE' }, { form_id: 'e', is_active: false, status: 'DISCONNECTED' }])
  assert.equal(result.count, 5)
  assert.deepEqual(upserts.map((f) => [f.form_id, f.status, f.is_active]), [['a', 'ARCHIVED', true], ['b', 'ACTIVE', false], ['c', 'ACTIVE', true], ['d', 'ARCHIVED', false], ['e', 'ACTIVE', true]])
  assert.equal(updates[0][1].connection_lost_at, null)
})

test('an ended login is recorded once, and nothing else changes', async () => {
  const ended = { success: false, forms: [], error: 'x', errorCode: 190 }
  const first = await run(ended)
  assert.equal(first.result.lost, true)
  assert.deepEqual([first.upserts.length, first.updates.length, Object.keys(first.updates[0][1])], [0, 1, ['connection_lost_at']])
  assert.equal((await run(ended, [], { connection_lost_at: '2027-01-01' })).updates.length, 0, 'keeps the first time')
})

test('a busy or unreachable Facebook does not count as a lost connection', async () => {
  for (const errorCode of [4, undefined]) {
    const r = await run({ success: false, forms: [], error: 'busy', errorCode })
    assert.deepEqual([r.result.success, r.result.lost, r.updates.length], [false, false, 0])
  }
})

test('every batch of forms is read', async () => {
  process.env.META_APP_ID ||= 'test'
  const { fetchPageLeadForms } = load('src/lib/meta.ts', { '@/lib/meta-config': { META_GRAPH_BASE_URL: 'https://graph.test' } })
  const real = globalThis.fetch, urls = []
  globalThis.fetch = async (url) => { urls.push(String(url)); const second = String(url).includes('after=next'); return { json: async () => second ? { data: [form('b', 'ACTIVE')], paging: { cursors: { after: 'z' } } } : { data: [form('a', 'ACTIVE')], paging: { next: 'https://x', cursors: { after: 'next' } } } } }
  try {
    assert.deepEqual((await fetchPageLeadForms('1', 'tok')).forms.map((f) => f.id), ['a', 'b'])
    assert.equal(urls.length, 2)
  } finally { globalThis.fetch = real }
})
