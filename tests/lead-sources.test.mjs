import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

const lib = {}
new Function('require', 'exports', ts.transpileModule(readFileSync(new URL('../src/lib/lead-sources.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(() => ({}), lib)
const { leadMatchesSource, leadOrigin, originLabel, originFilter, sourceLines } = lib
const rule = (key, ...match_terms) => ({ key, name: key, match_terms })

test('a lead shows on the page of its source, and on two when it has two', () => {
  const ads = { source_page: 'Google Ads | Website - /projects/arudra - Book Your Visit' }
  const website = rule('website', 'website', 'google ads')
  assert.equal(leadMatchesSource(ads, website), true)
  assert.equal(leadMatchesSource({ source_page: 'Google Ads' }, website), true, 'from the Google Ads webhook')
  assert.equal(leadMatchesSource({ source_page: 'Website Popup' }, website), true)
  assert.equal(leadMatchesSource(ads, rule('meta', 'meta', 'facebook')), false)
  for (const r of [website, rule('whatsapp', 'whatsapp')]) assert.equal(leadMatchesSource({ source_page: 'Website Popup', whatsapp_at: '2027-01-01' }, r), true, 'later wrote on WhatsApp')
  for (const source_page of [null, '', 'contact', 'Unassigned']) assert.equal(leadMatchesSource({ source_page }, rule('unassigned', 'unassigned')), true)
  assert.equal(leadMatchesSource({ source_page: 'Property Expo' }, rule('property_expo', 'property expo')), true, 'a source added later')
})

test('leads are grouped by form or page, not by campaign, ad or lead number', () => {
  const o = (source_page, name = 'Meta', form_id = null) => leadOrigin({ source_page, form_id }, name)
  assert.equal(o('Meta: shabad form (1492624075833670)'), 'form:1492624075833670')
  assert.equal(o('Meta: shabad form (1492624075833670) | Campaign: X | Ad: Y'), 'form:1492624075833670')
  assert.equal(o('meta_lead_99887766', 'Meta', '1492624075833670'), 'form:1492624075833670')
  assert.equal(o('meta_historical_1676998713847150'), 'meta-unknown')
  assert.equal(o('Website Popup', 'Website'), 'text:Website Popup')
  assert.equal(o('Google Ads | Website - /x - Contact', 'Website'), 'text:Google Ads')
  assert.equal(o('Google Ads | Website - /x - Contact', 'Google Ads'), 'text:Google Ads | Website - /x - Contact')
  assert.equal(o(null), null)
})

test('labels are readable', () => {
  assert.equal(originLabel('text:Website - /projects/arudra - Book Your Visit'), 'Arudra - Book Your Visit')
  assert.equal(originLabel('text:Website - / - Contact'), 'Home page - Contact')
  assert.equal(originLabel('text:Website Popup'), 'Popup')
  assert.equal(originLabel('text:Website'), 'Website')
  assert.equal(originLabel('text:Google Ads'), 'Google Ads')
})

test('a filter value cannot break out of the database filter', () => {
  assert.equal(originFilter('text:a",id.not.is.null,(b'), 'source_page.eq."a\\",id.not.is.null,(b",source_page.ilike."a\\",id.not.is.null,(b | %"')
  assert.equal(originFilter('text:50%_x'), 'source_page.eq."50%_x",source_page.ilike."50\\\\%\\\\_x | %"')
  for (const bad of ['form:1),id.not.is.null', 'x', `text:${'a'.repeat(500)}`]) assert.equal(originFilter(bad), null)
})

test('the source in the list is two short lines', () => {
  const two = (s) => { const l = sourceLines(s); return [l.title, l.detail, l.isMeta] }
  assert.deepEqual(two('Website - /projects/arudra - Book Your Visit'), ['Website', 'Arudra · Book Your Visit', false])
  assert.deepEqual(two('Google Ads | Website - /projects/arudra - Contact Section'), ['Google Ads', 'Website · Arudra · Contact Section', false])
  assert.deepEqual(two('Website - / - Contact'), ['Website', 'Home page · Contact', false])
  assert.deepEqual(two('WhatsApp Bot'), ['WhatsApp Bot', '', false])
  assert.deepEqual(two('Meta: shabad lead form (1492624075833670)'), ['shabad lead form', '', true])
  assert.deepEqual(two('Meta: OTP (1528700042332719) | Campaign: C | Ad: Reel'), ['OTP', 'Reel', true])
  assert.deepEqual(two('meta_historical_1676998713847150'), ['Meta', 'Form not known', true])
  for (const none of [null, undefined, ' ']) assert.deepEqual(two(none), ['Unassigned', '', false])
})
