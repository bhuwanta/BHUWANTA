import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const wait = (ms = 90) => new Promise((r) => setTimeout(r, ms))

/** A browser with a history, and Next.js listening to it. Like Chrome, Back skips a step that added another one without a touch. */
function browser(path = '/crm/leads') {
  const entries = [{ path: '/crm', state: null }, { path, state: null }]; let at = 1; let touched = true
  const heard = { popstate: [], click: [] }; const next = []
  const location = { get pathname() { return entries[at].path }, get href() { return 'https://x.test' + entries[at].path }, origin: 'https://x.test' }
  const move = (to) => { if (to < 0 || to >= entries.length || to === at) return; at = to; touched = false; let stopped = false; heard.popstate.forEach((f) => f({ stopImmediatePropagation() { stopped = true } })); if (!stopped) next.push(entries[at].path) }
  const win = {
    location,
    history: { get state() { return entries[at].state }, pushState(state) { entries[at].skip = !touched; touched = false; entries.splice(at + 1); entries.push({ path: entries[at].path, state }); at++ }, replaceState(state) { entries[at].state = state }, go: (n) => setTimeout(() => move(at + n), 5) },
    addEventListener: (k, f) => heard[k].push(f), removeEventListener: (k, f) => { heard[k] = heard[k].filter((x) => x !== f) },
  }
  const { outputText } = ts.transpileModule(readFileSync(resolve(root, 'src/lib/popup-back.ts'), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } })
  const mod = { exports: {} }; new Function('module', 'exports', outputText)(mod, mod.exports)
  const back = mod.exports.createPopupBack(() => win)
  back.pageShown(path); back.start()
  const popup = (may = () => true) => { const p = { open: true }; touched = true; const gone = back.opened(() => { if (may()) p.close() }); p.close = () => { touched = true; if (p.open) { p.open = false; gone() } }; return p }
  return {
    back, popup, next, entries, where: () => [location.pathname, at], pressBack() { let to = at - 1; while (to > 0 && entries[to].skip) to--; move(to) }, forward: () => move(at + 1),
    wipeState() { entries[at].state = { __NA: true } },
    click: (pathname) => heard.click.forEach((f) => f({ button: 0, target: { closest: () => ({ target: '', hasAttribute: () => false, origin: location.origin, pathname }) } })),
    goTo(pathname) { entries.splice(at + 1); entries.push({ path: pathname, state: null }); at++; back.pageShown(pathname) },
  }
}

test('Back closes the popup and stays on the page; the next Back leaves it', async () => {
  const b = browser(); const p = b.popup(); await wait()
  b.pressBack(); await wait()
  assert.deepEqual([p.open, b.where(), b.next], [false, ['/crm/leads', 1], []], 'Next.js hears nothing, so a running refresh is not dropped')
  b.pressBack()
  assert.deepEqual([b.where(), b.next], [['/crm', 0], ['/crm']])
})

test('a popup closed with its own button leaves no extra Back behind', async () => {
  const b = browser()
  for (let i = 0; i < 3; i++) { const p = b.popup(); await wait(); p.close(); await wait() }
  assert.deepEqual([b.where(), b.next], [['/crm/leads', 1], []])
  const quick = b.popup(); quick.close(); await wait()
  assert.deepEqual(b.where(), ['/crm/leads', 1])
  const first = b.popup(); await wait(); first.close(); const second = b.popup(); await wait()
  assert.deepEqual(b.where(), ['/crm/leads', 2], 'one popup in place of another')
  b.pressBack(); await wait()
  assert.deepEqual([second.open, b.where()], [false, ['/crm/leads', 1]])
})

test('with a popup on top of another, Back closes one at a time', async () => {
  const b = browser(); const under = b.popup(); await wait(); const top = b.popup(); await wait()
  b.pressBack(); await wait(); assert.deepEqual([top.open, under.open], [false, true])
  b.pressBack(); await wait(); assert.deepEqual([under.open, b.where()], [false, ['/crm/leads', 1]])
})

test('a popup that is saving stays open, and Back works again afterwards', async () => {
  const b = browser(); let saving = true; const p = b.popup(() => !saving); await wait()
  for (let i = 0; i < 3; i++) { b.pressBack(); await wait(); assert.deepEqual([p.open, b.where()], [true, ['/crm/leads', 2]], 'also when Back is pressed again without touching the page') }
  saving = false; b.pressBack(); await wait(); assert.deepEqual([p.open, b.where()], [false, ['/crm/leads', 1]])
})

test('a refresh that wipes the mark, and Forward after Back, do no harm', async () => {
  const b = browser(); const p = b.popup(); await wait(); b.wipeState()
  p.close(); await wait(); assert.deepEqual(b.where(), ['/crm/leads', 1])
  const q = b.popup(); await wait(); b.pressBack(); await wait(); assert.equal(q.open, false)
  b.forward(); await wait(); assert.deepEqual(b.where(), ['/crm/leads', 1])
})

test('a link in the phone menu opens its page, and Back from there needs one press', async () => {
  const b = browser(); const menu = b.popup(); await wait()
  b.click('/crm/reports'); menu.close(); await wait()
  assert.deepEqual(b.where(), ['/crm/leads', 2], 'the history is left alone while the new page loads')
  b.goTo('/crm/reports'); await wait()
  assert.deepEqual(b.where(), ['/crm/reports', 3])
  b.pressBack(); assert.deepEqual(b.next, ['/crm/leads'], 'a real page change goes to Next.js'); b.back.pageShown('/crm/leads'); await wait()
  assert.deepEqual([b.where(), b.next], [['/crm/leads', 1], ['/crm/leads']])
})

test('every CRM popup closes with Back', () => {
  const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.tsx') ? [join(dir, e.name)] : []))
  const all = [...files(resolve(root, 'src/app/(CRM_SOFTWARE)')), ...['FollowUpDialog.tsx', 'calls/CallModal.tsx'].map((f) => resolve(root, 'src/components', f))]
  const count = (s, re) => (s.match(re) || []).length
  for (const f of all) { const s = readFileSync(f, 'utf8'); assert.equal(count(s, /<BackCloses /g), count(s, /fixed inset-0/g), f) }
  assert.match(readFileSync(resolve(root, 'src/app/(CRM_SOFTWARE)/crm/layout.tsx'), 'utf8'), /<PopupBackListener \/>/)
})
