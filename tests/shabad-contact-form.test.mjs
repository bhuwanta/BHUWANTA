import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { after, test } from 'node:test'
import { JSDOM } from 'jsdom'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const dom = new JSDOM('<body></body>', {
  url: 'https://example.test/shabad-open-plots?gclid=test-click#quote',
})
globalThis.window = dom.window
globalThis.document = dom.window.document
globalThis.navigator ??= dom.window.navigator
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const React = require('react')
const { act } = React
const { createRoot } = require('react-dom/client')
after(() => dom.window.close())

// Run the real form, phone parsing, attribution, submit and tag code entirely offline.
async function renderForm(t, { otp = false, responses = [{ leadId: 'saved-id' }] } = {}) {
  const requests = [], conversions = [], navigations = [], sms = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, '/api/contact')
    requests.push(JSON.parse(init.body))
    return Response.json(responses.shift() ?? {})
  })
  window.gtag = (_, event, params) => {
    if (event === 'conversion') {
      conversions.push(params.transaction_id)
      params.event_callback()
    }
  }
  const mocks = {
    'next/navigation': { useRouter: () => ({ push: url => navigations.push(url) }) },
    'next/link': { __esModule: true, default: 'a' },
    '@/lib/hooks/useOtpConfig': { useOtpConfig: () => ({ isOtpEnabled: otp }) },
    '@/lib/firebase/phone-otp': { loadPhoneAuth: async () => ({
      RecaptchaVerifier: class { clear() {} },
      signInWithPhoneNumber: async (_, number) => {
        sms.push(number)
        return { confirm: async () => ({}) }
      },
    }) },
  }
  function load(path) {
    const source = readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')
    const { outputText } = ts.transpileModule(source, { compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX,
    } })
    const exports = {}
    function localRequire(id) {
      if (Object.hasOwn(mocks, id)) return mocks[id]
      if (!id.startsWith('@/')) return require(id)
      const tsPath = id.slice(2) + '.ts'
      return load(existsSync(new URL('../src/' + tsPath, import.meta.url)) ? tsPath : tsPath + 'x')
    }
    new Function('require', 'exports', outputText)(localRequire, exports)
    return exports
  }
  const { ContactForm } = load('components/ui/ContactForm.tsx')
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  t.after(async () => {
    await act(async () => root.unmount())
    document.body.replaceChildren()
    delete window.gtag
  })
  const project = { name: 'COLLABORATE COUNTY', location: 'Shabad' }
  await act(async () => root.render(React.createElement(ContactForm, {
    compact: true, initialProject: project.name, projectsList: [project],
  })))
  const input = name => document.querySelector('[name="' + name + '"]')
  const submit = () => document.querySelector('form').requestSubmit()
  // Mobile autofill can set input values without an input/change event.
  input('name').value = '  Offline buyer  '
  input('phone').value = '+91 98765-43210'
  return { requests, conversions, navigations, sms, input, submit }
}

test('Shabad honours consent, accepts silent +91 autofill and prevents a double tap from creating two leads', async t => {
  const { input, submit, requests, conversions, navigations } = await renderForm(t)
  await act(async () => submit())
  assert.equal(requests.length, 0)
  await act(async () => input('agree').click())
  await act(async () => { submit(); submit() })
  assert.equal(requests.length, 1)
  assert.equal(requests[0].phone, '9876543210')
  assert.equal(requests[0].name, 'Offline buyer')
  assert.equal(requests[0].project, 'COLLABORATE COUNTY')
  assert.equal(requests[0].attribution.gclid, 'test-click')
  assert.deepEqual(conversions, ['saved-id'])
  assert.deepEqual(navigations, ['/thank-you'])
  assert.match(document.querySelector('[role="status"]').textContent, /received/)
})

test('the tagged Shabad price ad opens a short quote and retains the click without requesting a visit', async t => {
  const original = window.location.href
  const tag = 'utm_source=google&utm_medium=cpc&utm_campaign=collaborate_county_shabad_search&utm_id=24665845156&utm_term=plots+in+shabad'
  dom.reconfigure({ url: original.replace('#quote', '&' + tag + '#book-visit') })
  t.after(() => dom.reconfigure({ url: original }))
  const { input, submit, requests, conversions } = await renderForm(t)
  assert.equal(document.querySelector('button[aria-pressed="true"]').textContent.trim(), 'Get a quote')
  assert.equal(input('visitDate'), null)
  assert.equal(input('visitPeriod'), null)
  await act(async () => input('agree').click())
  await act(async () => submit())
  assert.equal(requests.length, 1)
  assert.equal(requests[0].enquiryType, 'Pricing Details')
  assert.equal(requests[0].shabadVisit, undefined)
  assert.equal(requests[0].attribution.utm_id, '24665845156')
  assert.equal(requests[0].attribution.utm_term, 'plots in shabad')
  assert.equal(requests[0].attribution.gclid, 'test-click')
  assert.deepEqual(conversions, ['saved-id'])
})

