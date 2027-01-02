import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

// The bot's own files with a pretend Groq. No network, keys or database.
function load(file, imports = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(`../src/${file}.ts`, import.meta.url), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  })
  const exports = {}
  new Function('require', 'exports', outputText)(id => {
    assert.ok(Object.hasOwn(imports, id), `Unexpected dependency ${id}`)
    return imports[id]
  }, exports)
  return exports
}

const county = load('data/collaborateCounty')
const links = load('lib/project-links', { '@/lib/project-contact-visibility': load('lib/project-contact-visibility') })
const facts = load('lib/whatsapp/ai/facts', { '@/data/collaborateCounty': county, '@/lib/project-links': links })
const guard = load('lib/whatsapp/ai/guard')
const { askBot, BOT_MODELS } = load('lib/whatsapp/ai/reply', {
  '@/lib/project-links': links, './facts': facts, './guard': guard,
})
const { checkLimits, PER_MINUTE, PER_DAY, TOTAL_PER_DAY } = load('lib/whatsapp/ai/limits')

const projects = [
  { name: 'COLLABORATE COUNTY', location: 'SHABAD', area: 'Shabad ', brochureUrl: 'https://cdn.sanity.io/c.pdf', googleMapsUrl: 'https://maps.app.goo.gl/x' },
  { name: 'VAIBHAV COUNTY ', location: 'SADASHIVPET ', area: 'Mumbai Highway', approvalBadge: 'DTCP &  RERA', highlights: ['100% Vaastu Compliant'] },
]
const problem = reply => guard.replyProblem({ reply, facts: facts.buildFacts(projects) })

/** Each answer is what one Groq call returns: a reply object, an HTTP status, or an error to throw. */
function ask(message, answers, history = []) {
  const calls = []
  const fetchFn = async (_, init) => {
    calls.push(JSON.parse(init.body))
    const answer = answers[calls.length - 1]
    if (answer instanceof Error) throw answer
    if (typeof answer === 'number') return Response.json({ error: { code: 'rate_limit_exceeded' } }, { status: answer })
    return Response.json({ usage: { total_tokens: 10 }, choices: [{ message: { content: typeof answer === 'string' ? answer : JSON.stringify(answer) } }] })
  }
  return askBot({ message, history, projects, apiKey: 'test', fetchFn }).then(result => ({ result, calls }))
}
const answer = (reply, action = 'none', project = 'none') => ({ reply, action, project })

test('prices: the AI is never given one', () => {
  assert.equal(guard.mentionsMoney(facts.buildFacts(projects)), false)
  assert.doesNotMatch(facts.buildFacts(projects), /25,?999|price/i)
})

test('prices: any amount of money in a reply is blocked, sizes and distances are not', () => {
  for (const bad of [
    'Plots start at ₹25,999 per sq yd.', 'Around 39 lakhs.', 'Rs. 22000 only', '20000 per yard ok', 'about 26k', '₹1 crore',
    '30 లక్షలు', '25 వేలు', '40 लाख', 'Yes, 45 lakh budget is enough.', '25999/- only', '26 thousand',
  ]) assert.equal(problem(bad), 'mentions a price', bad)
  for (const ok of ['296 plots, 150 to 731 sq yd.', 'The airport is about 40 km away.', '200 గజాలు ఉన్నాయి.', '24/7 security and 60 ft roads.', '154 villa plots on 10 acres.']) {
    assert.equal(problem(ok), null, ok)
  }
})

test('a price question always gets the website link and the call button', async () => {
  for (const question of ['what is the price?', 'Shabad plot rate entha', 'ధర ఎంత?', 'इसकी कीमत क्या है', '250 yards plot enta avutundi shabad lo?', 'mera budget 45 lakh hai', '20000 per yard ki istara']) {
    const { result } = await ask(question, [answer('Please contact our team for price details.')])
    assert.match(result.reply, /https:\/\/bhuwanta\.com$/, question)
    assert.equal(result.action, 'offer_callback', question)
  }
  const once = await ask('price?', [answer('Please see https://bhuwanta.com for details.', 'offer_callback')])
  assert.equal(once.result.reply.match(/bhuwanta\.com/g).length, 1)
  const email = await ask('price?', [answer('Write to info@bhuwanta.com.', 'offer_callback')])
  assert.match(email.result.reply, /https:\/\/bhuwanta\.com$/)
  const other = await ask('site entha duram from airport?', [answer('It is in Shabad.')])
  assert.deepEqual([other.result.reply, other.result.action], ['It is in Shabad.', 'none'])
})

