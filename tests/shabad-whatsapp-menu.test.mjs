import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

// Exercise the real POST handler and signatures. No external imports, real
// environment, database, Redis, CMS, email or WhatsApp transport are accessible.
function compile(file) {
  const source = readFileSync(new URL('../src/' + file + '.ts', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  })
  const run = new Function('require', 'exports', 'process', 'fetch', 'console', outputText)
  return (imports = {}, env = {}, fetch, errors = []) => {
    const exports = {}
    run(id => {
      assert.ok(Object.hasOwn(imports, id), 'Unexpected dependency ' + id)
      return imports[id]
    }, exports, { env }, fetch, { log() {}, warn() {}, error: (...args) => errors.push(args) })
    return exports
  }
}

const createRoute = compile('app/api/whatsapp/route')
const evidence = compile('lib/whatsapp/evidence')({ 'node:crypto': await import('node:crypto') })
const county = compile('data/collaborateCounty')()
const shabad = compile('lib/shabad-plot')()
const site = shabad.shabadWhatsAppMessage(null)
const marker = '\n[Bhuwanta website source: Google Ads]'
const phone = '919000000001'
const project = { name: 'COLLABORATE COUNTY', googleMapsUrl: 'https://example.test/map' }
const select = id => ({ type: 'interactive', interactive: { type: 'list_reply', list_reply: { id } } })
const callback = select('action_callback_' + project.name)

function bot() {
  const seen = new Set()
  const state = {
    areas: ['SHABAD', 'Shadnagar'], projects: [project], hidden: false,
    session: { step: 'INIT', phone }, messages: [], alerts: [], activities: [], legacy: [], errors: [], interest: [],
  }
  const { POST } = createRoute({
    'next/server': { NextResponse: Response },
    '@/lib/whatsapp/evidence': evidence,
    '@/lib/whatsapp-templates': { applyTemplateWebhookChange: async () => false },
    '@/data/collaborateCounty': county,
    '@/lib/shabad-plot': shabad,
    '@/lib/project-visibility': { isProjectHidden: async () => state.hidden },
    '@/lib/whatsapp/state': {
      getSession: async () => structuredClone(state.session),
      setSession: async (_, session) => { state.session = structuredClone(session) },
      clearSession: async () => { state.session = { step: 'INIT', phone } },
    },
    '@/lib/whatsapp/sanity': {
      getActiveAreas: async () => state.areas,
      getProjectsByArea: async area => {
        if (state.cmsError) throw Error('offline')
        return area === 'SHABAD' ? state.projects : []
      },
      getProjectDetails: async name => state.projects.find(p => p.name === name),
    },
    '@/lib/whatsapp/crm': {
      upsertWhatsAppLead: async (_, __, text) => { state.input = text; return { id: 'test' } },
      recordShabadInterest: async (id, direct) => state.interest.push([id, direct]),
      recordIncomingWhatsApp: async (_, id, details) => {
        if (seen.has(id)) return false
        seen.add(id)
        state.evidence = details
        return true
      },
      logLeadActivity: async (_, action) => state.activities.push(action),
      triggerSalesNotification: async (_, name) => state.legacy.push(name),
    },
    '@/lib/resend': { sendContactNotification: async lead => {
      state.alerts.push(lead)
      if (state.mailError === 'throw') throw Error('offline')
      return state.mailError ? null : { id: 'offline' }
    } },
  }, { WHATSAPP_APP_SECRET: 'offline', WHATSAPP_ACCESS_TOKEN: 'test', WHATSAPP_PHONE_NUMBER_ID: '123' },
  async (_, init) => { state.messages.push(JSON.parse(init.body)); return new Response('ok') }, state.errors)

  state.send = async (input, id = String(seen.size + 1), valid = true) => {
    const message = typeof input === 'string' ? { type: 'text', text: { body: input } } : input
    const value = { messages: [{ id, from: phone, ...message }], contacts: [{ profile: { name: state.name || 'Buyer' } }] }
    const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ value }] }] })
    const signature = createHmac('sha256', 'offline').update(body).digest('hex')
    const result = await POST(new Request('https://example.test/webhook', {
      method: 'POST', body, headers: { 'x-hub-signature-256': valid ? 'sha256=' + signature : 'invalid' },
    }))
    assert.equal(result.status, valid ? 200 : 401)
  }
  return state
}

test('exact Shabad prefills skip two menus and preserve original CRM evidence without requesting a call', async () => {
  for (const greeting of [
    site, site + marker, shabad.shabadWhatsAppMessage('40'), shabad.shabadWhatsAppMessage('254') + marker,
    "Hi Bhuwanta, I'm interested in investor pricing for Collaborate County plots in Shabad. Please share details.",
    'Hi Bhuwanta, please share available plot sizes, total prices and site visit timings for Collaborate County in Shabad.',
  ]) {
    const b = bot()
    await b.send(greeting)
    assert.equal(b.input, greeting)
    assert.ok(b.evidence.includes(greeting))
    assert.equal(b.messages.length, 1)
    assert.equal(b.messages[0].interactive.header.text, 'Project Details')
    assert.equal(b.session.step, 'AWAITING_ACTION')
    assert.equal(b.session.selectedProject, project.name)
    assert.deepEqual(b.interest, [['test', true]])
    assert.deepEqual(b.activities, ['Outgoing WhatsApp Message'])
    assert.deepEqual(b.alerts, [])
  }
})

