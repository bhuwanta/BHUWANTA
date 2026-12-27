import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('the sidebar shows the name saved in Users (profiles), not only the copy inside the login', () => {
  const layout = read('src/app/(CRM_SOFTWARE)/crm/layout.tsx')
  assert.match(layout, /from\('profiles'\)\.select\('name, role'\)\.eq\('id', user\.id\)/)
  assert.match(layout, /setUserName\(profile\?\.name\?\.trim\(\) \|\|/)
  assert.match(layout, /setUserRole\(profile\?\.role \|\|/)
  // Users writes that same record when a person is added or edited
  const users = read('src/app/(CRM_SOFTWARE)/crm/users/actions.ts')
  assert.match(users, /\.upsert\(\{ id: data\.user\.id, email, role: role, name: name \}/)
  assert.match(users, /\.update\(\{ role, name \}\)/)
})

test('phones and tablets: boxes do not zoom on iPhone, and every list switches to cards with the menu', () => {
  const crm = 'src/app/(CRM_SOFTWARE)/crm/'
  assert.match(read(crm + 'layout.tsx'), /import '\.\/crm-mobile\.css'/)
  const css = read(crm + 'crm-mobile.css')
  assert.match(css, /@media \(max-width: 1023px\)/)
  assert.match(css, /\.crm-themed textarea \{ font-size: 16px; \}/)
  // The menu is a drawer below 1024px (lg). A table that appears earlier would be cut off on a tablet.
  for (const page of ['DashboardClient.tsx', 'leads/LeadsClient.tsx', 'users/UsersClient.tsx', 'receipts/ReceiptsClient.tsx', 'recordings/RecordingsClient.tsx', 'modules/components/Alerts.tsx']) {
    const code = read(crm + page)
    assert.match(code, /lg:hidden/, page)
    assert.doesNotMatch(code, /\bmd:hidden\b|hidden md:block/, page)
  }
})

test('phones: the keyboard never hides the box being typed in, and Users emails are not cut in the middle', () => {
  assert.match(read('src/app/(CRM_SOFTWARE)/layout.tsx'), /interactiveWidget: 'resizes-content'/)
  assert.match(read('src/app/(CRM_SOFTWARE)/crm/layout.tsx'), /shorter && window\.innerWidth < 1024 && box\?\.matches\('input, textarea'\)\) box\.scrollIntoView/)
  const users = read('src/app/(CRM_SOFTWARE)/crm/users/UsersClient.tsx')
  assert.match(users, /<wbr \/>@\{user\.email\.split\('@'\)/)
  // The two password boxes on the set-password page are 16px on phones too
  const password = read('src/app/(auth)/crm/update-password/page.tsx')
  assert.equal(password.match(/text-base lg:text-sm/g)?.length, 2)
})

test('the top bar on phones shows the company name saved in Settings', () => {
  const layout = read('src/app/(CRM_SOFTWARE)/crm/layout.tsx')
  assert.match(layout, /const \{ branding \} = useBranding\(\)/)
  assert.match(layout, /\{branding\.name \? <span className="truncate">\{branding\.name\}<\/span>/)
})

test('phones: no empty strip under CRM pages, and the last card keeps its space below', () => {
  assert.match(read('src/app/(CRM_SOFTWARE)/crm/crm-mobile.css'), /body:has\(> \.crm-themed\) \{ min-height: 0;/)
  assert.match(read('src/app/(CRM_SOFTWARE)/crm/layout.tsx'), /min-h-fit lg:min-h-0/)
})
