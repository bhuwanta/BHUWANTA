import assert from 'node:assert/strict'
import * as crypto from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

// Real source with every outside service replaced: no database, WhatsApp, email or environment.
function load(file, imports = {}, env = {}, fetch = async () => { throw Error('unexpected fetch') }) {
  const source = readFileSync(new URL('../src/' + file + '.ts', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true } })
  const exports = {}
  new Function('require', 'exports', 'process', 'fetch', 'console', outputText)(id => {
    assert.ok(Object.hasOwn(imports, id), 'Unexpected dependency ' + id)
    return imports[id]
  }, exports, { env }, fetch, { log() {}, warn() {}, error() {} })
  return exports
}

const audit = load('lib/whatsapp/report-audit', { '@/lib/phone-input': { ALL_WA_REPORT_SLOTS: ['6', '9', '12', '15', '18', '21'] } })

/** A tiny stand-in for the one table, with the generated status column's rule. */
function database({ down = false } = {}) {
  const rows = new Map()
  const calls = []
  const query = (run) => {
    const filters = []
    const q = {
      eq: (k, v) => (filters.push(r => r[k] === v), q),
      is: (k) => (filters.push(r => r[k] == null), q),
      lt: (k, v) => (filters.push(r => r[k] < v), q),
      abortSignal: () => q,
      then: (ok, no) => Promise.resolve().then(() => {
        if (down) return { error: { message: 'offline' } }
        run(row => filters.every(f => f(row)))
        return { error: null }
      }).then(ok, no),
    }
    return q
  }
  const client = { from: table => {
    calls.push(table)
    return {
      insert: row => query(() => rows.set(row.id, { created_at: new Date().toISOString(), ...row })),
      update: patch => query(match => rows.forEach(r => match(r) && Object.assign(r, patch))),
      delete: () => query(match => rows.forEach((r, id) => match(r) && rows.delete(id))),
    }
  } }
  const status = r => r.read_at ? 'read' : r.delivered_at ? 'delivered' : r.failed_at ? 'failed' : r.sent_at ? 'sent' : 'pending'
  const log = load('lib/whatsapp/report-log', { 'node:crypto': crypto, '@/lib/supabase/server': { createServiceClient: () => client }, './report-audit': audit })
  return { rows, calls, log, status, all: () => [...rows.values()].map(r => ({ ...r, status: status(r) })) }
}

const row = { report_date: '2026-12-27', slot_code: '6', report_period: '6 AM', slot_leads: 1, today_leads: 1, all_time_leads: 9, is_test: false, recipient_name: 'Asha', phone_number: '919000000001' }
const update = (tag, status, extra = {}) => [{ changes: [{ value: { statuses: [{ id: 'wamid.1', status, timestamp: '1798334100', ...tag, ...extra }] } }] }]

test('updates out of order or repeated never move a report backwards', async () => {
  const db = database()
  const id = await db.log.startReportLog(row)
  const tag = db.log.reportTag(id)
  await db.log.applyReportStatuses(update(tag, 'read', { timestamp: '1798334200' }))
  await db.log.finishReportLog(id, { ok: true, method: 'template', messageId: 'wamid.1' })
  await db.log.applyReportStatuses(update(tag, 'delivered'))
  await db.log.applyReportStatuses(update(tag, 'delivered', { timestamp: '1798999999' }))
  await db.log.applyReportStatuses(update(tag, 'sent'))
  const [saved] = db.all()
  assert.equal(saved.status, 'read')
  assert.equal(saved.delivered_at, new Date(1798334100 * 1000).toISOString())
  assert.equal(saved.wa_message_id, 'wamid.1')
})

test('a delivery failure keeps WhatsApp’s reason', async () => {
  const db = database()
  const id = await db.log.startReportLog(row)
  await db.log.finishReportLog(id, { ok: true, method: 'template' })
  await db.log.applyReportStatuses(update(db.log.reportTag(id), 'failed', { errors: [{ title: 'Undeliverable', error_data: { details: 'Message undeliverable.' } }] }))
  assert.equal(db.all()[0].status, 'failed')
  assert.equal(db.all()[0].error, 'Message undeliverable.')
})

test('updates for other messages never touch the database', async () => {
  const db = database()
  for (const entries of [undefined, 'x', [], [{}], [{ changes: [{ value: { messages: [{}] } }] }], update({}, 'read'), update({ biz_opaque_callback_data: 'other' }, 'read'), update({ biz_opaque_callback_data: 'leads-report:nope' }, 'read')]) {
    await db.log.applyReportStatuses(entries)
  }
  assert.deepEqual(db.calls, [])
})

