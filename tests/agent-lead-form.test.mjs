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

function api({ existing = [], insertError = null, allowed = true, agents = ['Suresh'], agentError = null, projects = async () => [{ name: 'ARUDRA ', location: 'Kothur' }] } = {}) {
  const saved = [], limited = []
  const agentQuery = { select: () => ({ eq: (_, name) => ({ is: () => ({ limit: async () => ({ data: agents.filter(a => a === name).map(id => ({ id })), error: agentError }) }) }) }) }
  const query = { select: () => query, eq: () => query, is: () => query, gte: () => query, limit: async () => ({ data: existing }) }
  const { POST } = load('src/app/api/lead-form/route.ts', {
    'next/server': { NextResponse: { json: (body, options) => ({ body, status: options?.status || 200 }) } },
    '@/lib/lead-projects': { getLeadProjects: projects },
    '@/lib/redis': { agentLeadRateLimiter: { limit: async ip => { limited.push(ip); return { success: allowed } } } },
    '@/lib/supabase/server': { createServiceClient: () => ({ from: table => table === 'lead_agents' ? agentQuery : ({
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
    name: 'Ravi Kumar', phone: '9876543210', email: 'ravi@example.com', message: 'Wants 200 sq yds\nCall after 6', project: null, location: null,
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

test('only an agent name from the CRM list is accepted', async () => {
  const removed = api({ agents: ['Lakshmi'] })
  const response = await removed.send(good)
  assert.equal(response.status, 400)
  assert.deepEqual(Object.keys(response.body.errors), ['agent'])
  assert.equal(removed.saved.length, 0)
  const broken = api({ agentError: new Error('database down') })
  assert.equal((await broken.send(good)).status, 500)
  assert.equal(broken.saved.length, 0)
})

test('the chosen project and its area are saved; a project not on the list is refused', async () => {
  const { send, saved } = api()
  assert.equal((await send({ ...good, project: 'ARUDRA ' })).status, 200)
  assert.equal(saved[0].row.project, 'ARUDRA ')
  assert.equal(saved[0].row.location, 'Kothur')
  const response = await send({ ...good, project: 'Made Up County' })
  assert.equal(response.status, 400)
  assert.deepEqual(Object.keys(response.body.errors), ['project'])
  assert.equal(saved.length, 1)
})

test('a lead is not lost when the project list cannot be read', async () => {
  const { send, saved } = api({ projects: async () => { throw new Error('Sanity down') } })
  assert.equal((await send({ ...good, project: 'ARUDRA ' })).status, 200)
  assert.equal(saved[0].row.project, 'ARUDRA ')
  assert.equal(saved[0].row.location, null)
})

function agentActions({ mayEdit = true, insertError = null, broughtBack = [] } = {}) {
  const calls = []
  const actions = load('src/app/(CRM_SOFTWARE)/crm/modules/lead-agents-actions.ts', {
    'next/cache': { revalidatePath() {} },
    '@/lib/auth/permissions': { requireCrmAction: async (module, level) => { calls.push(['access', module, level]); if (!mayEdit) throw new Error('No access') } },
    '@/lib/supabase/server': { createServiceClient: () => ({ from: () => ({
      insert: async row => { calls.push(['insert', row]); return { error: insertError } },
      update: row => ({
        eq: async (_, id) => { calls.push(['remove', id, !!row.removed_at]); return { error: null } },
        ilike: (_, name) => ({ not: () => ({ select: async () => { calls.push(['bring back', name, row.removed_at]); return { data: broughtBack, error: null } } }) }),
      }),
    }) }) },
  })
  return { ...actions, calls }
}

test('agent names are added and removed only by people who can edit Modules', async () => {
  const ok = agentActions()
  assert.deepEqual(await ok.createLeadAgent('  Suresh   Kumar '), { success: true })
  assert.deepEqual(await ok.deleteLeadAgent('a1'), { success: true })
  assert.deepEqual(ok.calls, [['access', 'modules', 'edit'], ['insert', { name: 'Suresh Kumar' }], ['access', 'modules', 'edit'], ['remove', 'a1', true]])
  assert.equal((await ok.createLeadAgent('  ')).success, false)
  assert.equal((await ok.createLeadAgent('x'.repeat(101))).success, false)

  const no = agentActions({ mayEdit: false })
  assert.equal((await no.createLeadAgent('Suresh')).success, false)
  assert.equal((await no.deleteLeadAgent('a1')).success, false)
  assert.ok(no.calls.every(([kind]) => kind === 'access'))

  assert.match((await agentActions({ insertError: { code: '23505' } }).createLeadAgent('suresh')).error, /already/)
  const back = agentActions({ insertError: { code: '23505' }, broughtBack: [{ id: 'a1' }] })
  assert.deepEqual(await back.createLeadAgent('A_b 100%'), { success: true })
  assert.deepEqual(back.calls.at(-1), ['bring back', 'A\\_b 100\\%', null])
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
  assert.equal(await open('crm.bhuwanta.com', '/'), 'redirect https://bhuwanta.com/crm/login')
  assert.equal(await open('CRM.bhuwanta.com', '/crm/leads?page=2'), 'redirect https://bhuwanta.com/crm/leads?page=2')
  assert.equal(await open('crm.bhuwanta.com', '//evil.com/x'), 'redirect https://bhuwanta.com//evil.com/x')
  assert.equal(await open('bhuwanta.com', '/'), 'next')
  assert.equal(await open('bhuwanta.com', '/crm/leads'), 'session')
})

test('the Agent filter on Leads asks only for that agent, together with the other filters', async () => {
  const asked = []
  const query = new Proxy({}, { get: (_, method) => method === 'then'
    ? resolve => resolve({ data: [], error: null, count: 0 })
    : (...args) => { asked.push([method, ...args]); return query } })
  const { getLeads } = load('src/app/(CRM_SOFTWARE)/crm/leads/actions.ts', new Proxy({
    '@/lib/supabase/server': { createClient: async () => ({ from: () => query }), createServiceClient: () => ({ from: () => query }) },
  }, {
    getOwnPropertyDescriptor: (t, k) => ({ configurable: true, enumerable: true, value: t[k] ?? {} }),
    get: (t, k) => t[k] ?? new Proxy({}, { get: (_, name) => name === '__esModule' ? undefined : async () => undefined }),
  }))
  await getLeads(1, 50, { agent: 'Rama Krishna', status: 'new' })
  assert.ok(asked.some(a => a[0] === 'eq' && a[1] === 'referred_by' && a[2] === 'Rama Krishna'))
  assert.ok(asked.some(a => a[0] === 'eq' && a[1] === 'status' && a[2] === 'new'))
  asked.length = 0
  await getLeads(1, 50, { status: 'new' })
  assert.ok(!asked.some(a => a[1] === 'referred_by'))
})

function leadActions({ listed = ['Rama Krishna'], current = null, superAdmin = true } = {}) {
  const saved = []
  const agents = { select: () => ({ eq: (_, name) => ({ is: () => ({ limit: async () => ({ data: listed.filter(n => n === name) }) }) }) }) }
  const leads = { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { referred_by: current } }) }) }) }
  const write = row => { saved.push(row); return { select: async () => ({ data: [row], error: null }), eq: () => ({ select: async () => ({ data: [row], error: null }) }) } }
  const a = load('src/app/(CRM_SOFTWARE)/crm/leads/actions.ts', {
    'next/cache': { revalidatePath() {} }, '@/lib/auth/permissions': { requireCrmAction: async () => ({ isSuperAdmin: superAdmin }) },
    '@/lib/supabase/server': {
      createServiceClient: () => ({ from: table => table === 'lead_agents' ? agents : leads }),
      createClient: async () => ({ from: () => ({ insert: ([row]) => write(row), update: write }) }),
    },
  })
  const form = values => { const f = new FormData(); for (const [k, v] of Object.entries({ name: 'Ravi', email: '', phone: '9876543210', ...values })) f.set(k, v); return f }
  return { ...a, saved, form }
}

test('any lead can be given to an agent, moved or unassigned, also without an email', async () => {
  const c = leadActions({ current: 'Old Agent' })
  assert.ok((await c.updateLead('1', c.form({ agent: 'Rama Krishna' }))).success)
  assert.equal(c.saved.at(-1).referred_by, 'Rama Krishna'); assert.equal(c.saved.at(-1).email, '')
  assert.ok((await c.updateLead('1', c.form({ agent: '' }))).success)
  assert.equal(c.saved.at(-1).referred_by, null)
  assert.ok((await c.updateLead('1', c.form({ agent: 'Old Agent' }))).success, 'editing a note must not lose a removed agent')
  assert.ok((await c.updateLead('1', c.form({}))).success)
  assert.ok(!('referred_by' in c.saved.at(-1)), 'a page opened before this update does not clear the agent')
  assert.ok((await c.createLead(c.form({ agent: 'Rama Krishna' }))).success)
  const count = c.saved.length
  assert.match((await c.updateLead('1', c.form({ agent: 'Nobody' }))).error, /not in the list/)
  assert.match((await c.createLead(c.form({ agent: 'Old Agent' }))).error, /not in the list/)
  assert.match((await c.updateLead('1', c.form({ phone: '' }))).error, /phone number or an email/)
  assert.equal(c.saved.length, count)
})

test('only the Super Admin gives a lead to an agent; for a telecaller the lead keeps the agent it has', async () => {
  const c = leadActions({ current: 'Rama Krishna', superAdmin: false })
  assert.ok((await c.updateLead('1', c.form({ agent: 'Rama Krishna', message: 'Called' }))).success)
  assert.ok((await c.updateLead('1', c.form({ agent: '' }))).success)
  assert.ok(c.saved.every(row => !('referred_by' in row)))
  assert.ok((await c.createLead(c.form({ agent: 'Rama Krishna' }))).success)
  assert.equal(c.saved.at(-1).referred_by, null)
})
