import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

// Real server actions with Supabase and email replaced: nothing leaves this file.
function load(file, imports, env = {}) {
  const source = readFileSync(new URL('../src/' + file + '.ts', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } })
  const exports = {}
  new Function('require', 'exports', 'process', 'console', outputText)(id => {
    assert.ok(Object.hasOwn(imports, id), 'Unexpected dependency ' + id)
    return imports[id]
  }, exports, { env }, { log() {}, error() {} })
  return exports
}
const form = values => { const f = new FormData(); for (const [k, v] of Object.entries(values)) f.append(k, v); return f }

function users(send, env = { NEXT_PUBLIC_BASE_URL: 'https://example.test' }) {
  const links = []
  const query = { select: () => query, ilike: () => query, eq: () => query, maybeSingle: async () => ({ data: { id: 'u1', role: 'Telecaller' } }), upsert: async () => ({ error: null }) }
  const admin = {
    createUser: async () => ({ data: { user: { id: 'u1' } }, error: null }),
    generateLink: async args => { links.push(args); return { data: { properties: { action_link: 'https://link.test' } }, error: null } },
  }
  const actions = load('app/(CRM_SOFTWARE)/crm/users/actions', {
    '@supabase/supabase-js': { createClient: () => ({ auth: { admin }, from: () => query }) },
    '@/lib/resend': { sendUserCredentials: send, sendPasswordResetLink: send },
    '@/lib/auth/permissions': { requireCrmAction: async () => ({ id: 'admin', isSuperAdmin: true }) },
  }, env)
  return { actions, links }
}
const person = { email: 'new@example.test', name: 'New', role: 'Telecaller' }

test('invite and reset emails open the set-password page, not the login page', async () => {
  const { actions, links } = users(async () => ({ error: null }))
  assert.equal((await actions.addAdminUser(form(person))).emailSent, true)
  assert.deepEqual(await actions.sendPasswordResetEmail(person.email), { success: true })
  assert.deepEqual(links.map(l => l.options.redirectTo), Array(2).fill('https://example.test/crm/update-password'))
  const live = users(async () => ({ error: null }), {})
  await live.actions.addAdminUser(form(person))
  assert.equal(live.links[0].options.redirectTo, 'https://bhuwanta.com/crm/update-password')
})

test('the admin is told when the email did not go out; the user still exists', async () => {
  for (const send of [async () => null, async () => ({ error: { message: 'refused' } }), async () => { throw Error('offline') }]) {
    const result = await users(send).actions.addAdminUser(form(person))
    assert.deepEqual([result.success, result.emailSent], [true, false])
  }
  assert.ok((await users(async () => null).actions.sendPasswordResetEmail(person.email)).error)
})

test('a password is changed only for the account the link was opened for', async () => {
  const run = async userId => {
    const changed = []
    const { updatePassword } = load('app/(auth)/crm/update-password/actions', {
      '@/lib/supabase/server': { createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'super-admin' } } }), updateUser: async v => { changed.push(v); return {} }, signOut: async () => {} } }) },
      'next/navigation': { redirect: () => {} },
      '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/policies/password-policy': { validatePassword: () => null },
    })
    const result = await updatePassword(form({ password: 'Test@1234', confirmPassword: 'Test@1234', ...(userId && { userId }) }))
    return { changed: changed.length, error: result?.error }
  }
  assert.match((await run('telecaller')).error, /no longer matches/)
  assert.equal((await run('telecaller')).changed, 0)
  assert.equal((await run()).changed, 0)
  assert.deepEqual(await run('super-admin'), { changed: 1, error: undefined })
})

test('account emails share one look and sender name, and names cannot inject HTML', async () => {
  const env = { RESEND_API_KEY: 'x', RESEND_FROM_EMAIL: 'Info <info@example.test>' }
  const sent = []
  const mail = load('lib/resend', {
    resend: { Resend: class { emails = { send: async m => { sent.push(m); return { error: null } } } } },
    '@/lib/emails/crm-account': load('lib/emails/crm-account', {}, env),
  }, env)
  await mail.sendUserCredentials('a@example.test', '<b>Eve</b>', 'Telecaller', 'https://link.test/?a=1&type=recovery')
  await mail.sendPasswordResetLink('a@example.test', 'https://link.test/')
  for (const m of sent) {
    assert.equal(m.from, 'Bhuwanta CRM <info@example.test>')
    assert.match(m.html, /background-color: #0f1d33[\s\S]*logo\.png[\s\S]*background-color: #c4a55a/)
  }
  assert.ok(sent[0].html.includes('&lt;b&gt;Eve') && !sent[0].html.includes('<b>Eve'))
  assert.ok(sent[0].html.includes('href="https://link.test/?a=1&amp;type=recovery"'))
  assert.match(sent[0].html, /<strong[^>]*>Telecaller<\/strong>/)
})