test('a database problem is swallowed while sending, but makes WhatsApp retry an update', async () => {
  const db = database({ down: true })
  assert.equal(await db.log.startReportLog(row), null)
  assert.deepEqual(db.log.reportTag(null), {})
  await db.log.finishReportLog(crypto.randomUUID(), { ok: false, error: 'x' })
  await db.log.pruneReportLog()
  await assert.rejects(db.log.applyReportStatuses(update(db.log.reportTag(crypto.randomUUID()), 'read')))
})

test('clean-up removes only rows older than 45 days', async () => {
  const db = database()
  const now = new Date('2026-12-27T06:00:00Z')
  db.rows.set('old', { id: 'old', created_at: '2026-11-12T05:59:59.000Z' })
  db.rows.set('kept', { id: 'kept', created_at: '2026-11-12T06:00:01.000Z' })
  await db.log.pruneReportLog(now)
  assert.deepEqual([...db.rows.keys()], ['kept'])
})

test('missed reports: from the first real report, in IST, ignoring tests and reports still due', () => {
  const at = (report_date, slot_code, is_test = false) => ({ report_date, slot_code, is_test })
  const rows = [at('2027-01-01', '18'), at('2027-01-01', '21'), at('2027-01-02', '6'), at('2027-01-02', '9', true)]
  const now = Date.parse('2027-01-02T12:10:00+05:30')
  assert.deepEqual(audit.missedReports(rows, now), [{ date: '2027-01-02', slot: '9' }])
  assert.deepEqual(audit.missedReports([at('2027-01-01', '6', true)], now), [])
})

test('earlier totals keep only report times before the log began', () => {
  const p = (time, sent, delivered) => ({ start: Date.parse(time + '+05:30') / 1000, sent, delivered })
  const points = [p('2026-12-26T06:00:00', 3, 2), p('2026-12-26T10:30:00', 5, 5), p('2026-12-26T18:00:00', 4, 4), p('2026-12-27T06:00:00', 3, 3)]
  assert.deepEqual(audit.earlierTotals(points, Date.parse('2026-12-27T06:00:00+05:30')),
    [{ date: '2026-12-26', slots: { 6: { sent: 3, delivered: 2 }, 18: { sent: 4, delivered: 4 } } }])
})

test('totals leave tests out; late means over an hour without delivery', () => {
  const r = (status, is_test = false) => ({ status, is_test, sent_at: status === 'pending' ? null : '2026-12-27T00:30:00Z' })
  assert.deepEqual(audit.reportTotals([r('read'), r('delivered'), r('sent'), r('pending'), { ...r('failed'), sent_at: null }, r('read', true)]), { sent: 3, delivered: 2, read: 1, failed: 1 })
  assert.equal(audit.isLate(r('sent'), Date.parse('2026-12-27T01:29:00Z')), false)
  assert.equal(audit.isLate(r('sent'), Date.parse('2026-12-27T01:31:00Z')), true)
  assert.equal(audit.isLate(r('delivered'), Date.parse('2026-12-28T00:00:00Z')), false)
})

async function runReport({ down = false, reply, query = '?testHour=9' } = {}) {
  const db = database({ down })
  const sent = []
  const recipients = [{ phone_number: '919000000001', name: 'Asha', report_times: ['9'] }, { phone_number: '9000000002', name: 'Ravi', report_times: ['6'] }]
  const table = name => {
    const q = { select: () => q, gte: () => q, lte: () => q, order: () => q, then: ok => Promise.resolve({ data: name === 'whatsapp_report_recipients' ? recipients : [], error: null }).then(ok) }
    return q
  }
  const { GET } = load('app/api/cron/leads-report/route', {
    'next/server': { NextResponse: Response, after: () => {} }, '@/lib/meta-forms-sync': { checkFacebookLogins: async () => {} }, '@supabase/supabase-js': { createClient: () => ({ from: table }) },
    '@/lib/email/send': { mailer: { emails: { send: async () => ({}) } } },
    '@/lib/reports/generator': { generateExcelBuffer: () => '', generateMasterExcelBuffer: () => '', generatePDFBuffer: async () => '', formatLead: l => l },
    '@/lib/reports/token': { buildReportDownloadUrl: () => 'https://example.test/secret-link' },
    '@/lib/monitoring/alerts': { sendSystemMonitoringAlert: async () => {} }, '@/lib/whatsapp/report-log': db.log,
  }, { WHATSAPP_ACCESS_TOKEN: 't', WHATSAPP_PHONE_NUMBER_ID: '1' }, async (_, init) => { const m = JSON.parse(init.body); sent.push(m); return reply(m) })
  const response = await GET(new Request('https://example.test/api/cron/leads-report' + query))
  return { db, sent, response }
}
const accepted = () => Response.json({ messages: [{ id: 'wamid.9' }] })
const refused = () => Response.json({ error: { message: 'Bad', error_data: { details: 'Template paused' } } }, { status: 400 })

