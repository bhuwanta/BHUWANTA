import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function load(path, mocks = {}) {
  const loaded = { exports: {} }
  const code = ts.transpileModule(readFileSync(resolve(root, path), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText
  const localRequire = name => {
    if (Object.hasOwn(mocks, name)) return mocks[name]
    if (name.startsWith('@/')) return load(`src/${name.slice(2)}.ts`, mocks)
    return require(name)
  }
  new Function('require', 'module', 'exports', code)(localRequire, loaded, loaded.exports)
  return loaded.exports
}

const good = { name: '  Ravi   Kumar ', phone: '+91 98765 43210', email: 'Ravi@Example.com', agent: ' Suresh ', notes: ' Wants 200 sq yds\nCall after 6 ' }

function api({ existing = [], insertError = null, allowed = true } = {}) {
  const saved = [], limited = []
  const query = { select: () => query, eq: () => query, gte: () => query, limit: async () => ({ data: existing }) }
  const { POST } = load('src/app/api/lead-form/route.ts', {
    'next/server': { NextResponse: { json: (body, options) => ({ body, status: options?.status || 200 }) } },
    '@/lib/redis': { agentLeadRateLimiter: { limit: async ip => { limited.push(ip); return { success: allowed } } } },
    '@/lib/supabase/server': { createServiceClient: () => ({ from: table => ({
      ...query, insert: async row => { saved.push({ table, row }); return { error: insertError } },
    }) }) },
  })
  const send = body => POST({ headers: new Headers({ 'x-forwarded-for': '1.2.3.4, 10.0.0.1' }), json: async () => body })
  return { send, saved, limited }
}

test('a saved form becomes a new lead with the agent name, notes and its own source', async () => {
  const { send, saved, limited } = api()
  const response = await send(good)
  assert.equal(response.status, 200)
  assert.deepEqual(saved, [{ table: 'leads', row: {
    name: 'Ravi Kumar', phone: '9876543210', email: 'ravi@example.com', message: 'Wants 200 sq yds\nCall after 6',
    referred_by: 'Suresh', source_page: 'Agent Form', enquiry_type: 'Agent Form', status: 'new',
  } }])
  assert.deepEqual(limited, ['1.2.3.4'])
})

test('email and notes can be left empty', async () => {
  const { send, saved } = api()
  assert.equal((await send({ name: 'Ravi', phone: '9876543210', agent: 'Suresh' })).status, 200)
  assert.equal(saved[0].row.email, '')
  assert.equal(saved[0].row.message, '')
})

test('missing or wrong details are refused and named', async () => {
  const { send, saved } = api()
  for (const [change, field] of [[{ name: ' ' }, 'name'], [{ phone: '' }, 'phone'], [{ phone: '12345' }, 'phone'], [{ agent: '' }, 'agent'],
    [{ email: 'nope' }, 'email'], [{ notes: 'x'.repeat(1001) }, 'notes'], [{ name: { a: 1 } }, 'name'], [{ name: 'x'.repeat(101) }, 'name']]) {
    const response = await send({ ...good, ...change })
    assert.equal(response.status, 400)
    assert.deepEqual(Object.keys(response.body.errors), [field])
  }
  assert.equal((await send(null)).status, 400)
  assert.equal((await send({ ...good, leaveEmpty: 'bot' })).status, 400)
  assert.equal(saved.length, 0)
})

test('pressing Save again after a lost reply does not add the lead twice', async () => {
  const { send, saved } = api({ existing: [{ id: 'a' }] })
  assert.deepEqual((await send(good)).body, { success: true })
  assert.equal(saved.length, 0)
})

test('a failed save or too many leads is never reported as saved', async () => {
  const failed = await api({ insertError: new Error('database down') }).send(good)
  assert.equal(failed.status, 500)
  assert.ok(!failed.body.success)
  const limited = api({ allowed: false })
  assert.equal((await limited.send(good)).status, 429)
  assert.equal(limited.saved.length, 0)
})

test('leads. and receipt.bhuwanta.com open only their own page; the main website is untouched', async () => {
  const { proxy } = load('src/proxy.ts', {
    'next/server': { NextResponse: { next: () => 'next', rewrite: url => `rewrite ${url.pathname}`, redirect: url => `redirect ${url}` } },
    '@/lib/supabase/middleware': { updateSession: async () => 'session' },
    '@/lib/site-url': { getSiteUrl: () => 'https://bhuwanta.com' },
  })
  const open = (host, path, accept = 'text/html') => {
    const url = `https://${host}${path}`
    return proxy({ url, nextUrl: new URL(url), headers: new Headers({ host, accept }) })
  }
  assert.equal(await open('leads.bhuwanta.com', '/'), 'rewrite /lead-form')
  assert.equal(await open('LEADS.bhuwanta.com', '/?utm=1'), 'rewrite /lead-form')
  assert.equal(await open('leads.bhuwanta.com', '/crm/leads?page=2'), 'redirect https://bhuwanta.com/crm/leads?page=2')
  assert.equal(await open('leads.bhuwanta.com', '//evil.com/x'), 'redirect https://bhuwanta.com//evil.com/x')
  assert.equal(await open('leads.bhuwanta.com', '/api/lead-form', '*/*'), 'session')
  assert.equal(await open('leads.bhuwanta.com', '/api/branding/logo', 'image/*'), 'next')
  assert.equal(await open('receipt.bhuwanta.com', '/'), 'rewrite /receipt')
  assert.equal(await open('receipt.bhuwanta.com', '/', 'text/x-component'), 'rewrite /receipt')
  assert.equal(await open('receipt.bhuwanta.com', '/projects'), 'redirect https://bhuwanta.com/projects')
  assert.equal(await open('bhuwanta.com', '/'), 'next')
  assert.equal(await open('bhuwanta.com', '/crm/leads'), 'session')
})
