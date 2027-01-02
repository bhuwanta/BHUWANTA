import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import ts from 'typescript'

// An agent or director connects their own Facebook: they see those pages and leads, and nothing the office connected.
// Real permission, action, connect, lead-saving and route code; the database and Facebook are stand-ins.
const require = createRequire(import.meta.url)
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const ACTIONS = 'src/app/(CRM_SOFTWARE)/crm/meta/actions.ts'
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const [BOSS, AGENT, MARKETER, OTHER] = [uuid(1), uuid(2), uuid(3), uuid(4)]
const [OFFICE, OWN] = [uuid(11), uuid(12)] // Meta clients (connected pages)
const [OFFICE_FORM, OWN_FORM] = [uuid(21), uuid(22)]
const NAME = uuid(31) // the agent's name in Modules → Agent Names
process.env.CRON_SECRET = 'test-secret'
process.env.META_APP_ID = '1'

function crm(userId, { meta = 'edit', fail = () => false, facebook = { id: 'fb-new', name: 'New Person' } } = {}) {
  const tables = {
    profiles: [{ id: BOSS, role: 'Super Admin' }, { id: AGENT, role: 'Agents' }, { id: OTHER, role: 'Agents' }, { id: MARKETER, role: 'Marketing' }],
    roles: [{ id: 'r-a', name: 'Agents', own_leads_only: true }, { id: 'r-m', name: 'Marketing', own_leads_only: false }],
    role_permissions: ['r-a', 'r-m'].map((role_id) => ({ role_id, module_name: 'meta', access_level: meta })), user_permissions: [],
    lead_agents: [{ id: NAME, name: 'Asha', user_id: AGENT, removed_at: null, created_at: '1' }], lead_assignments: [],
    meta_accounts: [{ id: 'acc-office', fb_user_id: 'fb-office', connected_by: BOSS }, { id: 'acc-own', fb_user_id: 'fb-own', connected_by: AGENT }],
    meta_clients: [{ id: OFFICE, name: 'Office Page' }, { id: OWN, name: 'Asha Homes' }],
    project_integrations: [
      { project_id: OFFICE, page_id: 'p-office', page_name: 'Office Page', access_token: 'T1', is_connected: true, meta_account_id: 'acc-office' },
      { project_id: OWN, page_id: 'p-own', page_name: 'Asha Homes', access_token: 'T2', is_connected: true, meta_account_id: 'acc-own' },
    ],
    meta_forms: [{ id: OFFICE_FORM, form_id: '900', project_id: OFFICE, is_active: true, status: 'ACTIVE' }, { id: OWN_FORM, form_id: '901', project_id: OWN, is_active: true, status: 'ACTIVE' }],
    client_connect_tokens: [], projects: [{ id: uuid(41), name: 'Arudra' }], leads: [], lead_activities: [],
  }
  const writes = [], given = [], synced = []; let ids = 100
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: userId, email: '', app_metadata: {} } } }) },
    rpc: async (name, args) => { given.push([name, args]); return { error: null } },
    from(name) {
      const tests = []; let kind = '', change = null, key = null
      const q = {}
      const add = (f) => { tests.push(f); return q }
      Object.assign(q, {
        eq: (c, v) => add((r) => r[c] === v), in: (c, v) => add((r) => v.includes(r[c])), is: (c, v) => add((r) => (r[c] ?? null) === v), not: (c) => add((r) => r[c] != null), gt: () => q,
        ilike: (c, p) => add((r) => new RegExp(p.replace(/%/g, '.*')).test(r[c] || '')), or: () => add(() => false), 'select': () => q, order: () => q, limit: () => q,
        insert: (b) => { kind = 'insert'; change = b; return q }, update: (b) => { kind = 'update'; change = b; return q }, delete: () => { kind = 'delete'; return q },
        upsert: (b, o) => { kind = 'upsert'; change = b; key = o.onConflict; return q },
      })
      const run = () => {
        if (fail(name, kind || 'select')) return { data: null, error: { message: 'no answer' } }
        let hit = tables[name].filter((r) => tests.every((f) => f(r)))
        if (kind) writes.push(`${kind} ${name}`)
        if (kind === 'insert') { hit = [change].flat().map((r) => ({ id: `new-${ids++}`, ...r })); tables[name].push(...hit) }
        if (kind === 'upsert') hit = [change].flat().map((row) => {
          const old = tables[name].find((r) => r[key] === row[key])
          if (old) return Object.assign(old, row)
          tables[name].push({ id: `new-${ids++}`, ...row }); return tables[name].at(-1)
        })
        if (kind === 'update') hit.forEach((r) => Object.assign(r, change))
        if (kind === 'delete') tables[name] = tables[name].filter((r) => !hit.includes(r))
        return { data: hit.map((r) => ({ ...r })), error: null, count: hit.length }
      }
      q.maybeSingle = async () => { const r = run(); return { ...r, data: r.data?.[0] ?? null } }
      q.single = q.maybeSingle
      q.then = (ok, no) => Promise.resolve(run()).then(ok, no)
      return q
    },
  }
  const mocks = {
    '@/lib/supabase/server': { createClient: async () => client, createServiceClient: () => client },
    'next/navigation': { redirect: (path) => { throw Object.assign(new Error('redirect'), { path }) } },
    'next/cache': { revalidatePath() {} }, 'next/headers': {},
    'next/server': { NextResponse: { redirect: (to) => ({ to: decodeURIComponent(String(to)) }) } },
    '@/lib/meta': {
      fetchPageLeadForms: async (id) => ({ success: true, forms: [{ id: `form-of-${id}`, name: 'Form', status: 'ACTIVE' }] }),
      subscribePageToLeadgenWebhook: async () => ({ success: true }), fetchFormQuestions: async () => [],
      fetchHistoricalLeads: async (formId) => { synced.push(formId); return { success: true, leads: [] } },
      debugMetaAccessToken: async () => ({ isValid: true }), checkPageLeadgenSubscription: async () => ({ subscribed: true }),
      formatMetaCustomFields: () => '', buildLabeledAnswers: () => [],
      exchangeCodeForPermanentPageTokens: async () => ({ success: true, userToken: 'U', pages: [{ id: 'p-new', name: 'New Page', access_token: 'T3' }] }),
    },
    '@/lib/meta-login-alert': { LOGIN_ENDED: 190, reportLostLogin: async () => {} },
    '@/lib/meta-config-server': { getRequestSiteUrl: async () => 'https://x' },
  }
  const cache = new Map()
  const fetchMe = async () => ({ json: async () => facebook })
  const load = (path) => {
    if (cache.has(path)) return cache.get(path)
    const { outputText } = ts.transpileModule(readFileSync(resolve(root, path), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true } })
    const exports = {}; cache.set(path, exports)
    new Function('require', 'exports', 'console', 'fetch', outputText)((n) => mocks[n] ?? (n.startsWith('@/') ? load(`src/${n.slice(2)}.ts`) : n.startsWith('./') ? load(`${dirname(path)}/${n.slice(2)}.ts`) : require(n)), exports, { log() {}, error() {}, warn() {} }, fetchMe)
    return exports
  }
  return { tables, writes, given, synced, client, load, actions: load(ACTIONS), direct: load('src/lib/meta-direct.ts') }
}
const row = (c, table, id, key = 'id') => c.tables[table].find((r) => r[key] === id)