test('an explicit visit choice overrides the price ad without discarding campaign tags', async t => {
  const original = window.location.href
  const tagged = original.replace('#quote', '&utm_campaign=collaborate_county_shabad_search#book-visit')
  dom.reconfigure({ url: tagged })
  t.after(() => dom.reconfigure({ url: original }))
  const { input, requests, conversions } = await renderForm(t)
  const choose = async label => act(async () =>
    [...document.querySelectorAll('button[aria-pressed]')].find(button => button.textContent.trim() === label).click()
  )
  await choose('Book a site visit')
  assert.equal(window.location.href, tagged.replace('#book-visit', '#site-visit'))
  assert.ok(input('visitDate').required)
  await choose('Get a quote')
  assert.equal(input('visitDate'), null)
  assert.equal(window.location.href, tagged.replace('#book-visit', '#quote'))
  assert.deepEqual(requests, [])
  assert.deepEqual(conversions, [])
})

test('the visit sitelink checks the date and period and saves only once on a double tap', async t => {
  const original = window.location.href
  dom.reconfigure({ url: original.replace('#quote', '#book-visit') })
  t.after(() => dom.reconfigure({ url: original }))
  const { input, submit, requests, conversions, navigations } = await renderForm(t)
  await act(async () => input('agree').click())
  await act(async () => submit())
  assert.equal(requests.length, 0)
  input('visitDate').value = input('visitDate').min
  await act(async () => input('visitPeriod').click())
  await act(async () => { submit(); submit() })
  assert.equal(requests.length, 1)
  assert.equal(requests[0].enquiryType, 'Site Visit')
  assert.equal(requests[0].attribution.gclid, 'test-click')
  assert.deepEqual(conversions, ['saved-id'])
  assert.deepEqual(navigations, [])
  assert.match(document.activeElement.textContent, /wait for our confirmation/i)
})

test('Shabad rejects invalid numbers in place and only counts a retry with a confirmed CRM ID', async t => {
  t.mock.method(console, 'error', () => {})
  const { input, submit, requests, conversions, navigations } = await renderForm(t, {
    responses: [{ success: true }, { leadId: 'retry-id' }],
  })
  await act(async () => input('agree').click())
  input('name').value = '   '
  await act(async () => submit())
  assert.equal(document.activeElement, input('name'))
  assert.equal(requests.length, 0)
  input('name').value = 'Offline buyer'
  for (const number of ['1234567890', '+971 50 123 4567', '9876543210 ext 1']) {
    input('phone').value = number
    await act(async () => submit())
    assert.equal(document.activeElement, input('phone'))
    assert.match(document.querySelector('#phone-error').textContent, /Indian mobile/)
    assert.equal(input('phone').value, number)
  }
  assert.equal(requests.length, 0)
  input('phone').value = '0091 98765 43210'
  await act(async () => submit())
  assert.equal(requests[0].phone, '9876543210')
  assert.match(document.querySelector('[role="alert"]').textContent, /retry/i)
  assert.equal(document.activeElement, document.querySelector('[role="alert"]'))
  assert.deepEqual(conversions, [])
  assert.deepEqual(navigations, [])
  await act(async () => submit())
  assert.deepEqual(conversions, ['retry-id'])
})

test('Shabad keeps the verified mobile and waits for OTP success before saving', async t => {
  const { input, submit, requests, conversions, sms } = await renderForm(t, { otp: true })
  await act(async () => input('agree').click())
  await act(async () => submit())
  assert.deepEqual(sms, ['+919876543210'])
  assert.deepEqual(requests, [])
  const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  await act(async () => {
    setValue.call(input('otp'), '123456')
    input('otp').dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  await act(async () => submit())
  assert.equal(requests[0].phone, '9876543210')
  assert.deepEqual(conversions, ['saved-id'])
})
