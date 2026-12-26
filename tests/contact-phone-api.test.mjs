import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const originalFetch = globalThis.fetch
globalThis.fetch = async () => { throw new Error('No network is permitted in phone regression tests') }
after(() => { globalThis.fetch = originalFetch })

function loadSource(relativePath, mocks = {}) {
  const loaded = { exports: {} }
  const code = ts.transpileModule(readFileSync(resolve(repositoryRoot, relativePath), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText
  const localRequire = name => {
    if (Object.hasOwn(mocks, name)) return mocks[name]
    if (name.startsWith('@/')) return loadSource(`src/${name.slice(2)}.ts`, mocks)
    return require(name)
  }
  new Function('require', 'module', 'exports', code)(localRequire, loaded, loaded.exports)
  return loaded.exports
}

const { parseContactPhone, normalizeIndianPhoneInput, enquiryPhoneCountries } = loadSource('src/lib/phone-input.ts')
const { shabadVisitBounds, isShabadVisit } = loadSource('src/lib/shabad-visit.ts')

test('Indian number formats retain their existing national storage value', () => {
  for (const input of ['9876543210', '09876543210', '+91 98765 43210', '0091 98765 43210']) {
    assert.equal(normalizeIndianPhoneInput(input), '9876543210')
    assert.deepEqual(parseContactPhone(input), { country: 'IN', e164: '+919876543210', storageValue: '9876543210' })
  }
})

test('the six selectable countries use metadata validation and retain calling codes', () => {
  const examples = require('libphonenumber-js/examples.mobile.json')
  const { getExampleNumber } = require('libphonenumber-js/max')
  for (const { country, callingCode } of enquiryPhoneCountries) {
    // Published library examples stay entirely inside this offline test.
    const example = getExampleNumber(country, examples)
    const parsed = parseContactPhone(example.formatNational(), country)
    assert.ok(parsed, country)
    assert.equal(parsed.country, country)
    assert.equal(parsed.e164, example.number)
    assert.ok(parsed.e164.startsWith(`+${callingCode}`))
    assert.equal(parsed.storageValue, country === 'IN' ? example.nationalNumber : example.number)
  }
  assert.equal(parseContactPhone('050 123 4567', 'AE').storageValue, '+971501234567')
  assert.equal(parseContactPhone('00971 50 123 4567').storageValue, '+971501234567')
})

test('malformed, truncated, overlong and non-mobile numbers are rejected without extraction', () => {
  for (const input of ['', '+97150123456', '+9715012345678', '++971501234567', '+999501234567', '+971501234567 ext 2', 'call +971501234567', '+971/501234567', '0501234567', '+971 4 123 4567', '1234567890']) {
    assert.equal(parseContactPhone(input), null, input)
  }
})

function contactApiFixture() {
  const calls = { sanity: [], supabase: [], notifications: [] }
  const { POST } = loadSource('src/app/api/contact/route.ts', {
    'next/server': { NextResponse: { json: (body, options) => ({ body, status: options?.status || 200 }) } },
    '@/lib/redis': { contactRateLimiter: null },
    '@/lib/resend': {
      resend: null,
      sendContactNotification: async lead => { calls.notifications.push(lead) },
    },
    '@/lib/sanity': {
      client: { fetch: async () => { throw new Error('No CMS read expected for the short form') } },
      writeClient: { create: async lead => {
        calls.sanity.push(lead)
        return { _id: 'offline-saved-lead' }
      } },
    },
    '@/lib/supabase/server': {
      createServiceClient: () => ({ from: () => ({ insert: async lead => {
        calls.supabase.push(lead)
        return { error: null }
      } }) }),
    },
  })
  const submit = (phone, attribution, fields = {}) => POST({ json: async () => ({
    name: 'Offline regression test',
    phone,
    project: 'ARUDRA EXOTICA EARTHSTAY VILLAS',
    location: 'Kothur',
    enquiryType: 'Pricing Details',
    sourcePage: 'Website - /projects/arudra - Book Your Visit',
    attribution,
    ...fields,
  }) })
  return { calls, submit }
}

test('the contact API saves the full UAE country code in both stores and the team notification', async () => {
  const { calls, submit } = contactApiFixture()
  const response = await submit('+971 50 123 4567')
  assert.equal(response.status, 200)
  assert.equal(response.body.leadId, 'offline-saved-lead')
  for (const leads of Object.values(calls)) {
    assert.equal(leads.length, 1)
    assert.equal(leads[0].phone, '+971501234567')
  }
})

test('the contact API retains legacy Indian phone storage', async () => {
  const { calls, submit } = contactApiFixture()
  assert.equal((await submit('+91 98765 43210')).status, 200)
  assert.equal(calls.sanity[0].phone, '9876543210')
  assert.equal(calls.supabase[0].phone, '9876543210')
})

test('Google campaign ID reaches both CRM stores after server sanitization', async () => {
  const { calls, submit } = contactApiFixture()
  const attribution = { utm_id: '123456789', utm_source: 'google', utm_medium: 'cpc' }
  const response = await submit('+971501234567', { ...attribution, email: 'discard@example.test', utm_content: '<script>' })
  assert.equal(response.status, 200)
  assert.deepEqual(calls.sanity[0].attribution, attribution)
  assert.match(calls.sanity[0].sourcePage, /^Google Ads \| /)
  assert.equal(calls.notifications[0].sourcePage, calls.sanity[0].sourcePage)
  assert.match(calls.supabase[0].message, /"utm_id":"123456789"/)
  assert.doesNotMatch(calls.supabase[0].message, /discard|<script>/)
})

test('invalid API phone values fail before any CRM write or notification', async () => {
  const { calls, submit } = contactApiFixture()
  for (const phone of ['+97150123456', '+9715012345678', 'text +971501234567', { number: '+971501234567' }, 971501234567]) {
    assert.equal((await submit(phone)).status, 400)
  }
  assert.deepEqual(calls, { sanity: [], supabase: [], notifications: [] })
})

test('site visits use tomorrow through day 30 in India across midnight and year boundaries', () => {
  assert.deepEqual(shabadVisitBounds(new Date('2026-12-31T18:29:59Z')), { min: '2027-01-01', max: '2027-01-30' })
  assert.deepEqual(shabadVisitBounds(new Date('2026-12-31T18:30:00Z')), { min: '2027-01-02', max: '2027-01-31' })
  const now = new Date('2027-02-11T00:00:00Z')
  const check = (date, fields = {}) => isShabadVisit({ date, period: 'morning', ...fields }, now)
  for (const date of ['2027-02-11', '2027-02-29', '2027-02-30', '2027-03-14', '2027-2-19', '2027-02-17T10:30Z']) {
    assert.equal(check(date), false, date)
  }
  assert.ok(check('2027-02-12'))
  assert.ok(check('2027-03-13', { period: 'afternoon', plot: '254' }))
  assert.ok(isShabadVisit({ date: '2028-02-29', period: 'morning' }, new Date('2028-02-10T00:00:00Z')))
})

const visitFields = () => ({
  location: 'Shabad', project: 'Collaborate County', enquiryType: 'Site Visit',
  sourcePage: 'Website - /shabad-open-plots - Site Visit',
  shabadVisitConsent: true,
  shabadVisit: { date: shabadVisitBounds().max, period: 'afternoon', size: '167', plot: '150' },
})

test('site visit preferences and attribution reach both stores and sales as an unconfirmed request', async () => {
  const { calls, submit } = contactApiFixture()
  const attribution = { utm_id: '123456789', utm_source: 'google', utm_medium: 'cpc' }
  const fields = visitFields()
  const response = await submit('9876543210', attribution, { ...fields, message: 'Already confirmed' })
  assert.equal(response.body.leadId, 'offline-saved-lead')
  for (const records of Object.values(calls)) assert.equal(records.length, 1)
  const lead = calls.supabase[0]
  assert.equal(lead.enquiry_type, 'Site Visit')
  assert.equal(lead.status, 'new')
  assert.match(lead.source_page, /^Google Ads \| Website - \/shabad-open-plots/)
  assert.match(lead.message, /"utm_id":"123456789"/)
  assert.deepEqual(calls.sanity[0].attribution, attribution)
  assert.equal(calls.notifications[0].enquiryType, 'Site Visit')
  const preferred = new Date(fields.shabadVisit.date).toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric',
  })
  for (const text of [lead.message, calls.sanity[0].budget, calls.notifications[0].message]) {
    assert.ok(text.includes(preferred))
    assert.match(text, /afternoon \(IST\)/)
    assert.match(text, /must confirm/i)
    assert.match(text, /167 sq yd/)
    assert.match(text, /Plot 150/)
    assert.doesNotMatch(text, /Already confirmed/)
  }
  const minimal = { ...fields, project: 'COLLABORATE COUNTY', shabadVisit: { date: fields.shabadVisit.date, period: 'morning' } }
  assert.equal((await submit('9876543210', undefined, minimal)).status, 200)
  assert.match(calls.notifications[1].message, /morning \(IST\)/)
  assert.doesNotMatch(calls.notifications[1].message, /undefined|Preferred size|Interested in Plot/)
})

test('reject malformed, out-of-scope or unconsented visits before CRM writes and notifications', async () => {
  const { calls, submit } = contactApiFixture()
  const valid = visitFields()
  const badVisits = [null, [], 'tomorrow', {}, { date: 'yesterday' }, { period: 'anytime' },
    { size: 150 }, { size: '731' }, { plot: '255' }, { plot: '39' }, { plot: 150 }, { plot: '40 and 41' }]
  for (const fields of [
    { shabadVisitConsent: false }, { shabadVisitConsent: 'true' }, { shabadVisitConsent: undefined },
    { name: '   ' }, { name: 4 }, { location: 'Shadnagar' }, { project: 'ARUDRA' }, { project: 4 }, { enquiryType: 'Pricing Details' },
    ...badVisits.map(v => ({ shabadVisit: v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length > 0
      ? { ...valid.shabadVisit, ...v } : v })),
  ]) {
    const result = await submit('9876543210', undefined, { ...valid, ...fields })
    assert.equal(result.status, 400, JSON.stringify(fields))
  }
  assert.deepEqual(calls, { sanity: [], supabase: [], notifications: [] })
})