test('the Meta page lists only the pages a limited person connected; everyone else still sees all', async () => {
  const names = async (c) => (await c.actions.getProjectsWithFormCounts()).data.map((p) => p.name)
  assert.deepEqual(await names(crm(AGENT)), ['Asha Homes'])
  assert.deepEqual(await names(crm(OTHER)), [], 'nothing connected yet')
  assert.deepEqual(await names(crm(BOSS)), ['Office Page', 'Asha Homes'])
  assert.deepEqual(await names(crm(MARKETER)), ['Office Page', 'Asha Homes'])
  assert.deepEqual(await names(crm(AGENT, { meta: 'none' })), [], 'closed unless Meta is ticked for the role')
  const c = crm(AGENT)
  await c.actions.refreshMetaStatuses()
  assert.equal(row(c, 'project_integrations', OFFICE, 'project_id').last_synced_at, undefined, 'the office page is not even checked')
  assert.ok(row(c, 'project_integrations', OWN, 'project_id').last_synced_at)
})

test('a limited person cannot open or change a page someone else connected', async () => {
  const c = crm(AGENT); const a = c.actions
  const before = JSON.stringify(c.tables)
  const refused = [
    await a.getProjectMetaForms(OFFICE), await a.syncProjectMetaForms(OFFICE), await a.syncHistoricalMetaLeads(OFFICE), await a.disconnectMetaIntegration(OFFICE),
    await a.setMetaFormImportAction(OFFICE_FORM, false), await a.setMetaFormProjectAction(OFFICE_FORM, null), await a.setMetaFormImportAction(uuid(99), false),
  ]
  for (const r of refused) { assert.equal(r.success, false); assert.match(r.error, /you connected yourself/) }
  assert.match((await a.checkMetaDiagnostics(OFFICE)).message, /you connected yourself/)
  // Office work stays with the office, even for their own page
  for (const r of [await a.createProject({ name: 'X', client_name: 'Y', phone_numbers: [] }), await a.updateProject(OWN, { name: 'X', client_name: 'Y', phone_numbers: [] }), await a.deleteProject(OWN), await a.generateClientConnectLink(OWN), await a.addManualMetaForm(OWN, '900')]) {
    assert.match(r.error, /you connected yourself/)
  }
  assert.equal(JSON.stringify(c.tables), before); assert.deepEqual(c.writes, [])
})