test('a project switched on in Sanity is known at once, and one switched off is not on sale', () => {
  const tjr = { name: 'TJR TownShip ', location: 'SANGAREDDY JUNCTION ', area: 'Mumbai Highway', layoutUrl: 'https://cdn.sanity.io/t.pdf' }
  assert.match(facts.buildFacts(projects), /Not currently on sale: TJR Township, S\.V\. Kanaka/)
  const on = facts.buildFacts([...projects, tjr])
  assert.match(on, /## TJR TownShip\nLocation: Sangareddy Junction, Mumbai Highway/)
  assert.match(on, /Not currently on sale: S\.V\. Kanaka Maple Homes\./)
})

test('links, phone numbers and approval numbers are checked', () => {
  assert.equal(problem('See https://bhuwanta.com/projects. TG RERA P02400006329, L.P. No. 000067/LO/Plg/HMDA/2023.'), null)
  assert.match(problem('Pay at https://bhuwanta.com.evil.test/pay'), /link not allowed/)
  assert.match(problem('Call +91 98765 43210'), /phone number/)
  assert.match(problem('RERA number P02400009999'), /approval number/)
})

test('claims only the sales team may make are blocked, denials are not', () => {
  for (const bad of [
    'This plot has guaranteed returns.', 'The price will double in 3 years.', 'You get 10% off today.',
    'Your plot is booked.', 'We have scheduled your site visit.', 'Your site visit is confirmed!', 'I am a real person.',
    'Plot size 250 sq yd is available.',
  ]) assert.match(problem(bad) ?? '', /blocked claim/, bad)
  for (const ok of [
    "We can't promise guaranteed returns.", 'The sales team can discuss a discount with you.',
    "I'm Bhuwanta's AI assistant.", 'Tap the button to ask for a site visit.', 'The layout is HMDA approved.',
    'Plots from 150 to 731 sq yd are available.', 'The sales team will confirm whether 250 sq yd is available.',
  ]) assert.equal(problem(ok), null, ok)
  assert.equal(problem('I will use offer_callback now'), 'internal wording')
})

test('private numbers are hidden before anything is sent to Groq', async () => {
  const { calls } = await ask('call 9876543210, aadhaar 1234 5678 9012, pan ABCDE1234F, me@x.com', [answer('Okay.')],
    [{ from: 'customer', text: 'my number is +91 98765 43210' }])
  const sent = JSON.stringify(calls[0].messages.slice(1))
  assert.doesNotMatch(sent, /98765|5678|ABCDE|me@x/)
  assert.equal(guard.hidePrivate('150 167 200 300 sq yd, budget 4500000 or 45,00,000'), '150 167 200 300 sq yd, budget 4500000 or 45,00,000')
})

test('STOP is obeyed without asking Groq', async () => {
  const { result, calls } = await ask(' STOP. ', [])
  assert.equal(result.action, 'stop')
  assert.equal(calls.length, 0)
  assert.equal(guard.wantsToStop('which bus stop is near the site?'), false)
})

test('a good answer passes through with its project', async () => {
  const { result, calls } = await ask('brochure please', [answer('Sending the brochure.', 'send_brochure', 'Collaborate County')])
  assert.deepEqual([result.ok, result.action, result.project, result.model], [true, 'send_brochure', 'COLLABORATE COUNTY', BOT_MODELS[0]])
  assert.equal(calls.length, 1)
})

test('a file is never promised when the project has none', async () => {
  const { result } = await ask('brochure', [answer('Sending it now.', 'send_brochure', 'Vaibhav County')])
  assert.equal(result.action, 'show_projects')
  assert.doesNotMatch(result.reply, /sending/i)
})

test('a blocked answer tries the next model, then a safe reply', async () => {
  const wrong = answer('Only ₹9,999 per sq yd!')
  const second = await ask('price?', [wrong, answer('Please contact us.')])
  assert.equal(second.result.model, BOT_MODELS[1])
  const neither = await ask('price?', [wrong, wrong])
  assert.equal(neither.result.action, 'offer_callback')
  assert.match(neither.result.reply, /https:\/\/bhuwanta\.com/)
  assert.equal(guard.mentionsMoney(neither.result.reply), false)
})

test('Groq down, out of quota or talking nonsense falls back to the menu', async () => {
  for (const answers of [[429, 429], [new Error('offline'), 500], ['not json', '{}']]) {
    const { result } = await ask('hello', answers)
    assert.deepEqual([result.ok, result.action, result.reply], [false, 'show_projects', ''])
  }
  assert.equal((await askBot({ message: 'hi', history: [], projects, apiKey: undefined })).ok, false)
})

test('limits: per minute, per day, everyone together, and closed when the counter is down', async () => {
  const counter = () => {
    const used = {}
    return { incr: async key => (used[key] = (used[key] ?? 0) + 1), expire: async () => 1 }
  }
  const one = counter()
  const at = minute => new Date(Date.UTC(2027, 0, 2, 0, minute))
  for (let i = 0; i < PER_MINUTE; i++) assert.equal(await checkLimits(one, 'a', at(0)), 'ok')
  assert.equal(await checkLimits(one, 'a', at(0)), 'customer minute')
  assert.equal(await checkLimits(one, 'b', at(0)), 'ok')

  const day = counter()
  for (let i = 0; i < PER_DAY; i++) assert.equal(await checkLimits(day, 'a', at(i)), 'ok')
  assert.equal(await checkLimits(day, 'a', at(PER_DAY)), 'customer day')

  const all = counter()
  for (let i = 0; i < TOTAL_PER_DAY; i++) assert.equal(await checkLimits(all, `p${i}`, at(0)), 'ok')
  assert.equal(await checkLimits(all, 'late', at(0)), 'total day')
  assert.equal(await checkLimits({ incr: async () => { throw Error('down') } }, 'a'), 'unavailable')
})