test('each person sent a report gets one row, tagged so updates find it, without the download link', async () => {
  const { db, sent } = await runReport({ reply: accepted })
  const [saved, ...others] = db.all()
  assert.equal(others.length, 0)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].biz_opaque_callback_data, `leads-report:${saved.id}`)
  assert.deepEqual([saved.recipient_name, saved.phone_number, saved.slot_code, saved.method, saved.wa_message_id, saved.status], ['Asha', '919000000001', '9', 'template', 'wamid.9', 'sent'])
  assert.doesNotMatch(JSON.stringify(saved), /secret-link/)
})

test('template refused: the plain text send uses the same row; both refused is a failure with the reason', async () => {
  const text = await runReport({ reply: m => m.type === 'template' ? refused() : accepted() })
  assert.deepEqual(text.db.all().map(r => [r.method, r.status]), [['text', 'sent']])
  assert.equal(text.sent[0].biz_opaque_callback_data, text.sent[1].biz_opaque_callback_data)
  const none = await runReport({ reply: refused })
  assert.deepEqual(none.db.all().map(r => [r.status, r.error]), [['failed', 'Template paused']])
})

test('the report still goes out when the log cannot be saved, and a test send is marked', async () => {
  const { sent, response } = await runReport({ down: true, reply: accepted })
  assert.equal(response.status, 200)
  assert.equal(sent.length, 1)
  assert.ok(!('biz_opaque_callback_data' in sent[0]))
  const t = await runReport({ reply: accepted, query: '?testWaPhone=9000000002&testHour=9' })
  assert.deepEqual(t.db.all().map(r => [r.recipient_name, r.is_test]), [['Ravi', true]])
})

test('webhook: a system notice is kept without a reply or a new lead, with or without a number', async () => {
  const notices = [], used = []
  const never = name => new Proxy({}, { get: (_, key) => async () => { used.push(`${name}.${String(key)}`) } })
  const { POST } = load('app/api/whatsapp/route', {
    '@/lib/whatsapp/ai/switch': { getSmartBotEnabled: async () => false }, '@/lib/whatsapp/ai/live': { CALL_ME_ID: 'ai_call_' },
    'next/server': { NextResponse: Response }, '@/lib/whatsapp/evidence': load('lib/whatsapp/evidence', { 'node:crypto': crypto }),
    '@/lib/whatsapp-templates': { applyTemplateWebhookChange: async () => false }, '@/lib/whatsapp/state': never('state'), '@/lib/whatsapp/sanity': never('sanity'),
    '@/lib/project-links': {},
    '@/lib/whatsapp/crm': { ...Object.fromEntries(['upsertWhatsAppLead', 'logLeadActivity', 'recordIncomingWhatsApp'].map(k => [k, async () => { used.push(k) }])), recordWhatsAppNotice: async (...args) => { notices.push(args) } },
    '@/lib/whatsapp/report-log': { applyReportStatuses: async () => {} }, '@/data/collaborateCounty': load('data/collaborateCounty'),
    '@/lib/project-visibility': never('visibility'), '@/lib/resend': never('resend'), '@/lib/shabad-plot': load('lib/shabad-plot'),
  }, { WHATSAPP_APP_SECRET: 's', WHATSAPP_ACCESS_TOKEN: 't', WHATSAPP_PHONE_NUMBER_ID: '1' }, async () => { used.push('fetch') })
  const send = async message => {
    const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ value: { messages: [message] } }] }] })
    return POST(new Request('https://example.test', { method: 'POST', body, headers: { 'x-hub-signature-256': 'sha256=' + crypto.createHmac('sha256', 's').update(body).digest('hex') } }))
  }
  const system = { body: 'User Asha changed from 1 to 2', type: 'user_changed_number', wa_id: '919000000002' }
  assert.equal((await send({ id: 'w1', from: '919000000001', type: 'system', system })).status, 200)
  assert.equal((await send({ id: 'w2', type: 'system', system: { type: 'user_changed_user_id' } })).status, 200)
  assert.deepEqual(used, [])
  assert.equal(notices.length, 1)
  assert.deepEqual(notices[0].slice(0, 2), ['919000000001', 'w1'])
  assert.match(notices[0][2], /System notice: User Asha changed/)
})
