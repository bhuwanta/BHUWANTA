import assert from 'node:assert/strict'
import * as crypto from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

// The real webhook and the real smart bot together. Gemini, Groq, WhatsApp, Redis, Sanity, email and the CRM are pretend.
const sources = {}
function load(file, imports, env, fetch, log) {
  sources[file] ??= ts.transpileModule(readFileSync(new URL(`../src/${file}.ts`, import.meta.url), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText
  const exports = {}
  new Function('require', 'exports', 'process', 'fetch', 'console', sources[file])(id => {
    assert.ok(Object.hasOwn(imports, id), `Unexpected dependency ${id} in ${file}`)
    return imports[id]
  }, exports, { env }, fetch, { log() {}, warn: (...a) => log.push(a.join(' ')), error: (...a) => log.push(a.join(' ')) })
  return exports
}

const phone = '919000000001'
const county = { name: 'COLLABORATE COUNTY', location: 'SHABAD', area: 'Shabad ', layoutUrl: 'https://cdn.sanity.io/layout.pdf', googleMapsUrl: 'https://maps.app.goo.gl/x' }
const vaibhav = { name: 'VAIBHAV COUNTY ', location: 'SADASHIVPET ', area: 'Mumbai Highway', approvalBadge: 'DTCP & RERA' }
const say = (reply, action = 'none', project = 'none') => ({ reply, action, project })

function bot({ on = true, key = 'test', gemini } = {}) {
  const store = new Map(), seen = new Set(), log = []
  const state = { on, google: [], groq: [], asked: [], sent: [], alerts: [], choices: [], activities: [], saved: [], lead: {}, log, store, session: { step: 'INIT', phone } }
  const env = { GROQ_API_KEY: key, GEMINI_API_KEY: gemini, WHATSAPP_APP_SECRET: 's', WHATSAPP_ACCESS_TOKEN: 't', WHATSAPP_PHONE_NUMBER_ID: '1' }
  const headers = { 'x-ratelimit-limit-requests': '100', 'x-ratelimit-remaining-requests': '40', 'x-ratelimit-limit-tokens': '8000' }
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body)
    if (url.startsWith('https://generativelanguage.googleapis.com/')) {
      state.asked.push(body)
      state.googleKey = init.headers.Authorization
      const answer = state.google.shift() ?? 429
      if (answer === 'bad key') return Response.json([{ error: { code: 400, message: 'Invalid Auth key.', status: 'INVALID_ARGUMENT' } }], { status: 400 })
      if (answer === 'day over') return Response.json([{ error: { code: 429, details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] } }], { status: 429 })
      if (typeof answer === 'number') return Response.json({ error: {} }, { status: answer })
      return Response.json({ usage: { total_tokens: 1000 }, choices: [{ message: { content: JSON.stringify(answer) } }] })
    }
    if (!url.startsWith('https://api.groq.com/')) { state.sent.push(body); return new Response('ok') }
    state.asked.push(body)
    state.usedKey = init.headers.Authorization
    const answer = state.groq.shift() ?? 429
    if (typeof answer === 'number') return Response.json({ error: { code: 'rate_limit_exceeded' } }, { status: answer, headers: { ...headers, 'x-ratelimit-remaining-requests': '0' } })
    return Response.json({ usage: { total_tokens: 1000 }, choices: [{ message: { content: JSON.stringify(answer) } }] }, { headers })
  }
  const redis = {
    get: async k => store.get(k) ?? null, set: async (k, v, o) => (o?.nx && store.has(k) ? null : (store.set(k, v), 'OK')), del: async (...keys) => { keys.forEach(k => store.delete(k)) },
    incr: async k => { store.set(k, (store.get(k) ?? 0) + 1); return store.get(k) }, expire: async () => 1,
    hset: async (k, v) => { store.set(k, { ...store.get(k), ...v }) }, hgetall: async k => store.get(k) ?? null,
    hincrby: async (k, f, n) => { store.set(k, { ...store.get(k), [f]: (store.get(k)?.[f] ?? 0) + n }) },
  }
  const get = (file, imports = {}) => load(file, imports, env, fetch, log)
  const data = get('data/collaborateCounty')
  const links = get('lib/project-links', { '@/lib/project-contact-visibility': get('lib/project-contact-visibility') })
  const ai = 'lib/whatsapp/ai/'
  const facts = get(ai + 'facts', { '@/data/collaborateCounty': data, '@/lib/project-links': links })
  const guard = get(ai + 'guard'), limits = get(ai + 'limits')
  const incoming = get(ai + 'incoming', { './guard': guard })
  const providers = get(ai + 'providers')
  const reply = get(ai + 'reply', { './providers': providers, '@/lib/project-links': links, './facts': facts, './guard': guard, './incoming': incoming })
  const settings = state.settings = {}
  const table = {
    select: () => ({ in: async (_, keys) => ({ data: keys.filter(k => settings[k]).map(k => ({ key: k, value: settings[k] })) }) }),
    upsert: async row => { settings[row.key] = row.value; return {} }, delete: () => ({ eq: async (_, k) => { delete settings[k]; return {} } }),
  }
  env.SMTP_ENCRYPTION_KEY = 'ab'.repeat(32)
  const botKeys = state.key = get(ai + 'key', { './providers': providers, '@supabase/supabase-js': { createClient: () => ({ from: () => table }) }, '@/lib/email/secret-box': get('lib/email/secret-box', { 'node:crypto': crypto }) })
  const quota = state.quota = get(ai + 'quota', { './key': botKeys, '@/lib/redis': { redis }, './providers': providers })
  const sessions = {
    getSession: async () => structuredClone(state.session),
    setSession: async (_, session) => { state.session = structuredClone(session) },
    clearSession: async () => { state.session = { step: 'INIT', phone } },
  }
  const crm = {
    recordWhatsAppNotice: async () => {}, recordShabadInterest: async () => {},
    upsertWhatsAppLead: async () => { state.saved.push('lead'); return { id: 'lead' } },
    recordIncomingWhatsApp: async (_, id) => !seen.has(id) && Boolean(seen.add(id)),
    recordProjectChoice: async (_, name) => state.choices.push(name),
    logLeadActivity: async (_, type) => state.activities.push(type),
    getLeadContext: async () => state.lead,
  }
  const live = get(ai + 'live', {
    '@/lib/sanity': { client: { fetch: async () => [county, vaibhav] } }, '@/lib/redis': { redis }, '@/lib/project-links': links,
    '@/lib/whatsapp/crm': crm, '@/lib/whatsapp/state': sessions, './facts': facts, './guard': guard, './incoming': incoming, './key': botKeys, './limits': limits, './reply': reply, './quota': quota,
  })
  const { POST } = get('app/api/whatsapp/route', {
    'next/server': { NextResponse: Response }, '@/lib/whatsapp/evidence': get('lib/whatsapp/evidence', { 'node:crypto': crypto }),
    '@/lib/whatsapp-templates': { applyTemplateWebhookChange: async () => false }, '@/data/collaborateCounty': data, '@/lib/shabad-plot': get('lib/shabad-plot'),
    '@/lib/project-links': links, '@/lib/project-visibility': { isProjectHidden: async () => false }, '@/lib/whatsapp/state': sessions, '@/lib/whatsapp/crm': crm,
    '@/lib/whatsapp/sanity': { getActiveProjects: async () => [county, vaibhav], getProjectDetails: async () => county },
    '@/lib/whatsapp/report-log': { applyReportStatuses: async () => {} }, '@/lib/resend': { sendContactNotification: async lead => state.alerts.push(lead) },
    '@/lib/whatsapp/ai/switch': { getSmartBotEnabled: async () => state.on }, '@/lib/whatsapp/ai/live': live,
  })
  let n = 0
  state.send = async (input, extra = {}) => {
    const message = { id: `m${++n}`, from: phone, ...(typeof input === 'string' ? { type: 'text', text: { body: input } } : input), ...extra }
    const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ value: { messages: [message], contacts: [{ profile: { name: 'Zubeda' } }] } }] }] })
    const before = state.sent.length
    const res = await POST(new Request('https://x.test', { method: 'POST', body, headers: { 'x-hub-signature-256': 'sha256=' + crypto.createHmac('sha256', 's').update(body).digest('hex') } }))
    assert.equal(res.status, 200)
    return state.sent.slice(before)
  }
  return state
}
const isList = m => m?.interactive?.type === 'list'
const tap = id => ({ type: 'interactive', interactive: { type: 'button_reply', button_reply: { id } } })

