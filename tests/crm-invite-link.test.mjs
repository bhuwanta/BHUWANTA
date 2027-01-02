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
      '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/policies/password-policy': { validatePassword: () => null },
    })
    const result = await updatePassword(form({ password: 'Test@1234', confirmPassword: 'Test@1234', ...(userId && { userId }) }))
    return { changed: changed.length, error: result.error, success: result.success }
  }
  assert.match((await run('telecaller')).error, /no longer matches/)
  assert.equal((await run('telecaller')).changed, 0)
  assert.equal((await run()).changed, 0)
  assert.deepEqual(await run('super-admin'), { changed: 1, error: undefined, success: true })
})

test('account emails share one look and sender name, and names cannot inject HTML', async () => {
  const env = { RESEND_API_KEY: 'x', RESEND_FROM_EMAIL: 'Info <info@example.test>' }
  const sent = []
  const mail = load('lib/resend', {
    '@/lib/email/send': { mailer: { emails: { send: async m => { sent.push(m); return { error: null } } } } },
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

test('one password for several users: never a Super Admin, your own account or a login outside the CRM', async () => {
  const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  const roles = { [id(1)]: 'Directors', [id(2)]: 'Telecaller', [id(3)]: 'Super Admin', [id(4)]: 'Super Admin', [id(5)]: 'Directors' } // id(9) is a BDCP login
  const run = async (ids, password, allowed = true) => {
    const changed = []
    const { changeAdminPasswords } = load('app/(CRM_SOFTWARE)/crm/users/actions', {
      '@supabase/supabase-js': { createClient: () => ({
        auth: { admin: { updateUserById: async (who, v) => { if (who === id(5)) return { error: { message: 'down' } }; changed.push([who, v.password]); return { error: null } } } },
        from: () => { let who; const q = { select: () => q, eq: (_, v) => { who = v; return q }, maybeSingle: async () => ({ data: roles[who] ? { id: who, role: roles[who] } : null }) }; return q },
      }) },
      '@/lib/resend': {},
      '@/lib/auth/permissions': { requireCrmAction: async () => { if (!allowed) throw new Error('Not authorized.'); return { id: id(4), isSuperAdmin: true } } },
    })
    const r = await changeAdminPasswords(ids, password); return { ...r, changed }
  }
  const all = await run([1, 2, 2, 3, 4, 5, 9].map(id), 'Test-only-1')
  assert.deepEqual(all.changed.sort(), [[id(1), 'Test-only-1'], [id(2), 'Test-only-1']])
  assert.deepEqual(all.failed.map(f => f.id).sort(), [3, 4, 5, 9].map(id))
  for (const [ids, password, allowed] of [[[], 'Test-only-1'], [['x'], 'Test-only-1'], [[id(1)], 'short'], [[id(1)], 'x'.repeat(73)], [[id(1)], 'Test-only-1', false]]) {
    const r = await run(ids, password, allowed)
    assert.ok(r.error); assert.deepEqual(r.changed, [])
  }
})

test('deleting several users: never a Super Admin, your own account or a login outside the CRM', async () => {
  const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  const roles = { [id(1)]: 'Directors', [id(2)]: 'Telecaller', [id(3)]: 'Super Admin', [id(4)]: 'Directors', [id(5)]: 'Directors' } // id(4) is signed in, id(9) is a BDCP login
  const run = async (ids, allowed = true) => {
    const gone = []
    const { deleteAdminUsers } = load('app/(CRM_SOFTWARE)/crm/users/actions', {
      '@supabase/supabase-js': { createClient: () => ({
        auth: { admin: { deleteUser: async (who) => { if (who === id(5)) return { error: { message: 'down' } }; gone.push(who); return { error: null } } } },
        from: () => { let who; const q = { select: () => q, eq: (_, v) => { who = v; return q }, maybeSingle: async () => ({ data: roles[who] ? { id: who, role: roles[who] } : null }) }; return q },
      }) },
      '@/lib/resend': {},
      '@/lib/auth/permissions': { requireCrmAction: async (module, level) => { assert.deepEqual([module, level], ['users', 'edit']); if (!allowed) throw new Error('Not authorized.'); return { id: id(4), isSuperAdmin: true } } },
    })
    return { ...await deleteAdminUsers(ids), gone }
  }
  const all = await run([1, 2, 2, 3, 4, 5, 9].map(id))
  assert.deepEqual(all.gone.sort(), [id(1), id(2)])
  assert.deepEqual(all.deleted.sort(), [id(1), id(2)])
  assert.deepEqual(all.failed.map(f => f.id).sort(), [3, 4, 5, 9].map(id))
  for (const [ids, allowed] of [[[]], [['x']], [null], [Array.from({ length: 201 }, (_, n) => id(n + 100))], [[id(1)], false]]) {
    const r = await run(ids, allowed)
    assert.ok(r.error); assert.deepEqual(r.gone, [])
  }
})
