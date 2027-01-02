import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import ts from 'typescript'

// What we told Meta about its data must stay true: no customer details go to PostHog, no access token goes to the server log.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const nodeRequire = createRequire(import.meta.url)
const load = (path, mocks, globals = {}) => {
  const { outputText } = ts.transpileModule(readFileSync(resolve(root, path), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX } })
  const exports = {}
  new Function('require', 'exports', ...Object.keys(globals), outputText)((n) => mocks[n] ?? nodeRequire(n), exports, ...Object.values(globals))
  return exports
}

test('nothing from the CRM or an invite page goes to PostHog, even when it was already running', async () => {
  const sent = []; let settings = null
  const posthog = { init: (_key, s) => { settings = s }, capture: (event) => { if (settings.before_send({ event })) sent.push(event) } }
  const page = { location: { pathname: '/crm/leads' } }
  process.env.NEXT_PUBLIC_POSTHOG_KEY = 'test'
  const { capturePostHogEvent } = load('src/lib/posthog.tsx', { 'posthog-js': { __esModule: true, default: posthog }, 'next/navigation': {} }, { window: page })
  const at = async (pathname, event) => { page.location.pathname = pathname; capturePostHogEvent(event); await new Promise((r) => setTimeout(r, 20)) }

  await at('/crm/leads', 'crm'); await at('/connect/meta', 'invite')
  assert.equal(settings, null, 'PostHog is not even loaded there')
  await at('/projects', 'public')
  assert.deepEqual(sent, ['public'])
  for (const [pathname, goes] of [['/crm', false], ['/crm/meta', false], ['/CRM/leads', false], ['/connect/meta', false], ['/', true], ['/connectivity', true]]) {
    page.location.pathname = pathname
    assert.equal(settings.before_send({ event: '$autocapture' }) !== null, goes, pathname)
  }
})

test('connecting Facebook writes no access token to the server log', async () => {
  const log = []
  const write = (...args) => log.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '))
  const answers = [
    ['grant_type=fb_exchange_token', { access_token: 'USER-LONG' }], ['/oauth/access_token', { access_token: 'USER-SHORT' }],
    ['/me/permissions', { data: [{ permission: 'leads_retrieval', status: 'granted' }] }], ['/me/accounts', { data: [] }],
    ['/me/businesses', { data: [{ id: 'b1', name: 'Biz', owned_pages: { data: [{ id: 'p1', name: 'Page', access_token: 'PAGE-TOKEN' }] } }] }],
  ]
  Object.assign(process.env, { META_APP_ID: '1', META_APP_SECRET: 'APP-SECRET' })
  const fetch = async (url) => ({ json: async () => answers.find(([part]) => url.includes(part))[1] })
  const meta = load('src/lib/meta.ts', { '@/lib/meta-config': { META_GRAPH_BASE_URL: 'https://graph' }, '@/lib/meta-scopes': {} }, { fetch, console: { log: write, warn: write, error: write, info: write } })
  const res = await meta.exchangeCodeForPermanentPageTokens('CODE', 'https://x/callback')
  assert.equal(res.pages[0].access_token, 'PAGE-TOKEN', 'the connection itself still works')
  assert.ok(log.length >= 3)
  assert.doesNotMatch(log.join('\n'), /USER-LONG|USER-SHORT|PAGE-TOKEN|APP-SECRET|CODE/)
})