test('the form list in the Leads actions covers every page, so it stays closed to a limited person', async () => {
  const LEADS = 'src/app/(CRM_SOFTWARE)/crm/leads/actions.ts'
  const c = crm(AGENT); const a = c.load(LEADS)
  for (const r of [await a.getMetaForms(), await a.addMetaForm('902'), await a.deleteMetaForm(OFFICE_FORM), await a.updateMetaFormName(OFFICE_FORM, 'X')]) assert.match(r.error, /do not have permission/)
  assert.deepEqual(c.writes, [])
  assert.equal((await crm(MARKETER).load(LEADS).getMetaForms()).data.length, 2, 'everyone else as before')
})

test('a limited person manages their own page; a form of another page is never read through it', async () => {
  const c = crm(AGENT); const a = c.actions
  assert.deepEqual((await a.getProjectMetaForms(OWN)).forms.map((f) => f.form_id), ['901'])
  assert.equal((await a.setMetaFormImportAction(OWN_FORM, false)).success, true)
  assert.equal(row(c, 'meta_forms', OWN_FORM).is_active, false)
  assert.equal((await a.syncHistoricalMetaLeads(OWN, '900')).success, false)
  assert.equal((await a.syncHistoricalMetaLeads(OWN, '901')).success, true)
  assert.deepEqual(c.synced, ['901'])
  assert.equal((await a.disconnectMetaIntegration(OWN)).success, true)
  assert.deepEqual(c.tables.project_integrations.map((p) => p.project_id), [OFFICE])
})

test('connecting never takes over what someone else connected', async () => {
  const connect = (c, who, pages, ownOnly = true) => c.direct.connectDirectAccount({ userToken: 'U', connectedBy: who, ownOnly, pages: pages.map((id) => ({ id, name: id, access_token: 'NEW' })) })
  // The office's Facebook account
  let c = crm(AGENT, { facebook: { id: 'fb-office', name: 'Office' } })
  assert.match((await connect(c, AGENT, ['p-office'])).error, /already connected in the CRM by someone else/)
  assert.equal(row(c, 'meta_accounts', 'acc-office').connected_by, BOSS); assert.deepEqual(c.writes, [])
  // Their own new account that also manages the office's page
  c = crm(AGENT)
  let res = await connect(c, AGENT, ['p-office', 'p-new'])
  assert.deepEqual([res.connected, res.taken, res.success], [['p-new'], ['p-office'], true])
  assert.deepEqual([row(c, 'project_integrations', 'p-office', 'page_id').access_token, row(c, 'project_integrations', 'p-office', 'page_id').meta_account_id], ['T1', 'acc-office'])
  assert.deepEqual((await c.actions.getProjectsWithFormCounts()).data.map((p) => p.name), ['Asha Homes', 'p-new'])
  assert.match((await connect(crm(AGENT), AGENT, ['p-office'])).error, /Already connected in the CRM by someone else: p-office/)
  // Unclear who connected what: nothing is saved
  c = crm(AGENT, { fail: (t, k) => t === 'meta_accounts' && k === 'select', facebook: { id: 'fb-office', name: 'Office' } })
  assert.ok((await connect(c, AGENT, ['p-office'])).error); assert.deepEqual(c.writes, [])
  // The office logs an agent's account in again for them: it stays the agent's
  c = crm(BOSS, { facebook: { id: 'fb-own', name: 'Asha' } })
  res = await connect(c, BOSS, ['p-own'], false)
  assert.equal(res.success, true)
  assert.deepEqual([row(c, 'meta_accounts', 'acc-own').connected_by, row(c, 'project_integrations', 'p-own', 'page_id').access_token], [AGENT, 'NEW'])
})

