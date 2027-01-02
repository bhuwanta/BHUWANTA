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
const links = compile('lib/project-links')({ '@/lib/project-contact-visibility': compile('lib/project-contact-visibility')() })
const project = { name: 'COLLABORATE COUNTY', location: 'SHABAD', area: 'Shabad ', googleMapsUrl: 'https://example.test/map' }
const arudra = { name: 'ARUDRA EXOTICA EARTHSTAY VILLAS', location: 'Banglore Highway near to Kothur', area: 'Bangalore Highway', brochureUrl: 'https://example.test/arudra.pdf' }
const vaibhav = { name: 'VAIBHAV COUNTY ', location: 'SADASHIVPET ', area: 'Mumbai Highway', googleMapsUrl: 'https://example.test/v' }
const select = id => ({ type: 'interactive', interactive: { type: 'list_reply', list_reply: { id } } })
const callback = select('action_callback_' + project.name)

function checkCountyReply(message, plot) {
  const { body, action } = message.interactive
  assert.ok(body.text.length < 1024)
  assert.match(body.text, /Collaborate County, Shabad/)
  assert.match(body.text, /Plots from 150 to 731 sq yd\. Common sizes are 150, 167 and 200 sq yd\./)
  assert.match(body.text, /For price details[^\n]*, please contact our team\./)
  assert.doesNotMatch(body.text, /₹|25,?999|lakh/i)
  assert.match(body.text, /More details and site visit/)
  const visit = body.text.split('\n').find(line => line.startsWith('https://bhuwanta.com/'))
  assert.equal(visit, 'https://bhuwanta.com/shabad-open-plots?via=whatsapp' + (plot ? '&plot=' + plot : '') + '#site-visit')
  if (plot) assert.ok(body.text.includes('of Plot ' + plot + ','))
  assert.doesNotMatch(body.text, /Google Ads|website source|visit confirmed/i)
  assert.ok(action.sections[0].rows.some(row => row.id === 'action_callback_' + project.name))
}

function checkList(message) {
  assert.equal(message.interactive.header.text, 'Bhuwanta Developers')
  assert.equal(message.interactive.action.button, 'Select Project')
  const rows = message.interactive.action.sections[0].rows
  assert.deepEqual(rows.map(row => [row.title, row.description]), [
    ['Arudra Exotica Earthstay', 'Bangalore Highway near to Kothur'],
    ['Collaborate County', 'Shabad'],
    ['Vaibhav County', 'Sadashivpet, Mumbai Highway'],
  ].filter(([title]) => rows.some(row => row.title === title)))
  assert.ok(rows.length)
}

