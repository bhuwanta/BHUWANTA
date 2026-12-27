import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import ts from 'typescript'

// Resend first, then the SMTP accounts from Modules. The real mailer and SMTP code, with a pretend Resend,
// a pretend mail server and in-memory accounts: nothing here can send a real email.
const require = createRequire(import.meta.url)
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
process.env.SMTP_ENCRYPTION_KEY = 'ab'.repeat(32)
process.env.RESEND_API_KEY = 'x'
const LIMIT = { name: 'daily_quota_exceeded', message: 'You have reached your daily email sending quota.', statusCode: 429 }
const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)

function mail({ resend = () => null, accounts = [{}], server = () => null, rejects = [] } = {}) {
  const tried = []; const out = []; const cache = {}
  const mocks = {
    resend: { Resend: class {
      emails = { send: async (m, o) => { tried.push(o.idempotencyKey); const error = await resend(tried.length, m); return error ? { data: null, error } : { data: { id: 'r1' }, error: null } } }
      batch = { send: async (l) => { tried.push(l.length); const error = resend(tried.length, l); return error ? { data: null, error } : { data: { data: l.map((_, i) => ({ id: `r${i}` })) }, error: null } } }
    } },
    nodemailer: { createTransport: (c) => ({ close() {}, sendMail: async (m) => { const e = server(c.auth.user, m); if (e) throw e; out.push({ ...m, account: c.auth.user, host: c.host }); return { messageId: 's1', rejected: rejects } } }) },
  }
  const load = (path) => {
    if (cache[path]) return cache[path]
    const exports = (cache[path] = {})
    const code = ts.transpileModule(readFileSync(resolve(root, path), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText
    const local = (n) => mocks[n] ?? (n.startsWith('@/') ? load(`src/${n.slice(2)}.ts`) : n.startsWith('./') ? load(`${dirname(path)}/${n.slice(2)}.ts`) : require(n))
    new Function('require', 'exports', 'console', 'setTimeout', code)(local, exports, { log() {}, warn() {}, error() {} }, (f) => setTimeout(f, 0))
    return exports
  }
  const { sealSecret } = load('src/lib/email/secret-box.ts')
  const rows = accounts.map((a, i) => ({ id: `a${i}`, from_name: 'Bhuwanta', from_email: `box${i}@bhuwanta.com`, username: `box${i}@bhuwanta.com`, password_enc: sealSecret('app-password'), daily_limit: 10, sent_today: 0, sent_day: today, is_active: true, last_error: null, ...a }))
  mocks['@/lib/supabase/server'] = { createServiceClient: () => ({
    rpc: async (name, { p_id, p_n }) => { const a = rows.find((r) => r.id === p_id); if (name === 'smtp_reserve' && a.sent_today + p_n > a.daily_limit) return { data: null, error: null }; a.sent_today += p_n; return { data: a.sent_today, error: null } },
    from: () => ({
      select: () => ({ eq: () => ({ order: async () => ({ data: rows.filter((r) => r.is_active) }) }) }),
      update: (v) => ({ eq: async (_, id) => Object.assign(rows.find((r) => r.id === id), v) }),
    }),
  }) }
  return { ...load('src/lib/email/send.ts'), load, tried, out, rows }
}
const email = { from: 'Bhuwanta CRM <noreply@bhuwanta.com>', to: 'a@example.test', subject: 'Hello', html: '<p>Hi</p>' }

test('while Resend works, SMTP is never touched', async () => {
  const m = mail()
  assert.deepEqual(await m.mailer.emails.send(email), { data: { id: 'r1' }, error: null })
  assert.deepEqual([m.tried.length, m.out.length, m.rows[0].sent_today], [1, 0, 0])
})

test('when the daily or monthly limit is finished, the same email goes out by SMTP at once', async () => {
  for (const name of ['daily_quota_exceeded', 'monthly_quota_exceeded']) {
    const m = mail({ resend: () => ({ ...LIMIT, name }) })
    const r = await m.mailer.emails.send({ ...email, to: ['a@example.test', 'b@example.test'], bcc: ['c@example.test'], replyTo: 'lead@example.test', attachments: [{ filename: 'invoice.pdf', content: Buffer.from('PDF').toString('base64'), contentType: 'application/pdf' }] })
    assert.deepEqual(r, { data: { id: 's1', via: 'box0@bhuwanta.com' }, error: null })
    assert.equal(m.tried.length, 1, 'no waiting for a limit that is finished')
    const [s] = m.out
    assert.equal(s.from, '"Bhuwanta CRM" <box0@bhuwanta.com>')
    assert.deepEqual([s.to, s.bcc, s.replyTo, s.subject], [['a@example.test', 'b@example.test'], ['c@example.test'], 'lead@example.test', 'Hello'])
    assert.equal(s.attachments[0].content.toString(), 'PDF')
    assert.equal(m.rows[0].sent_today, 3, 'every person counts towards the account’s daily limit')
  }
})

test('a short hiccup is tried again on Resend with the same key; an outage or a bad key uses SMTP', async () => {
  const busy = mail({ resend: (n) => (n === 1 ? { name: 'rate_limit_exceeded', message: 'slow down', statusCode: 429 } : null) })
  assert.equal((await busy.mailer.emails.send(email)).data.id, 'r1')
  assert.equal(new Set(busy.tried).size, 1)
  assert.equal(busy.out.length, 0)
  for (const error of [{ name: 'application_error', message: 'down', statusCode: null }, { name: 'invalid_api_key', message: 'bad', statusCode: 401 }, { name: 'validation_error', message: 'domain not verified', statusCode: 403 }]) {
    const m = mail({ resend: () => error })
    assert.equal((await m.mailer.emails.send(email)).data.via, 'box0@bhuwanta.com', error.name)
  }
})

test('an email that is itself wrong is not sent again from another account', async () => {
  const m = mail({ resend: () => ({ name: 'validation_error', message: 'Invalid `to` field', statusCode: 422 }) })
  assert.match((await m.mailer.emails.send(email)).error.message, /Invalid/)
  assert.equal(m.out.length, 0)
})

test('the next SMTP account takes over when one is full or cannot log in, and unsent emails are given back', async () => {
  const m = mail({ resend: () => LIMIT, accounts: [{ sent_today: 10 }, {}, {}], server: (user) => (user.startsWith('box1') ? Object.assign(new Error('535'), { code: 'EAUTH' }) : null) })
  assert.equal((await m.mailer.emails.send(email)).data.via, 'box2@bhuwanta.com')
  assert.deepEqual(m.rows.map((r) => r.sent_today), [10, 0, 1])
  assert.match(m.rows[1].last_error, /App Password/)
  assert.equal(m.rows[2].last_error, null)
})

test('when nothing can send, the error says so instead of pretending', async () => {
  const none = mail({ resend: () => LIMIT, accounts: [] })
  assert.match((await none.mailer.emails.send(email)).error.message, /daily email sending quota.*No SMTP account/)
  const full = mail({ resend: () => LIMIT, accounts: [{ sent_today: 10 }] })
  const { sendRecoveryEmail } = full.load('src/lib/emails/resend.ts')
  assert.equal((await sendRecoveryEmail('a@example.test', 'https://x.test')).success, false)
})

test('bulk emails: one refused batch goes out by SMTP, as far as the accounts reach', async () => {
  const m = mail({ resend: () => LIMIT, accounts: [{ daily_limit: 3 }, { daily_limit: 1 }] })
  const { sendEmails } = m.load('src/lib/bulk-send.ts')
  const r = await sendEmails(Array.from({ length: 5 }, (_, i) => ({ to: `p${i}@example.test`, subject: 's', html: 'h', text: 't' })))
  assert.deepEqual(r.map((x) => x.via), ['box0@bhuwanta.com', 'box0@bhuwanta.com', 'box0@bhuwanta.com', 'box1@bhuwanta.com', undefined])
  assert.equal(r[4].ok, false)
  assert.match(r[4].error, /daily limit/, 'the real reason, not "no account is set up"')
  assert.equal(new Set(m.out.map((x) => x.to)).size, 4)
  const ok = mail()
  assert.ok((await ok.load('src/lib/bulk-send.ts').sendEmails([{ to: 'a@example.test', subject: 's', html: 'h', text: 't' }])).every((x) => x.ok && !x.via))
})

test('Resend that never answers counts as an outage', async () => {
  const m = mail({ resend: () => new Promise(() => {}) })
  assert.equal((await m.mailer.emails.send(email)).data.via, 'box0@bhuwanta.com')
  assert.equal(new Set(m.tried).size, 1, 'the same key every time, so a late answer cannot deliver twice')
})

test('an email that may already have arrived is never sent again by another sender', async () => {
  const working = mail({ resend: () => ({ name: 'concurrent_idempotent_requests', message: 'Still sending', statusCode: 409 }) })
  assert.ok((await working.mailer.emails.send(email)).error)
  assert.equal(working.out.length, 0)
  const m = mail({ resend: () => LIMIT, accounts: [{}, {}], server: (user) => (user.startsWith('box0') ? Object.assign(new Error('Timeout'), { code: 'ETIMEDOUT', timeoutType: 'SOCKET_TIMEOUT' }) : null) })
  assert.match((await m.mailer.emails.send(email)).error.message, /may have arrived/)
  assert.deepEqual([m.out.length, m.rows.map((r) => r.sent_today)], [0, [1, 0]])
  const down = mail({ resend: () => LIMIT, accounts: [{}, {}], server: (user) => (user.startsWith('box0') ? Object.assign(new Error('Connection timeout'), { code: 'ETIMEDOUT' }) : null) })
  assert.equal((await down.mailer.emails.send(email)).data.via, 'box1@bhuwanta.com', 'a server that was never reached took nothing')
})

test('an address refused inside a group email is written on the account', async () => {
  const m = mail({ resend: () => LIMIT, rejects: ['b@example.test'] })
  assert.ok((await m.mailer.emails.send({ ...email, to: ['a@example.test', 'b@example.test'] })).data)
  assert.match(m.rows[0].last_error, /refused: b@example\.test/)
})

test('no other file talks to Resend directly to send', () => {
  const { execSync } = require('node:child_process')
  const files = execSync('grep -rl "new Resend(" src', { cwd: root }).toString().trim().split('\n')
  assert.deepEqual(files, ['src/lib/email/send.ts'])
})
