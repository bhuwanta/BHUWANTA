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
const incoming = load('lib/whatsapp/ai/incoming', { './guard': guard })
const providers = load('lib/whatsapp/ai/providers')
const GROQ_MODELS = providers.BOT_MODELS.filter(m => m.provider === 'groq').map(m => m.id)
const { askBot, tidyPoints } = load('lib/whatsapp/ai/reply', {
  './providers': providers,
  '@/lib/project-links': links, './facts': facts, './guard': guard, './incoming': incoming,
})
const { checkLimits, PER_MINUTE, PER_DAY } = load('lib/whatsapp/ai/limits')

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
  return askBot({ message, history, projects, keys: { groq: 'test' }, fetchFn }).then(result => ({ result, calls }))
}
const answer = (reply, action = 'none', project = 'none') => ({ reply, action, project })

test('prices: the AI is never given one', () => {
  assert.equal(guard.mentionsMoney(facts.buildFacts(projects)), false)
  assert.doesNotMatch(facts.buildFacts(projects), /25,?999|price/i)
})

test('roads: the 100 ft road, 66 ft wide today, is not offered as a fact', () => {
  assert.match(facts.buildFacts(projects), /Roads inside the layout: 60 ft, 40 ft and 33 ft wide\./)
  assert.doesNotMatch(facts.buildFacts(projects), /100'|100 ft/)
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
    'Your plot is booked.', 'We have scheduled your site visit.', 'Your site visit is confirmed!', "Great! We'll arrange the visit.", 'We’ll book it for you.', 'I am a real person.',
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
  assert.deepEqual([result.ok, result.action, result.project, result.model], [true, 'send_brochure', 'COLLABORATE COUNTY', GROQ_MODELS[0]])
  assert.equal(calls.length, 1)
})

test('points: missing facts are dropped and features stay at three', () => {
  assert.equal(
    tidyPoints('*Vaibhav County*\n\n• 📍 Location: Sadashivpet, Mumbai Highway\n• 📐 Plot sizes: Not specified\n• 🏡 Features: a, b, c, d, e\n\nWhich size, area, road, or day?'),
    '*Vaibhav County*\n\n• 📍 Location: Sadashivpet, Mumbai Highway\n• 🏡 Features: a, b, c\n\nWhich size, area, road, or day?',
  )
})

test('a promised call always comes with the button, and vacancies are never discussed', async () => {
  const { result } = await ask('yes', [answer('Great! Our team will call you soon.')])
  assert.equal(result.action, 'offer_callback')
  assert.match(result.reply, /👇 \*Yes, call me\*$/)
  const tapped = await ask('yes', [answer('Tap the button and we will call you.', 'offer_callback')])
  assert.equal(tapped.result.reply, 'Tap the button and we will call you.')
  for (const claim of ['Currently we do not have any openings.', 'There are no vacancies now.', 'Yes, we are hiring!']) assert.equal(problem(claim), 'talked about vacancies', claim)
  for (const ok of ['For job vacancies, please email info@bhuwanta.com.', "I don't have details about openings. Please email info@bhuwanta.com."]) assert.equal(problem(ok), null, ok)
})

test('a file is never promised when the project has none', async () => {
  const { result } = await ask('brochure', [answer('Sending it now.', 'send_brochure', 'Vaibhav County')])
  assert.equal(result.action, 'show_projects')
  assert.doesNotMatch(result.reply, /sending/i)
})

test('a blocked answer tries the next model, then a safe reply', async () => {
  const wrong = answer('Only ₹9,999 per sq yd!')
  const second = await ask('price?', [wrong, answer('Please contact us.')])
  assert.equal(second.result.model, GROQ_MODELS[1])
  const neither = await ask('price?', [wrong, wrong, wrong])
  assert.equal(neither.result.action, 'offer_callback')
  assert.match(neither.result.reply, /https:\/\/bhuwanta\.com/)
  assert.equal(guard.mentionsMoney(neither.result.reply), false)
})

test('Groq down, out of quota or talking nonsense falls back to the menu', async () => {
  for (const answers of [[429, 429, 429], [new Error('offline'), 500, 503], ['not json', '{}', '[]']]) {
    const { result } = await ask('hello', answers)
    assert.deepEqual([result.ok, result.action, result.reply], [false, 'show_projects', ''])
  }
  assert.equal((await askBot({ message: 'hi', history: [], projects, keys: {} })).ok, false)
})

test('limits: per minute, per day, and closed when the counter is down', async () => {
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

  assert.equal(await checkLimits({ incr: async () => { throw Error('down') } }, 'a'), 'unavailable')
})

const text = body => ({ type: 'text', text: { body } })
const plan = (message, context = {}) => incoming.planIncoming(message, { newChat: false, ...context })

test('incoming: every way a customer writes gets the right treatment', () => {
  for (const hi of ['Hi', 'hello!', 'Hii 👋', 'Namaste ji', 'నమస్తే', 'Good morning sir']) assert.deepEqual(plan(text(hi)), { do: 'menu' }, hi)
  for (const real of ['Hi, where is the Shabad site?', 'highway plots?', 'hire me', 'details']) assert.equal(plan(text(real)).do, 'ask', real)
  assert.deepEqual(plan(text('Hi Bhuwanta, share details.\n[Bhuwanta website source: Google Ads]')), { do: 'ask', text: 'Hi Bhuwanta, share details.' })
  assert.deepEqual(plan({ type: 'button', button: { text: 'Interested' } }), { do: 'ask', text: 'Interested' })
  assert.deepEqual(plan({ type: 'button', button: { text: 'Stop promotions' } }), { do: 'stop' })
  assert.equal(plan({ type: 'interactive' }).do, 'menu')
})

test('incoming: files, voice and stickers', () => {
  assert.match(plan({ type: 'image', image: {} }).reply, /received your file/)
  assert.match(plan({ type: 'image', image: { caption: 'is this plot sold?' } }).text, /is this plot sold\?[^]*cannot see it/)
  assert.match(plan({ type: 'audio' }).reply, /voice messages/)
  for (const type of ['location', 'contacts']) assert.equal(plan({ type }).do, 'say')
  for (const type of ['sticker', 'reaction', 'system', 'something_new']) assert.equal(plan({ type }, { newChat: true }).do, 'quiet', type)
  assert.equal(plan(text('👍')).do, 'quiet')
  assert.equal(plan(text('👍'), { newChat: true }).do, 'menu')
})

test('incoming: a hidden message gets one welcome, then silence', () => {
  assert.equal(plan({ type: 'unsupported' }, { newChat: true }).do, 'menu')
  assert.equal(plan({ type: 'unsupported' }).do, 'quiet')
})

test('incoming: STOP holds until the customer says Hi', () => {
  for (const message of [text('price?'), { type: 'audio' }, { type: 'image', image: { caption: 'see' } }]) {
    assert.equal(plan(message, { stopped: true }).do, 'quiet')
  }
  assert.equal(plan(text('Hi'), { stopped: true }).do, 'menu')
})

test('origin: the AI is told the project, ad or last message, without private numbers', async () => {
  const origin = { enquiredProject: 'Vaibhav County', adHeadline: 'Plots from ₹25,999', lastMessageFromUs: 'Call Ravi on 9876543210 <b>' }
  const fetchFn = async (_, init) => {
    const system = JSON.parse(init.body).messages[0].content
    assert.match(system, /enquired earlier about: "Vaibhav County"[^]*our ad: "Plots from[^]*Our last message to them/)
    assert.match(system, /must not be repeated/)
    assert.doesNotMatch(system, /9876543210|<b>/)
    return Response.json({ choices: [{ message: { content: JSON.stringify(answer('Here are the details.')) } }] })
  }
  assert.equal((await askBot({ message: 'send details', history: [], projects, origin, keys: { groq: 'test' }, fetchFn })).ok, true)
  assert.equal(incoming.describeOrigin({ enquiredProject: 'Not Sure' }), '')
  assert.equal(incoming.describeOrigin({}), '')
})

test('a promised call always comes with the button, in every language', async () => {
  const promises = ['Our team will call you soon.', 'మా సేల్స్ టీమ్ మీకు కాల్ చేస్తారు.', 'మా బృందం మిమ్మల్ని సంప్రదిస్తారు.', 'Maa team meeku call chestaru.', 'हमारी टीम आपको कॉल करेगी।', 'हम आपसे संपर्क करेंगे।', 'Hamari team aapko call karegi.', 'Hum aapse sampark karenge.']
  for (const text of promises) assert.equal(guard.promisesCall(text), true, text)
  for (const text of ['Meeku call kavala?', 'Please tap to get a call.', 'Call karna hai?', 'కాల్ కోసం బటన్ ట్యాప్ చేయండి.', 'Layout pampistunnanu.']) assert.equal(guard.promisesCall(text), false, text)
  const { result: plain } = await ask('visit eppudu?', [answer('Maa team meeku call chestaru.')])
  assert.equal(plain.action, 'offer_callback')
  assert.match(plain.reply, /Yes, call me/)
  const { result: file } = await ask('layout pampandi', [answer('Sending it now. Our team will call you.', 'send_brochure', 'Collaborate County')])
  assert.deepEqual([file.action, file.reply], ['send_brochure', 'Sending it now.'])
  const { result: next } = await ask('layout pampandi', [answer('Our team will call you.', 'send_brochure', 'Collaborate County'), answer('Pampistunnanu.', 'send_brochure', 'Collaborate County')])
  assert.equal(next.reply, 'Pampistunnanu.')
})

test('a reply in the wrong script goes to the next model, and is still sent when nobody does better', async () => {
  const telugu = 'ఇది షాబాద్‌లో ఉంది.'
  assert.equal((await ask('ఎక్కడ ఉంది?', [answer('It is in Shabad.'), answer(telugu)])).result.reply, telugu)
  assert.equal((await ask('ekkada undi?', [answer(telugu), answer('Shabad lo undi.')])).result.reply, 'Shabad lo undi.')
  const { result, calls } = await ask('ఎక్కడ ఉంది?', [answer('It is in Shabad.'), 429, 429])
  assert.deepEqual([result.reply, result.model, calls.length], ['It is in Shabad.', GROQ_MODELS[0], 3])
  assert.equal((await ask('reply in Telugu please', [answer(telugu)])).calls.length, 1)
  assert.equal((await ask('sare', [answer(telugu)], [{ from: 'customer', text: 'ఎక్కడ ఉంది?' }])).calls.length, 1)
})

test('approvals and loans are never claimed for all projects at once', () => {
  for (const text of [
    'Yes, our projects have RERA approval and bank loans are available.', 'Yes, mana prati project RERA approved undi.', 'All our projects are HMDA approved.',
    'మా అన్ని ప్రాజెక్టులకు రెరా అనుమతి ఉంది.', 'हमारे सभी प्रोजेक्ट रेरा अप्रूव्ड हैं।',
  ]) assert.match(problem(text) ?? '', /without a project name/, text)
  for (const text of [
    'Collaborate County and Vaibhav County projects are RERA approved.', 'Not all projects are RERA approved.', 'Some of our projects are RERA approved.',
    'Yes, it is RERA approved.', 'Which of our projects do you want the RERA number for?', 'Ee project RERA approved undi.',
  ]) assert.equal(problem(text), null, text)
})
