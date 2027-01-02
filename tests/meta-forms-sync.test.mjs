import assert from 'node:assert/strict'
import * as crypto from 'node:crypto'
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
// The saved row as the database has it now. fb_name is who connected the page.
const run = async (live, saved = [], more = {}, row = {}) => {
  const calls = { upserts: [], updates: [], alerts: [] }
  const current = row && { connection_lost_at: more.connection_lost_at ?? null, meta_accounts: { fb_name: 'Asha' }, ...row }
  const db = { from: (table) => {
    const q = { select: () => q, in: async () => ({ data: saved, error: null }), maybeSingle: async () => ({ data: current, error: null }), upsert: async (rows) => { calls.upserts.push(...rows); return { error: null } }, update: (v) => { calls.updates.push([table, v]); return q }, eq: () => q, then: (ok) => ok({ data: [{ ...page, ...more }], error: null }) }
    return q
  } }
  const alert = load('src/lib/meta-login-alert.ts', { crypto, '@/lib/monitoring/alerts': { escapeHtml: (t) => t.replaceAll('<', '&lt;'), sendSystemMonitoringAlert: async (a) => { calls.alerts.push(a); if (more.mailDown) throw Error('mail is down') } } })
  const { syncPageForms, checkFacebookLogins } = load('src/lib/meta-forms-sync.ts', { '@/lib/meta': { fetchPageLeadForms: async () => live }, '@/lib/meta-login-alert': alert })
  if (more.all) return { result: await checkFacebookLogins(db), ...calls }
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

test('an ended login emails an alert that says why and who must connect again', async () => {
  const ended = (errorSubcode) => ({ success: false, forms: [], error: 'x', errorCode: 190, errorSubcode })
  const { alerts } = await run(ended(460))
  assert.equal(alerts.length, 1)
  const [{ items: [item], email, cooldownKey }] = alerts
  assert.deepEqual([item.service, item.status, item.details], ['Page', 'CRITICAL', 'The Facebook password was changed.'])
  assert.match(item.actionRequired, /Asha's Facebook account/)
  assert.match(email.html, /The Facebook password was changed\.[^]*Connected by:<\/b> Asha[^]*Connect again[^]*Log in to Facebook as Asha[^]*Pull Past Leads[^]*bhuwanta\.com\/crm\/meta"/)
  assert.match((await run(ended(460), [], { page_name: '<img>' })).alerts[0].email.html, /&lt;img>/)
  assert.doesNotMatch(JSON.stringify(alerts), /"tok"|tok\b/, 'the token is never in the email')
  assert.match((await run(ended())).alerts[0].items[0].details, /usual causes are a changed password/)
  // Still lost on the next check: same key, so the sender lets one through a day. A new login that ends is a new alert.
  assert.equal((await run(ended(460), [], { connection_lost_at: '2027-01-01' })).alerts[0].cooldownKey, cooldownKey)
  assert.notEqual((await run(ended(460), [], { access_token: 'tok2' })).alerts[0].cooldownKey, cooldownKey)
})

test('no alert when Facebook is only busy, or the page was connected again meanwhile; a mail failure breaks nothing', async () => {
  assert.equal((await run({ success: false, forms: [], error: 'busy', errorCode: 4 })).alerts.length, 0)
  const ended = { success: false, forms: [], error: 'x', errorCode: 190 }
  const replaced = await run(ended, [], {}, null)
  assert.deepEqual([replaced.alerts.length, replaced.updates.length], [0, 0])
  const down = await run(ended, [], { mailDown: true })
  assert.deepEqual([down.result.lost, down.updates.length], [true, 1])
})

test('the scheduled check looks at every connected page', async () => {
  assert.equal((await run({ success: false, forms: [], error: 'x', errorCode: 190 }, [], { all: true })).alerts.length, 1)
})

test('a new lead that Facebook refuses to show raises the alert at once', async () => {
  const lost = []
  const event = (errorCode, integration) => {
    const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: integration }) }
    const { POST } = load('src/app/api/webhooks/meta/route.ts', {
      'next/server': { NextResponse: Response }, '@/lib/supabase/server': { createServiceClient: () => ({ from: () => q }) },
      '@/lib/meta': { fetchFormQuestions: async () => [], fetchLeadData: async () => ({ success: false, error: 'x', errorCode, errorSubcode: 460 }) },
      '@/lib/meta-signature': { isValidMetaSignature: () => true },
      '@/lib/meta-login-alert': { LOGIN_ENDED: 190, reportLostLogin: async (_, p, sub) => lost.push([p.project_id, sub]) },
    })
    return POST(new Request('https://x.test', { method: 'POST', body: JSON.stringify({ object: 'page', entry: [{ id: '1', changes: [{ field: 'leadgen', value: { leadgen_id: '9', form_id: 'a' } }] }] }) }))
  }
  process.env.META_APP_SECRET ||= 'test'
  process.env.META_ACCESS_TOKEN ||= 'old'
  assert.equal((await event(190, page)).status, 200)
  await event(100, page)   // that one lead is gone, the login is fine
  await event(190, null)   // not a connected page
  assert.deepEqual(lost, [['p1', 460]])
})

test('the alert sender: one email per day for a key, and a failed one does not silence the next', async () => {
  const store = new Map(), mails = []
  let fail = true
  const { sendSystemMonitoringAlert, renderMonitoringTableHtml } = load('src/lib/monitoring/alerts.ts', {
    '@supabase/supabase-js': { createClient: () => ({}) },
    '@/lib/redis': { redis: { get: async (k) => store.get(k) ?? null, set: async (k, v) => { store.set(k, v) }, del: async (k) => { store.delete(k) } } },
    '@/lib/resend': { resend: { emails: { send: async (m) => { if (fail) return { error: { message: 'down' } }; mails.push(m); return {} } } } },
  })
  const alert = { title: 'T', cooldownKey: 'k', targetEmails: ['a@b.test'], items: [], email: { subject: 'Own subject', html: 'Own email' } }
  assert.equal((await sendSystemMonitoringAlert(alert)).sent, false)
  fail = false
  assert.equal((await sendSystemMonitoringAlert(alert)).sent, true)
  assert.equal((await sendSystemMonitoringAlert(alert)).throttled, true)
  assert.deepEqual([mails[0].subject, mails[0].html], ['Own subject', 'Own email'])
  assert.match(renderMonitoringTableHtml({ title: 'T', items: [] }), /crm\/modules"[^]*Open CRM Modules Dashboard/)
})