test('off: the menu bot answers and Groq is never asked', async () => {
  const b = bot({ on: false })
  assert.ok(isList((await b.send('where is the shabad site?'))[0]))
  assert.match((await b.send('where is the shabad site?'))[0].text.body, /type 'Hi'/)
  assert.equal(b.asked.length, 0)
})

test('on: a typed question gets an AI answer, with the policy line once, and the chat is remembered', async () => {
  const b = bot()
  b.groq = [say('It is in Shabad.'), say('Yes, it is HMDA approved.')]
  assert.match((await b.send('where is the site?'))[0].text.body, /^It is in Shabad\.[^]*privacy policy/)
  assert.equal((await b.send('approved?'))[0].text.body, 'Yes, it is HMDA approved.')
  assert.deepEqual(b.asked[1].messages.slice(1).map(m => m.content), ['where is the site?', 'It is in Shabad.', 'approved?'])
  assert.doesNotMatch(JSON.stringify(b.asked), new RegExp(`${phone}|Zubeda`))
})

test('on: every model is tried in turn, then the menu bot takes over, and the AI returns by itself', async () => {
  const b = bot()
  b.groq = [429, 429, 429]
  assert.ok(isList((await b.send('where is the site?'))[0]))
  assert.deepEqual(b.asked.map(a => a.model), ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b'])
  b.groq = [429, 429, say('It is in Shabad.')]
  assert.match((await b.send('where is the site?'))[0].text.body, /It is in Shabad/)
  b.groq = [429, 429, 429]
  assert.match((await b.send('details'))[0].text.body, /type 'Hi'/)
})

test('on without any key, or past one customer’s limit: the menu bot answers', async () => {
  const none = bot({ key: undefined })
  assert.ok(isList((await none.send('where is the site?'))[0]))
  const many = bot()
  many.groq = Array(20).fill(say('Okay.'))
  for (let i = 0; i < 6; i++) await many.send('question ' + i)
  assert.ok(isList((await many.send('question 7'))[0]))
  assert.equal(many.asked.length, 6)
})

test('on: greetings, list taps and the website’s Collaborate County message still use the menu', async () => {
  const b = bot()
  for (const hi of ['Hi', 'Namaste', 'నమస్తే']) assert.ok(isList((await b.send(hi))[0]), hi)
  const [menu] = await b.send({ type: 'interactive', interactive: { type: 'list_reply', list_reply: { id: 'proj_COLLABORATE COUNTY' } } })
  assert.equal(menu.interactive.header.text, 'Project Details')
  const direct = await bot().send('Hi Bhuwanta, I am interested in Collaborate County plots in Shabad. Please share available plot sizes, the total cost breakdown and site visit options. Selected plot: 150.')
  assert.match(direct[0].interactive.body.text, /Plot 150/)
  assert.equal(b.asked.length, 0)
  b.groq = [say('Sending it.', 'send_layout', 'Collaborate County')]
  await b.send('send layout')
  assert.match(b.asked[0].messages[0].content, /enquired earlier about: "COLLABORATE COUNTY"/, 'the AI knows what was picked in the menu')
})

test('on: the layout asked for is the file that is sent', async () => {
  const b = bot()
  b.groq = [say('Sending the layout.', 'send_layout', 'Collaborate County')]
  const sent = await b.send('i need layout to collaborate county')
  assert.deepEqual(sent[1].document, { link: county.layoutUrl, filename: 'Collaborate County Layout.pdf' })
  assert.deepEqual(b.choices, [county.name])
  assert.ok(b.activities.includes('Downloaded Layout'))
})

test('“Yes, call me” alerts sales once, with the agent’s name, even after the bot is switched off', async () => {
  const b = bot()
  b.lead = { referredBy: 'Agent Ravi' }
  b.groq = [say('Please tap the button.', 'offer_callback', 'Vaibhav County')]
  const [offer] = await b.send('price?')
  const { id, title } = offer.interactive.action.buttons[0].reply
  assert.ok(title.length <= 20 && offer.interactive.body.text.length <= 1024)
  assert.match(offer.interactive.body.text, /https:\/\/bhuwanta\.com/)
  assert.equal(b.alerts.length, 0, 'an offer alone never alerts sales')
  b.on = false
  await b.send(tap(id))
  await b.send(tap(id))
  assert.equal(b.alerts.length, 1)
  assert.deepEqual([b.alerts[0].project, b.alerts[0].referredBy, b.alerts[0].phone], ['Vaibhav County', 'Agent Ravi', '+' + phone])
  const plain = bot()
  await plain.send(tap('ai_call_'))
  assert.equal(plain.alerts[0].project, undefined)
})

test('STOP is remembered after the chat expires, until Hi', async () => {
  const b = bot()
  assert.match((await b.send('STOP'))[0].text.body, /won't reply/)
  b.session = { step: 'INIT', phone }
  assert.deepEqual(await b.send('price?'), [])
  assert.ok(isList((await b.send('Hi'))[0]))
  b.groq = [say('It is in Shabad.')]
  assert.equal((await b.send('where is it?')).length, 1)
})

test('hidden messages get one welcome, voice notes a fixed reply', async () => {
  const b = bot()
  assert.ok(isList((await b.send({ type: 'unsupported' }))[0]))
  assert.deepEqual(await b.send({ type: 'unsupported' }), [])
  assert.match((await b.send({ type: 'audio', audio: { id: '1' } }))[0].interactive.body.text, /voice messages/)
  assert.equal(b.asked.length, 0)
})

test('a message that arrives late is saved in the CRM but not answered', async () => {
  const b = bot()
  assert.deepEqual(await b.send('price?', { timestamp: '1' }), [])
  assert.deepEqual(b.saved, ['lead'])
})

test('quota: used and left come from Groq and refill through the day', async () => {
  const b = bot()
  b.groq = [say('Okay.')]
  await b.send('where is the site?')
  const [main, backup] = await b.quota.getQuota()
  assert.deepEqual([main.requests.used, main.requests.left, main.requests.limit, main.tokensToday], [60, 40, 100, 1000])
  assert.equal(backup.requests, null)
  const saved = { limit: 100, left: 28, tokensPerMinute: 8000, at: 0 }
  assert.deepEqual(b.quota.quotaNow(saved, 0), { limit: 100, left: 28, used: 72, fullInMinutes: 1037 }) // Groq said 17h16m
  assert.equal(b.quota.quotaNow(saved, 144 * 60_000).left, 38)
  assert.equal(b.quota.quotaNow(saved, 1e12).left, 100)
  assert.equal(b.quota.readQuotaHeaders(new Headers()), null)
  b.groq = [say('x'), 429, 429]
  assert.equal(await b.quota.checkQuota(), 'ok')
  assert.equal(await b.quota.checkQuota(), 'wait')
  assert.equal((await b.quota.getQuota())[1].requests.left, 0)
})

test('Groq key: checked before saving, stored encrypted, used at once, and never shown in full', async () => {
  const b = bot(), key = 'gsk_' + 'a1B2'.repeat(8) + 'WXYZ'
  const reply = status => async () => new Response('{}', { status })
  assert.deepEqual(await b.key.getBotKeyInfo(), { gemini: { from: null, last4: '' }, groq: { from: 'server', last4: 'test' } })
  assert.match(await b.key.saveBotKey('groq', 'hello'), /not a full Groq key/)
  assert.match(await b.key.saveBotKey('groq', key, reply(401)), /did not accept/)
  assert.match(await b.key.saveBotKey('groq', key, async () => { throw Error('offline') }), /Could not reach Groq/)
  assert.deepEqual(b.settings, {})
  assert.equal(await b.key.saveBotKey('groq', ` ${key} `, reply(200)), null)
  assert.doesNotMatch(b.settings.groq_api_key, /gsk_|WXYZ/)
  assert.deepEqual(await b.key.getBotKeyInfo(), { gemini: { from: null, last4: '' }, groq: { from: 'modules', last4: 'WXYZ' } })
  b.groq = [say('It is in Shabad.')]
  await b.send('where is the site?')
  assert.equal(b.usedKey, `Bearer ${key}`)
  b.settings.groq_api_key = 'v1:broken'
  assert.equal((await b.key.getBotKeys()).groq, 'test', 'an unreadable key falls back to the server settings')
})

test('Gemini answers first, then Groq, then the weaker Gemini model, then the menu bot, and Gemini returns by itself', async () => {
  const b = bot({ gemini: 'g' })
  b.google = [say('From Gemini.')]
  assert.match((await b.send('where is the site?'))[0].text.body, /^From Gemini/)
  b.groq = [say('From Groq.')]
  assert.equal((await b.send('approved?'))[0].text.body, 'From Groq.')
  assert.deepEqual(b.asked.map(a => a.model), ['gemini-3.5-flash-lite', 'gemini-3.5-flash-lite', 'openai/gpt-oss-120b'])
  assert.ok(isList((await b.send('details'))[0]), 'nobody left: menu bot')
  b.google = [503, say('Second Gemini model.')]
  b.groq = [429, 429, 429]
  assert.equal((await b.send('roads?'))[0].text.body, 'Second Gemini model.')
})

test('a refused Gemini key goes straight to Groq; Gemini alone also works', async () => {
  const b = bot({ gemini: 'g' })
  b.google = ['bad key']
  b.groq = [say('From Groq.')]
  assert.match((await b.send('where is the site?'))[0].text.body, /^From Groq/)
  assert.equal(b.asked.length, 2)
  const only = bot({ key: undefined, gemini: 'g' })
  only.google = [say('From Gemini.')]
  assert.match((await only.send('where is the site?'))[0].text.body, /^From Gemini/)
})

test('Gemini quota: the bot counts its answers, and Google saying the day is over shows none left', async () => {
  const b = bot({ gemini: 'g' })
  b.google = [say('Okay.'), 'day over', say('Okay.')]
  b.groq = [500, 500, 500]
  await b.send('one')
  await b.send('two')
  const [first, groq, , , second] = await b.quota.getQuota()
  assert.deepEqual([first.requests, second.requests], [{ used: 1, limit: 500, left: 0 }, { used: 1, limit: 500, left: 499 }])
  assert.deepEqual([groq.provider, groq.requests.left], ['groq', 0])
  b.store.set(b.quota.googleDay().key, { 'gemini-3.5-flash-lite': 620 })
  assert.deepEqual((await b.quota.getQuota())[0].requests, { used: 620, limit: null, left: null }, 'a paid plan allows more than we know')
  // Midnight US Pacific is 1:30 pm in India in winter and 12:30 pm in summer.
  const day = iso => b.quota.googleDay(Date.parse(iso))
  assert.deepEqual(day('2027-01-02T13:29:00+05:30'), { key: 'wa_ai:gemini:2027-01-01', resetInMinutes: 1 })
  assert.deepEqual(day('2027-01-02T13:30:00+05:30'), { key: 'wa_ai:gemini:2027-01-02', resetInMinutes: 1440 })
  assert.deepEqual(day('2027-07-01T12:30:00+05:30'), { key: 'wa_ai:gemini:2027-07-01', resetInMinutes: 1440 })
})

test('Gemini key: tried with a real question, saved beside the Groq key, and removable', async () => {
  const b = bot(), key = 'AQ.' + 'a1B2_'.repeat(8) + 'WXYZ'
  assert.match(await b.key.saveBotKey('gemini', 'gsk_' + 'a'.repeat(40)), /not a full Gemini key/)
  const fetchAs = (status, body = {}) => async (url, init) => { b.checked = { url, body: JSON.parse(init.body) }; return Response.json(body, { status }) }
  assert.match(await b.key.saveBotKey('gemini', key, fetchAs(400, [{ error: { message: 'Invalid Auth key.' } }])), /did not accept/)
  assert.match(await b.key.saveBotKey('gemini', key, fetchAs(400, { error: { message: 'Unknown field' } })), /error 400/)
  assert.deepEqual(b.settings, {})
  assert.equal(await b.key.saveBotKey('gemini', key, fetchAs(200)), null)
  assert.match(b.checked.url, /chat\/completions$/)
  assert.equal(b.checked.body.response_format.type, 'json_schema')
  assert.doesNotMatch(b.settings.gemini_api_key, /AQ\.|WXYZ/)
  b.google = [say('From Gemini.')]
  await b.send('where is the site?')
  assert.equal(b.googleKey, `Bearer ${key}`)
  await b.key.removeBotKey('gemini')
  assert.deepEqual(await b.key.getBotKeyInfo(), { gemini: { from: null, last4: '' }, groq: { from: 'server', last4: 'test' } })
  b.groq = [say('From Groq.')]
  assert.equal((await b.send('approved?'))[0].text.body, 'From Groq.')
})