test('a new lead goes to the agent whose page it came through, and only then', async () => {
  const save = async (clientId, phone, change = () => {}) => {
    const c = crm(BOSS); change(c)
    const { ingestMetaLead } = c.load('src/lib/meta-ingest.ts')
    const r = await ingestMetaLead(c.client, { lead: { leadId: '55', fullName: 'Buyer', phoneNumber: phone, rawFieldData: {} }, formId: '901', projectId: clientId, projectName: 'x', origin: 'lead' })
    return { outcome: r.outcome, given: c.given.map(([name, a]) => [name, a.p_leads[0] === r.leadId, a.p_agents[0], a.p_move]) }
  }
  assert.deepEqual(await save(OWN, '9876543210'), { outcome: 'inserted', given: [['crm_assign_leads', true, NAME, false]] })
  assert.deepEqual(await save(OWN, '<test lead: dummy data for phone_number>'), { outcome: 'inserted', given: [['crm_assign_leads', true, NAME, false]] }, 'Meta’s own test lead')
  assert.deepEqual(await save(OFFICE, '9876543210'), { outcome: 'inserted', given: [] })
  assert.deepEqual(await save(null, '9876543210'), { outcome: 'inserted', given: [] })
  assert.deepEqual(await save(OWN, '9876543210', (c) => { c.tables.lead_agents[0].removed_at = 'yesterday' }), { outcome: 'inserted', given: [] })
  assert.deepEqual(await save(OWN, '98765 43210', (c) => c.tables.leads.push({ id: 'old', phone: '+919876543210' })), { outcome: 'appended', given: [] }, 'a repeat enquiry stays with whoever has the lead')
})

test('the Connect button: the Super Admin and agents with a name; asked again when Facebook sends them back', async () => {
  const at = (path) => new Request(`https://bhuwanta.com${path}`, { headers: { host: 'bhuwanta.com' } })
  const press = async (c) => (await c.load('src/app/api/auth/meta/connect/route.ts').GET(at('/api/auth/meta/connect'))).to
  const back = async (c, state) => (await c.load('src/app/api/auth/meta/callback/route.ts').GET(at(`/api/auth/meta/callback?code=C&state=${encodeURIComponent(state)}`))).to
  for (const who of [BOSS, AGENT]) assert.match(await press(crm(who)), /^https:\/\/www\.facebook\.com\//)
  assert.match(await press(crm(MARKETER)), /Only the Super Admin/)
  assert.match(await press(crm(AGENT, { meta: 'view' })), /Only the Super Admin/)
  assert.match(await press(crm(OTHER)), /no agent name yet/)

  const state = (who) => crm(who).load('src/lib/meta-direct-state.ts').signDirectState(who)
  let c = crm(AGENT)
  assert.match(await back(c, state(AGENT)), /meta_connected=1/)
  assert.equal(c.tables.meta_accounts.at(-1).connected_by, AGENT)
  for (const [who, started] of [[OTHER, AGENT], [AGENT, BOSS], [OTHER, OTHER], [MARKETER, MARKETER]]) {
    c = crm(who)
    assert.match(await back(c, state(started)), /meta_error=/); assert.deepEqual(c.writes, [])
  }
})