function bot() {
  const seen = new Set()
  const state = {
    projects: [arudra, project, vaibhav], hidden: false,
    session: { step: 'INIT', phone }, messages: [], alerts: [], activities: [], errors: [], interest: [], choices: [],
  }
  const { POST } = createRoute({
    'next/server': { NextResponse: Response },
    '@/lib/whatsapp/evidence': evidence,
    '@/lib/whatsapp-templates': { applyTemplateWebhookChange: async () => false },
    '@/data/collaborateCounty': county,
    '@/lib/shabad-plot': shabad,
    '@/lib/project-links': links,
    '@/lib/project-visibility': { isProjectHidden: async () => state.hidden },
    '@/lib/whatsapp/state': {
      getSession: async () => structuredClone(state.session),
      setSession: async (_, session) => { state.session = structuredClone(session) },
      clearSession: async () => { state.session = { step: 'INIT', phone } },
    },
    '@/lib/whatsapp/sanity': {
      getActiveProjects: async () => {
        if (state.cmsError) throw Error('offline')
        return state.projects
      },
      getProjectDetails: async name => state.projects.find(p => p.name === name),
    },
    // Smart bot off: the menu bot must work exactly as before.
    '@/lib/whatsapp/ai/switch': { getSmartBotEnabled: async () => false },
    '@/lib/whatsapp/ai/live': { CALL_ME_ID: 'ai_call_', runSmartBot: async () => { throw Error('must not run') } },
    '@/lib/whatsapp/report-log': { applyReportStatuses: async () => {} },
    '@/lib/whatsapp/crm': {
      recordWhatsAppNotice: async () => {},
      getLeadContext: async () => ({ referredBy: state.agent }),
      upsertWhatsAppLead: async (_, __, text) => { state.input = text; return { id: 'test' } },
      recordShabadInterest: async (id, direct) => state.interest.push([id, direct]),
      recordIncomingWhatsApp: async (_, id, details) => {
        if (seen.has(id)) return false
        seen.add(id)
        state.evidence = details
        return true
      },
      recordProjectChoice: async (_, name, area) => state.choices.push([name, area]),
      logLeadActivity: async (_, action) => state.activities.push(action),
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
    checkCountyReply(b.messages[0], greeting.match(/Selected plot: (\d+)/)?.[1])
    assert.equal(b.session.step, 'AWAITING_ACTION')
    assert.equal(b.session.selectedProject, project.name)
    assert.deepEqual(b.interest, [['test', true]])
    assert.deepEqual(b.activities, ['Outgoing WhatsApp Message'])
    assert.deepEqual(b.alerts, [])
  }
})

test('a buyer can ask for a size in the current Shabad chat without consenting to a phone call', async () => {
  const b = bot()
  await b.send(site)
  await b.send('price?')
  checkCountyReply(b.messages[1])
  await b.send('167 sq yd')
  const reply = b.messages[2].interactive.body.text
  assert.match(reply, /For price details of a 167 sq yd plot, please contact our team/)
  assert.doesNotMatch(reply, /₹|Which size/)
  assert.ok(reply.includes('?via=whatsapp&size=167#site-visit'))
  assert.deepEqual(b.interest, [['test', true]])
  assert.equal(b.alerts.length, 0)
  await b.send(callback)
  assert.equal(b.alerts.length, 1)
  assert.match(b.alerts[0].message, /Preferred size: 167 sq yd/)
})

test('a price follow-up cannot replace a plot reference or quote another project', async () => {
  const b = bot()
  await b.send(shabad.shabadWhatsAppMessage('150'))
  await b.send('cost')
  checkCountyReply(b.messages[1], '150')
  b.session.selectedProject = 'Arudra'
  await b.send('167')
  assert.doesNotMatch(JSON.stringify(b.messages[2]), /₹|#site-visit/)
  assert.deepEqual(b.alerts, [])
})

test('plain, negative, ambiguous and invalid greetings get the project list', async () => {
  for (const text of ['Hi', 'Hello Shabad', 'Hi, interested in Arudra', site + ' Or another project?',
    site.replace('am interested', 'am not interested'), site + ' No calls please.', site + ' Selected plot: 39.',
    site + ' Selected plot: 255.', site + ' Selected plot: 150. No thanks.', site + marker + ' stop']) {
    const b = bot()
    await b.send(text)
    assert.equal(b.session.step, 'AWAITING_PROJECT', text)
    checkList(b.messages[0])
    assert.doesNotMatch(b.messages[0].interactive.body.text, /₹|#site-visit/)
    assert.deepEqual(b.interest, [])
    assert.equal(b.alerts.length, 0)
  }
})

test('inactive, hidden, ambiguous and unavailable CMS entries fall back to normal navigation', async () => {
  for (const config of [{ hidden: true }, { projects: [{ ...project, area: 'Other' }] }, { projects: [arudra] }, { projects: [project, project] }]) {
    const b = Object.assign(bot(), config)
    await b.send(site)
    assert.equal(b.session.step, 'AWAITING_PROJECT')
    assert.deepEqual(b.interest, [])
    assert.equal(b.alerts.length, 0)
  }
  for (const [config, reply] of [[{ projects: [] }, /don't have any active projects/], [{ cmsError: true }, /couldn't load our projects/]]) {
    const b = Object.assign(bot(), config)
    await b.send(site)
    assert.equal(b.messages.length, 1)
    assert.match(b.messages[0].text.body, reply)
    assert.equal(b.session.step, 'INIT', 'the next message tries the list again')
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
})

test('reselecting via the usual menus clears prior plot and keeps the same callback options', async () => {
  const b = bot()
  await b.send(shabad.shabadWhatsAppMessage('150'))
  await b.send(select('action_back_to_projects_SHABAD'))
  await b.send(select('proj_' + project.name))
  checkCountyReply(b.messages[0], '150')
  checkCountyReply(b.messages[2])
  assert.deepEqual(b.messages[0].interactive.action, b.messages[2].interactive.action)
  await b.send(callback)
  assert.equal(b.alerts.length, 1)
  assert.doesNotMatch(b.alerts[0].message, /Selected plot/)
})

test('a fresh project selection replies just once and leaves sales alerts to the callback button', async () => {
  const b = bot()
  await b.send('Hi')
  const selection = select('proj_' + project.name)
  await b.send(selection, 'select')
  await b.send(selection, 'select')
  assert.equal(b.messages.length, 2)
  checkCountyReply(b.messages[1])
  assert.deepEqual(b.alerts, [])
})

test('other projects, stale selections and typed command text never receive the Shabad reply', async () => {
  for (const [config, expected] of [
    [{ selection: select('proj_' + arudra.name) }, /tap the \*Select Option\* button below/],
    [{ hidden: true }, /tap the \*Select Option\* button below/], [{ projects: [project, project] }, /tap the \*Select Option\* button below/],
    [{ projects: [{ ...project, area: 'Other' }] }, /tap the \*Select Option\* button below/],
    [{ projects: [arudra] }, /isn't available right now[^]*choose another project/],
    [{ selection: 'proj_' + project.name }, /type 'Hi' anytime/],
  ]) {
    const b = Object.assign(bot(), config)
    b.session = { step: 'AWAITING_PROJECT' }
    await b.send(config.selection ?? select('proj_' + project.name))
    assert.equal(b.messages.length, 1)
    const body = (b.messages[0].interactive?.body ?? { text: b.messages[0].text.body }).text
    assert.match(body, expected)
    assert.doesNotMatch(body, /₹|#site-visit/)
    assert.equal(b.alerts.length, 0)
  }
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
  await b.send(select('proj_' + arudra.name))
  await b.send('action_callback_' + arudra.name)
  assert.equal(b.alerts.length, 0, 'typed text is not a tap')
  await b.send(select('action_callback_' + arudra.name), 'tap')
  await b.send(select('action_callback_' + arudra.name), 'tap')
  assert.equal(b.alerts.length, 1)
  assert.deepEqual([b.alerts[0].project, b.alerts[0].location, b.alerts[0].sourcePage, b.alerts[0].phone],
    ['Arudra Exotica Earthstay Villas', 'Bangalore Highway', 'WhatsApp | Arudra Exotica Earthstay Villas', '+' + phone])
  assert.match(b.messages.at(-1).text.body, /sales executive will contact you/)
})

test('the first reply lists every project with its location, and buttons in old messages open the same list', async () => {
  const b = bot()
  await b.send('Good morning')
  checkList(b.messages[0])
  assert.equal(b.messages[0].interactive.action.sections[0].rows.length, 3)
  assert.match(b.messages[0].interactive.body.text, /Welcome to Bhuwanta Developers[^]*privacy policy/)
  for (const id of ['action_all_projects', 'action_main_menu', 'action_back_to_areas', 'action_back_to_projects_Shabad ', 'area_Mumbai Highway']) {
    await b.send(select('proj_' + arudra.name))
    await b.send(select(id))
    checkList(b.messages.at(-1))
    assert.equal(b.messages.at(-1).interactive.body.text, 'Please choose a project.')
  }
  await b.send('what is this')
  assert.match(b.messages.at(-1).text.body, /https:\/\/bhuwanta\.com[^]*type 'Hi'/)
  assert.doesNotMatch(JSON.stringify(b.messages), /Bhuwanta Projects/)
})

test('a buyer can pick one project after another from the same list, and even after the chat expired', async () => {
  const b = bot()
  await b.send('Hi')
  await b.send(select('proj_' + arudra.name))
  await b.send(select('proj_VAIBHAV COUNTY')) // without the stray space
  assert.match(b.messages[1].interactive.body.text, /You selected \*Arudra Exotica Earthstay Villas\*/)
  assert.match(b.messages[2].interactive.body.text, /You selected \*Vaibhav County\*/)
  assert.deepEqual(b.choices, [[arudra.name, 'Bangalore Highway'], [vaibhav.name, 'Mumbai Highway']])
  assert.equal(b.activities.filter(a => a === 'Area Selected').length, 2)
  assert.deepEqual(b.messages[2].interactive.action.sections[0].rows.map(row => row.title),
    ['📄 Brochure', '🏗 Layout', '📍 Location Map', '📞 Request Callback', '⬅️ All Projects'])
  // Callback in the first project's older menu: open that project again, then the tap counts.
  await b.send(select('action_callback_' + arudra.name))
  assert.match(b.messages[3].interactive.body.text, /You selected \*Arudra/)
  assert.equal(b.alerts.length, 0)
  await b.send(select('action_callback_' + arudra.name))
  assert.equal(b.alerts.length, 1)
  b.session = { step: 'INIT', phone }
  await b.send(select('proj_' + project.name))
  checkCountyReply(b.messages.at(-1))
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
