import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

// Modules → Access Control must be the only thing that decides what a CRM person can open.
// Runs the real permission, menu, middleware, page and action code against an in-memory database.
function load(file, imports) {
  const source = readFileSync(new URL('../src/' + file, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } })
  const exports = {}
  new Function('require', 'exports', 'process', 'console', outputText)(id => {
    assert.ok(Object.hasOwn(imports, id), `Unexpected dependency ${id} in ${file}`)
    return imports[id]
  }, exports, { env: {} }, { log() {}, error() {} })
  return exports
}
const CRM = 'app/(CRM_SOFTWARE)/crm/'
const goTo = path => { throw Object.assign(new Error('redirect'), { path }) }
const landing = async run => { try { await run(); return 'opens' } catch (e) { if (e.path) return e.path; throw e } }

function person({ role = 'Telecaller', own = {}, fromRole = {}, member = true, disabled = false } = {}) {
  const user = { id: 'u1', email: 'p@example.test', app_metadata: { crm_disabled: disabled }, user_metadata: { role } }
  const rows = o => Object.entries(o).map(([module_name, access_level]) => ({ module_name, access_level }))
  const tables = { profiles: member ? { role, email: user.email, id: user.id } : null, roles: { id: 'r1', own_leads_only: false }, user_permissions: rows(own), role_permissions: rows(fromRole) }
  const writes = []
  const client = {
    auth: { getUser: async () => ({ data: { user } }), signOut: async () => {} },
    from(table) {
      let one = false
      const q = { then: (ok, no) => Promise.resolve({ data: one ? { id: 'l1', phone: '' } : tables[table] ?? [], error: null, count: 0 }).then(ok, no) }
      for (const m of ['select', 'eq', 'in', 'or', 'ilike', 'gte', 'lte', 'order', 'range', 'limit']) q[m] = () => q
      for (const m of ['insert', 'update', 'delete', 'upsert']) q[m] = () => { writes.push(`${m} ${table}`); return q }
      q.single = () => { one = true; return q }
      q.maybeSingle = async () => ({ data: tables[table] })
      return q
    },
  }
  const server = { createClient: async () => client, createServiceClient: () => client }
  const permissions = load('lib/auth/permissions.ts', { 'next/navigation': { redirect: goTo }, '@/lib/supabase/server': server })
  return { client, server, permissions, writes }
}

const nav = load('components/dashboard/nav-items.ts', { 'lucide-react': {} })
const MODULES = nav.navigation.map(n => n.id)

async function middleware(p, path) {
  const { updateSession } = load('lib/supabase/middleware.ts', {
    '@supabase/ssr': { createServerClient: () => p.client },
    'next/server': { NextResponse: { next: () => ({ cookies: { set() {} } }), redirect: url => ({ to: url.pathname }) } },
    '@/lib/mfa/gate': {}, '@/lib/mfa/mode': {},
  })
  const url = { pathname: path, search: '', clone() { return { ...this } } }
  return (await updateSession({ nextUrl: url, headers: new Headers(), cookies: { getAll: () => [], set() {} } })).to ?? 'opens'
}

test('every module opens at View and Edit, and is refused at No Access, whatever the role is called', async () => {
  for (const role of ['Telecaller', 'Admin']) for (const id of MODULES) for (const level of ['none', 'view', 'edit']) {
    const p = person({ role, own: { [id]: level } })
    const { href } = nav.navigation.find(n => n.id === id)
    assert.equal(await middleware(p, href), 'opens', `${role} is redirected away from ${href}`)
    assert.equal(await landing(() => p.permissions.requireAccess(id)), level === 'none' ? '/crm/unauthorized' : 'opens', `${id} ${level}`)
    const canEdit = await p.permissions.requireCrmAction(id, 'edit').then(() => true, () => false)
    assert.equal(canEdit, level === 'edit', `${id} ${level} edit`)
    const menu = nav.visibleNavigation(await p.permissions.getEffectivePermissions()).map(n => n.id)
    // Call Recordings at View plays from the Leads page; its own menu needs Edit.
    const { needs } = nav.navigation.find(n => n.id === id)
    assert.deepEqual(menu, level === 'none' || (needs === 'edit' && level === 'view') ? [] : [id])
  }
})

test('a setting for one person beats the role, in both directions', async () => {
  const p = person({ own: { leads: 'none', projects: 'edit' }, fromRole: { leads: 'edit', projects: 'view', reports: 'view' } })
  const map = await p.permissions.getEffectivePermissions()
  assert.deepEqual([map.leads, map.projects, map.reports, map.users], ['none', 'edit', 'view', 'none'])
})

