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