test('plain, negative, ambiguous and invalid greetings keep the original area menu', async () => {
  for (const text of ['Hi', 'Hello Shabad', 'Hi, interested in Arudra', site + ' Or another project?',
    site.replace('am interested', 'am not interested'), site + ' No calls please.', site + ' Selected plot: 39.',
    site + ' Selected plot: 255.', site + ' Selected plot: 150. No thanks.', site + marker + ' stop']) {
    const b = bot()
    await b.send(text)
    assert.equal(b.session.step, 'AWAITING_AREA', text)
    assert.deepEqual(b.interest, [])
    assert.equal(b.alerts.length, 0)
  }
})

test('inactive, hidden, ambiguous and unavailable CMS entries fall back to normal navigation', async () => {
  for (const config of [{ hidden: true }, { areas: ['Other'] }, { projects: [] }, { projects: [project, project] }, { cmsError: true }]) {
    const b = Object.assign(bot(), config)
    await b.send(site)
    assert.equal(b.session.step, 'AWAITING_AREA')
    assert.deepEqual(b.interest, [])
    assert.equal(b.alerts.length, 0)
  }
})

test('only a fresh signed callback tap sends an internal email, once, with a safe name and selected plot', async () => {
  const b = bot()
  b.name = 'Buyer\r\n<invalid> ' + 'x'.repeat(100)
  await b.send(shabad.shabadWhatsAppMessage('150') + marker)
  await b.send(callback, 'tap', false)
  await b.send({ ...callback, timestamp: '1' }, 'old')
  await b.send('action_callback_' + project.name)
  await b.send(select('action_location_' + project.name))
  assert.equal(b.alerts.length, 0)
  assert.equal(b.session.step, 'AWAITING_ACTION')
  await b.send(callback, 'tap')
  await b.send(callback, 'tap')
  assert.equal(b.alerts.length, 1)
  assert.equal(b.alerts[0].phone, '+' + phone)
  assert.equal(b.alerts[0].email, undefined)
  assert.equal(b.alerts[0].project, 'Collaborate County')
  assert.match(b.alerts[0].message, /Selected plot: 150\./)
  assert.doesNotMatch(b.alerts[0].name, /[\r\n<>]/)
  assert.ok(b.alerts[0].name.length <= 80)
  assert.equal(b.activities.filter(a => a === 'Requested Callback').length, 1)
  assert.deepEqual(b.interest, [['test', true], ['test', false]])
  assert.equal(b.session.step, 'INIT')
  assert.deepEqual(b.legacy, [])
})

test('reselecting via the usual menus clears prior plot and keeps the same callback options', async () => {
  const b = bot()
  await b.send(shabad.shabadWhatsAppMessage('150'))
  await b.send(select('action_back_to_projects_SHABAD'))
  await b.send(select('proj_' + project.name))
  assert.deepEqual(b.messages[0], b.messages[2])
  await b.send(callback)
  assert.equal(b.alerts.length, 1)
  assert.doesNotMatch(b.alerts[0].message, /Selected plot/)
})

test('hidden, mismatched and non-Shabad callbacks never issue a Shabad alert', async () => {
  for (const config of [{ hidden: true }, { projects: [] }, { cmsError: true },
    { session: { step: 'AWAITING_ACTION', selectedArea: 'SHABAD', selectedProject: 'Other' } },
    { session: { step: 'AWAITING_ACTION', selectedArea: 'Other', selectedProject: project.name } }]) {
    const b = bot()
    await b.send(site)
    Object.assign(b, config)
    await b.send(callback)
    assert.equal(b.alerts.length, 0)
  }
  const b = bot()
  b.session = { step: 'AWAITING_ACTION', selectedArea: 'Shadnagar', selectedProject: 'Arudra' }
  await b.send(select('action_callback_Arudra'))
  assert.deepEqual(b.legacy, ['Arudra'])
  assert.equal(b.alerts.length, 0)
})

test('provider failure preserves CRM callback activity and duplicate protection', async () => {
  for (const mailError of ['throw', 'null']) {
    const b = Object.assign(bot(), { mailError })
    await b.send(site)
    await b.send(callback, 'tap')
    await b.send(callback, 'tap')
    assert.equal(b.alerts.length, 1)
    assert.ok(b.activities.includes('Requested Callback'))
    assert.equal(b.errors.length, 1)
    assert.equal(b.session.step, 'INIT')
  }
})