test('Super Admin gets edit on everything; outsiders and disabled accounts get nothing', async () => {
  const all = await person({ role: 'Super Admin' }).permissions.getEffectivePermissions()
  for (const id of MODULES) assert.equal(all[id], 'edit')
  for (const p of [person({ member: false, own: { leads: 'edit' } }), person({ disabled: true, own: { leads: 'edit' } })]) {
    assert.deepEqual(await p.permissions.getEffectivePermissions(), {})
    assert.equal(await middleware(p, '/crm/leads'), '/crm/login')
  }
})

test('/crm opens the dashboard, else the first page the person has, and never loops', async () => {
  const at = async own => {
    const p = person({ own })
    const page = load(CRM + 'page.tsx', {
      'next/navigation': { redirect: goTo }, '@/lib/auth/permissions': p.permissions, '@/components/dashboard/nav-items': nav,
      './DashboardClient': { default: () => null }, 'react/jsx-runtime': { jsx: () => null },
    })
    return landing(() => page.default())
  }
  assert.equal(await at({ dashboard: 'view', leads: 'edit' }), 'opens')
  assert.equal(await at({ leads: 'edit' }), '/crm/leads')
  assert.equal(await at({ settings: 'view' }), '/crm/settings')
  assert.equal(await at({}), '/crm/unauthorized')
  assert.equal(await middleware(person(), '/crm/login'), '/crm')
  assert.equal(await middleware(person(), '/crm/unauthorized'), 'opens')
})

test('lead actions follow Leads access, and only the Super Admin can delete', async () => {
  const id = '00000000-0000-4000-8000-000000000001'
  const form = new FormData(); form.set('name', 'A'); form.set('email', 'a@example.test')
  const run = async options => {
    const p = person(options)
    const a = load(CRM + 'leads/actions.ts', {
      '@/lib/supabase/server': p.server, '@/lib/phone-input': { canonicalPhoneNumber: () => '' }, './assign-actions': {}, 'next/cache': { revalidatePath() {} }, '@/lib/auth/permissions': p.permissions, '@/lib/auth/lead-access': { canSeeLead: async () => true }, '@/lib/lead-sources': {},
    })
    for (const call of [() => a.createLead(form), () => a.updateLead(id, form), () => a.updateLeadStatus(id, 'new'), () => a.deleteLead(id), () => a.deleteMultipleLeads([id]), () => a.addMetaForm('1')]) await call()
    return p.writes
  }
  assert.deepEqual(await run({ own: {} }), [])
  assert.deepEqual(await run({ own: { leads: 'view' } }), [])
  assert.deepEqual(await run({ own: { leads: 'edit' } }), ['insert leads', 'update leads', 'update leads'])
  assert.deepEqual(await run({ role: 'Super Admin' }), ['insert leads', 'update leads', 'update leads', 'delete leads', 'delete leads', 'insert meta_forms'])
})

test('WhatsApp chats stay on Leads behind their own access; the separate page is gone', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
  assert.ok(!nav.navigation.some(n => n.id === 'whatsapp'))
  assert.match(read('src/' + CRM + 'leads/LeadsView.tsx'), /canViewWhatsapp=\{access\.whatsapp === 'view'/)
  assert.match(read('src/' + CRM + 'modules/components/AccessControl.tsx'), /id: 'whatsapp'/)
  assert.match(read('next.config.ts'), /source: '\/crm\/whatsapp', destination: '\/crm\/leads'/)
})

test('Modules opens for someone without Users access', async () => {
  const p = person({ own: { modules: 'view' } })
  const usersOnly = async () => { await p.permissions.requireCrmAction('users', 'view'); return {} }
  const list = async () => ({ data: [] })
  const page = load(CRM + 'modules/page.tsx', {
    './ModulesClient': {}, '@/lib/otp-config': { getOtpDownloadEnabled: async () => true }, '@/lib/auth/permissions': p.permissions,
    './actions': { getReportRecipients: list, getWaRecipients: list, getLeadStatuses: list, getAlertRecipients: list },
    './lead-sources-actions': { getLeadSources: list }, './lead-agents-actions': { getLeadAgents: list }, './templates-actions': { getMessageTemplates: list },
    '@/lib/whatsapp/ai/switch': { getSmartBotEnabled: async () => false }, '@/lib/whatsapp/ai/key': { getGroqKeyInfo: async () => ({ from: null, last4: '' }) }, '@/lib/whatsapp/ai/quota': { getQuota: async () => [] },
    '../users/actions': { getRoles: usersOnly, listAdminUsers: usersOnly }, 'react/jsx-runtime': { jsx: () => null },
  })
  assert.equal(await landing(() => page.default()), 'opens')
})
