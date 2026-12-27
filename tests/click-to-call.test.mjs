import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import QRCode from 'qrcode'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, beforeEach, test } from 'node:test'
import ts from 'typescript'

// Click to call, offline: the real actions, routes and libraries against an in-memory database,
// a pretend Google Drive and a pretend Firebase. Nothing here can dial, upload or read live data.
const require = createRequire(import.meta.url)
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const realFetch = globalThis.fetch
after(() => { globalThis.fetch = realFetch })

process.env.SMTP_ENCRYPTION_KEY = 'ab'.repeat(32)
process.env.GOOGLE_DRIVE_CLIENT_ID = 'id'
process.env.GOOGLE_DRIVE_CLIENT_SECRET = 'secret'
process.env.FIREBASE_ANDROID_APP_ID = '1:123456:android:abcdef'
process.env.FIREBASE_ANDROID_API_KEY = 'public-key'
process.env.CRON_SECRET = 'cron-secret'
process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({
  project_id: 'demo', client_email: 'x@demo.test', private_key: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }),
})

// --- In-memory Supabase ----------------------------------------------------------------------
const UNIQUE = {
  lead_calls: [(a, b) => a.device_call_key && a.device_id === b.device_id && a.device_call_key === b.device_call_key,
    (a, b) => a.status === 'requested' && b.status === 'requested' && a.device_id === b.device_id],
  call_recording_folders: [(a, b) => a.day === b.day],
  google_drive_connection: [(a, b) => a.id === b.id],
}
const DEFAULTS = {
  lead_calls: () => ({ lead_id: null, phone_key: '', device_call_key: null, status: 'requested', fail_reason: null, requested_at: new Date().toISOString(), started_at: null, duration_seconds: 0, result: null, note: null, recording_status: 'none', drive_file_id: null }),
  call_devices: () => ({ revoked_at: null, push_token: null, health: {} }),
  call_pairing_codes: () => ({ used_at: null }),
  call_recording_folders: () => ({ ready: false }),
  call_recording_access_log: () => ({ created_at: new Date().toISOString() }),
}
function database(tables) {
  const cmp = (f) => (c, v) => (r) => r[c] != null && f(r[c], v)
  return {
    from(name) {
      const rows = (tables[name] ||= [])
      const tests = []; let op = 'read'; let body; let opts; let sort; let max = Infinity
      const q = {}
      const where = { eq: (c, v) => (r) => r[c] === v, neq: (c, v) => (r) => r[c] !== v, is: (c, v) => (r) => (r[c] ?? null) === v, in: (c, v) => (r) => v.includes(r[c]), gt: cmp((a, b) => a > b), gte: cmp((a, b) => a >= b), lt: cmp((a, b) => a < b), lte: cmp((a, b) => a <= b) }
      for (const k of Object.keys(where)) q[k] = (c, v) => { tests.push(where[k](c, v)); return q }
      q.not = (c) => { tests.push((r) => r[c] != null); return q }
      q.ilike = (c, p) => { const re = new RegExp(p.replace(/%/g, '.*'), 'i'); tests.push((r) => re.test(r[c] || '')); return q }
      q.or = (text) => { const parts = text.split(',').map((t) => /^(\w+)\.eq\.(.*)$/.exec(t)).map((m) => (r) => r[m[1]] === m[2].replace(/"/g, '')); tests.push((r) => parts.some((f) => f(r))); return q }
      q.select = (_c, o) => { opts = { ...opts, ...o }; return q }
      q.order = (c, o) => { sort = [c, o?.ascending === false ? -1 : 1]; return q }
      q.limit = (n) => { max = n; return q }
      for (const k of ['insert', 'update', 'upsert', 'delete']) q[k] = (b, o) => { op = k; body = b; opts = o; return q }
      const run = () => {
        const clash = (row) => (UNIQUE[name] || []).some((f) => rows.some((r) => r !== row && f(row, r)))
        if (op === 'insert' || op === 'upsert') {
          const row = { id: randomUUID(), ...DEFAULTS[name]?.(), ...body }
          if (clash(row)) {
            if (op === 'insert') return { data: null, error: { code: '23505', message: 'duplicate' } }
            if (opts?.ignoreDuplicates) return { data: [], error: null }
            rows.splice(0, rows.length, ...rows.filter((r) => !(UNIQUE[name] || []).some((f) => f(row, r))))
          }
          rows.push(row); return { data: [{ ...row }], error: null }
        }
        const hit = rows.filter((r) => tests.every((f) => f(r)))
        if (op === 'update') hit.forEach((r) => Object.assign(r, body))
        if (op === 'delete') tables[name] = rows.filter((r) => !hit.includes(r))
        const out = sort ? [...hit].sort((a, b) => (a[sort[0]] < b[sort[0]] ? -1 : 1) * sort[1]) : hit
        return { data: out.slice(0, max).map((r) => ({ ...r })), count: hit.length, error: null }
      }
      q.maybeSingle = async () => { const r = run(); return { ...r, data: r.data?.[0] ?? null } }
      q.single = q.maybeSingle
      q.then = (ok, no) => Promise.resolve(run()).then(ok, no)
      return q
    },
  }
}

// --- Pretend Google ---------------------------------------------------------------------------
let google
function resetGoogle() {
  google = { files: new Map(), signals: [], ids: 0, folderPosts: [], pushStatus: 200, quota: false }
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input)); const method = init.method || 'GET'
    const reply = (b, status = 200, headers = {}) => new Response(b === null ? null : typeof b === 'string' ? b : JSON.stringify(b), { status, headers })
    if (url.host === 'oauth2.googleapis.com') return reply({ access_token: 't', expires_in: 3600 })
    if (url.host === 'fcm.googleapis.com') { google.signals.push(JSON.parse(init.body).message); return reply(google.pushStatus === 200 ? {} : { error: 'UNREGISTERED' }, google.pushStatus) }
    assert.equal(url.host, 'www.googleapis.com', `unexpected request to ${url}`)
    if (url.pathname.endsWith('/generateIds')) return reply({ ids: [`g${++google.ids}`] })
    if (url.pathname === '/upload/drive/v3/files') {
      if (google.quota) return reply({ error: 'storageQuotaExceeded' }, 403)
      const meta = JSON.parse(init.body); google.lastUpload = meta
      return reply('', 200, { location: `https://upload.test/${meta.id}` })
    }
    const id = decodeURIComponent(url.pathname.split('/').pop())
    if (method === 'POST') { const f = JSON.parse(init.body); google.folderPosts.push(f.name); if (google.files.has(f.id)) return reply({}, 409); google.files.set(f.id, f); return reply({ id: f.id }) }
    if (!google.files.has(id)) return reply({}, 404)
    if (method === 'DELETE') { google.files.delete(id); return reply(null, 204) }
    if (url.searchParams.get('alt') === 'media') return reply('audio', init.headers.Range ? 206 : 200, { 'content-length': '5', ...(init.headers.Range ? { 'content-range': 'bytes 0-4/5' } : {}) })
    return reply({ id, size: String(google.files.get(id).size || 0), trashed: !!google.files.get(id).trashed })
  }
}
const upload = (size = google.lastUpload && 1000) => google.files.set(google.lastUpload.id, { ...google.lastUpload, size })

// --- One CRM ---------------------------------------------------------------------------------
const LEAD = '00000000-0000-4000-8000-000000000001'
function crm() {
  const tables = {
    leads: [{ id: LEAD, name: 'Ravi Kumar', phone: '98765 43210', status: 'new', created_at: '2026-12-01T00:00:00Z' }],
    lead_statuses: ['new', 'contacted', 'interested', 'call_later', 'site_visit_scheduled'].map((key) => ({ key, name: key })),
    profiles: [], call_devices: [], google_drive_connection: [],
  }
  const db = database(tables)
  const access = { user: 'priya', leads: 'edit', recordings: 'none', super: false }
  const people = { priya: 'Priya', anil: 'Anil', boss: 'Boss' }
  for (const [id, name] of Object.entries(people)) tables.profiles.push({ id, name })
  const alerts = []
  const staff = () => ({ id: access.user, email: '', role: '', isSuperAdmin: access.super })
  const mocks = {
    '@/lib/supabase/server': { createServiceClient: () => db, createClient: async () => db },
    'next/cache': { revalidatePath: () => {} },
    '@/lib/auth/permissions': {
      requireCrmAction: async (m, level = 'view') => {
        const have = m === 'super_admin' ? (access.super ? 'edit' : 'none') : access[m] || 'none'
        if (have === 'none' || (level === 'edit' && have !== 'edit')) throw new Error('Not authorized.')
        return staff()
      },
      getEffectivePermissions: async () => ({ leads: access.leads, recordings: access.recordings }), getCrmStaff: async () => staff(),
    },
    '@/lib/monitoring/alerts': { sendSystemMonitoringAlert: async (a) => { alerts.push(a) } },
    '@/lib/redis': { redis: null }, 'next/server': { NextResponse: Response }, '@upstash/ratelimit': {},
  }
  const cache = {}
  const load = (path) => {
    if (cache[path]) return cache[path].exports
    const mod = (cache[path] = { exports: {} })
    const code = ts.transpileModule(readFileSync(resolve(root, path), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText
    const local = (n) => mocks[n] ?? (n.startsWith('@/') ? load(`src/${n.slice(2)}.ts`) : n.startsWith('./') ? load(`${dirname(path)}/${n.slice(2)}.ts`) : require(n))
    new Function('require', 'module', 'exports', code)(local, mod, mod.exports)
    return mod.exports
  }
  const pair = (user, token = `${user}-`.padEnd(43, 'x')) => {
    const row = { id: randomUUID(), user_id: user, token_hash: createHash('sha256').update(token).digest('hex'), push_token: `push-${user}`, revoked_at: null, health: {} }
    tables.call_devices.push(row)
    return { row, post: async (path, body) => { const r = await load(`src/app/api/phone/${path}/route.ts`).POST(new Request('https://x.test', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) })); return { status: r.status, body: await r.json() } } }
  }
  const connectDrive = () => tables.google_drive_connection.push({ id: true, refresh_token_enc: load('src/lib/email/secret-box.ts').sealSecret('refresh'), root_folder_id: null })
  const audio = (id, { query = '', range } = {}) => load('src/app/api/crm/calls/[id]/audio/route.ts').GET(new Request(`https://x.test/a${query}`, { headers: range ? { range } : {} }), { params: Promise.resolve({ id }) })
  return { db, tables, access, alerts, load, pair, connectDrive, audio, calls: () => tables.lead_calls || [], actions: load('src/app/(CRM_SOFTWARE)/crm/leads/call-actions.ts'), recordings: load('src/app/(CRM_SOFTWARE)/crm/recordings/actions.ts') }
}
let n = 0
const talk = (over = {}) => ({ key: `k${++n}`, number: '9876543210', direction: 'outgoing', startedAt: Date.now() - 60_000, durationSeconds: 40, phoneNow: Date.now(), ...over })
beforeEach(resetGoogle)

// --- Dialling --------------------------------------------------------------------------------
test('a call sends the phone only an id; the phone claims the number once', async () => {
  const c = crm(); const phone = c.pair('priya')
  const r = await c.actions.startCall(LEAD)
  assert.equal(r.ok, true)
  assert.deepEqual(google.signals[0].data, { type: 'dial', callId: r.callId })
  assert.deepEqual([google.signals[0].token, google.signals[0].android.ttl], ['push-priya', '15s'])
  assert.deepEqual((await phone.post('calls/claim', { callId: r.callId })).body, { number: '+919876543210' })
  assert.equal((await phone.post('calls/claim', { callId: r.callId })).status, 410)
})

test('an expired signal, another phone or a removed phone never dials', async () => {
  const c = crm(); const phone = c.pair('priya'); const other = c.pair('anil')
  const { callId } = await c.actions.startCall(LEAD)
  assert.equal((await other.post('calls/claim', { callId })).status, 410)
  c.calls()[0].expires_at = new Date(Date.now() - 1000).toISOString()
  assert.equal((await phone.post('calls/claim', { callId })).status, 410)
  phone.row.revoked_at = new Date().toISOString()
  for (const path of ['calls/claim', 'calls/report', 'calls/failed', 'recordings/start', 'recordings/finish', 'health']) assert.equal((await phone.post(path, { callId })).status, 401, path)
})

test('double click makes one call, and the phone not answering is reported', async () => {
  const c = crm(); c.pair('priya')
  const [a, b] = await Promise.all([c.actions.startCall(LEAD), c.actions.startCall(LEAD)])
  assert.equal([a, b].filter((r) => r.ok).length, 1)
  assert.equal(c.calls().length, 1)
  c.calls()[0].expires_at = new Date(Date.now() - 1).toISOString()
  c.load('src/lib/calls/server.ts')
  const res = await c.load('src/app/api/crm/calls/[id]/status/route.ts').GET(new Request('https://x.test'), { params: Promise.resolve({ id: c.calls()[0].id }) })
  const view = await res.json()
  assert.deepEqual([view.status, view.failReason], ['failed', 'offline'])
})

test('dial codes, premium numbers and other countries are refused', async () => {
  const c = crm(); c.pair('priya')
  const { dialablePhoneNumber } = c.load('src/lib/phone-input.ts')
  for (const bad of ['**21*9876543210#', '*#06#', '9876543210;1', '+1 415 555 2671', '+44 7911 123456', '+979123456789', '100', '', 'abc']) {
    assert.equal(dialablePhoneNumber(bad), null, bad)
    c.tables.leads[0].phone = bad
    assert.equal((await c.actions.startCall(LEAD)).ok, false, bad)
  }
  assert.equal(google.signals.length, 0)
  assert.equal(dialablePhoneNumber('098765 43210'), '+919876543210')
  assert.equal(dialablePhoneNumber('+971 50 123 4567'), '+971501234567')
})

test('calling needs Leads edit, a paired phone, and asks first when a colleague just called', async () => {
  const c = crm()
  assert.equal((await c.actions.startCall(LEAD)).needsPhone, true)
  c.pair('priya'); c.pair('anil')
  c.access.leads = 'view'; assert.match((await c.actions.startCall(LEAD)).error, /permission/)
  c.access.leads = 'edit'; assert.equal((await c.actions.startCall(LEAD)).ok, true)
  c.access.user = 'anil'
  const r = await c.actions.startCall(LEAD)
  assert.equal(r.recent, true); assert.match(r.error, /^Priya called this person/)
  assert.equal((await c.actions.startCall(LEAD, true)).ok, true)
})

test('an uninstalled app is noticed, and one minute allows six calls', async () => {
  const c = crm(); const phone = c.pair('priya')
  google.pushStatus = 404
  assert.equal((await c.actions.startCall(LEAD)).needsPhone, true)
  assert.equal(phone.row.push_token, null)
  google.pushStatus = 200; phone.row.push_token = 'new'
  for (let i = 0; i < 5; i++) { assert.equal((await c.actions.startCall(LEAD, true)).ok, true); c.calls().at(-1).status = 'failed' }
  assert.match((await c.actions.startCall(LEAD, true)).error, /Too many calls/)
})

// --- Saving calls ----------------------------------------------------------------------------
test('every call is its own entry; a repeated report is not', async () => {
  const c = crm(); const phone = c.pair('priya')
  const { callId } = await c.actions.startCall(LEAD)
  await phone.post('calls/claim', { callId })
  await c.actions.saveCallNote(callId, { status: 'interested', leadId: LEAD, note: 'Wants a site visit' })
  const first = talk({ callId, startedAt: Date.now(), durationSeconds: 0 })
  assert.deepEqual((await phone.post('calls/report', first)).body, { id: callId, recording: 'none' })
  assert.equal(c.calls()[0].note, 'Wants a site visit')
  const second = talk()
  const a = await phone.post('calls/report', second); const b = await phone.post('calls/report', second)
  assert.equal(a.body.id, b.body.id); assert.equal(a.body.recording, 'pending')
  await phone.post('calls/report', talk({ direction: 'incoming' }))
  assert.deepEqual(c.calls().map((x) => [x.direction, x.lead_id, x.recording_status]), [['outgoing', LEAD, 'none'], ['outgoing', LEAD, 'pending'], ['incoming', LEAD, 'pending']])
})

test('personal and hidden numbers are kept, and join a lead that is added later', async () => {
  const c = crm(); const phone = c.pair('priya')
  await phone.post('calls/report', talk({ number: '9123456780', direction: 'incoming' }))
  await phone.post('calls/report', talk({ number: '', direction: 'incoming' }))
  await phone.post('calls/report', talk({ number: '1800', direction: 'outgoing' }))
  assert.deepEqual(c.calls().map((x) => [x.phone_key, x.lead_id]), [['+919123456780', null], ['', null], ['1800', null]])
  const later = '00000000-0000-4000-8000-000000000002'
  c.tables.leads.push({ id: later, name: 'New', phone: '+91 91234 56780', created_at: '2026-12-20T00:00:00Z' })
  assert.equal((await c.actions.getLeadCalls(later)).data.length, 1)
  assert.equal((await c.actions.getCallSummaries([later]))[later].calls, 1)
})

test('a phone with a wrong clock is placed on server time', () => {
  const { serverStart } = crm().load('src/lib/calls/server.ts')
  const now = Date.parse('2026-12-27T10:00:00Z'); const wrong = now - 3 * 86_400_000
  assert.equal(serverStart({ startedAt: wrong - 60_000, phoneNow: wrong }, now).toISOString(), '2026-12-27T09:59:00.000Z')
  assert.equal(serverStart({ startedAt: now - 60_000, phoneNow: now - 500 }, now).toISOString(), '2026-12-27T09:59:00.000Z')
})

// --- Recordings ------------------------------------------------------------------------------
test('file names carry the lead, number, time and direction, safely', () => {
  const { recordingFileName: f } = crm().load('src/lib/calls/shared.ts')
  const at = '2026-12-27T05:35:00Z'
  assert.equal(f({ leadName: 'Ravi Kumar', phoneKey: '+919876543210', at, direction: 'outgoing', ext: 'm4a' }), 'Ravi Kumar - 9876543210 - 11-05 AM - Outgoing.m4a')
  assert.equal(f({ leadName: null, phoneKey: '', at, direction: 'incoming', ext: 'mp3' }), 'Not a lead - Private number - 11-05 AM - Incoming.mp3')
  assert.equal(f({ leadName: '../a/b\\c:"<x>\u202E', phoneKey: '+971501234567', at, direction: 'incoming', ext: 'm4a' }), 'a b c x - 971501234567 - 11-05 AM - Incoming.m4a')
  assert.match(f({ leadName: 'రవి', phoneKey: '', at, direction: 'incoming', ext: 'm4a' }), /^రవి - /)
})

async function savedCall(c, phone, over) {
  const { body } = await phone.post('calls/report', talk(over))
  const start = await phone.post('recordings/start', { callId: body.id, size: 1000, mime: 'audio/mp4' })
  assert.match(start.body.url, /^https:\/\/upload\.test\//)
  upload()
  assert.equal((await phone.post('recordings/finish', { callId: body.id })).status, 200)
  return body.id
}

test('a recording goes to its own day folder once, and is saved only when Drive has all of it', async () => {
  const c = crm(); const phone = c.pair('priya'); c.connectDrive()
  const { body } = await phone.post('calls/report', talk({ startedAt: Date.now() - 1000 }))
  const start = () => phone.post('recordings/start', { callId: body.id, size: 1000, mime: 'audio/mp4' })
  await start(); const id = google.lastUpload.id
  assert.equal((await phone.post('recordings/finish', { callId: body.id })).status, 409)
  await start(); assert.equal(google.lastUpload.id, id, 'a retry keeps the same file')
  upload(400); assert.equal((await phone.post('recordings/finish', { callId: body.id })).status, 409)
  upload(1000)
  assert.deepEqual((await start()).body, { done: true })
  assert.equal(c.calls()[0].recording_status, 'saved')
  await savedCall(c, phone)
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)
  assert.deepEqual([...new Set(google.folderPosts)], ['Bhuwanta Call Recordings', today])
  assert.equal(google.folderPosts.length, 2)
})

test('two phones uploading first at the same moment share one day folder', async () => {
  const c = crm(); c.connectDrive()
  const phones = [c.pair('priya'), c.pair('anil')]
  const ids = await Promise.all(phones.map(async (p) => (await p.post('calls/report', talk())).body.id))
  await Promise.all(phones.map((p, i) => p.post('recordings/start', { callId: ids[i], size: 10, mime: 'audio/mpeg' })))
  const folders = [...google.files.values()].filter((f) => f.mimeType?.includes('folder'))
  assert.equal(folders.length, 2)
})

test('a phone can touch only its own recordings, and only audio', async () => {
  const c = crm(); const phone = c.pair('priya'); const other = c.pair('anil'); c.connectDrive()
  const { body } = await phone.post('calls/report', talk())
  assert.equal((await other.post('recordings/start', { callId: body.id, size: 10, mime: 'audio/mp4' })).status, 400)
  assert.equal((await phone.post('recordings/start', { callId: body.id, size: 10, mime: 'text/html' })).status, 400)
  await other.post('recordings/finish', { callId: body.id, none: 'missing' })
  assert.equal(c.calls()[0].recording_status, 'pending')
  await phone.post('recordings/finish', { callId: body.id, none: 'needs_check' })
  assert.equal(c.calls()[0].recording_status, 'needs_check')
})

test('Drive full or disconnected: the phone is told to wait and the Super Admin is told why', async () => {
  const c = crm(); const phone = c.pair('priya')
  const { body } = await phone.post('calls/report', talk())
  const start = () => phone.post('recordings/start', { callId: body.id, size: 10, mime: 'audio/mp4' })
  assert.equal((await start()).status, 503)
  c.connectDrive(); google.quota = true
  assert.equal((await start()).status, 503)
  assert.deepEqual(c.alerts.map((a) => a.cooldownKey), ['call-drive-not_connected', 'call-drive-full'])
  assert.equal(c.calls()[0].recording_status, 'pending')
})

// --- Who may listen --------------------------------------------------------------------------
test('None cannot play, View plays leads only, Edit plays and downloads everything', async () => {
  const c = crm(); const phone = c.pair('priya'); c.connectDrive()
  const lead = await savedCall(c, phone); const personal = await savedCall(c, phone, { number: '9123456780' })
  const status = async (id, o) => (await c.audio(id, o)).status
  const table = async () => [await status(lead), await status(personal), await status(lead, { query: '?download=1' })]
  assert.deepEqual(await table(), [403, 403, 403])
  c.access.recordings = 'view'; assert.deepEqual(await table(), [200, 403, 403])
  c.access.recordings = 'edit'; assert.deepEqual(await table(), [200, 200, 200])
  const part = await c.audio(lead, { range: 'bytes=0-4' })
  assert.deepEqual([part.status, part.headers.get('content-range'), part.headers.get('cache-control')], [206, 'bytes 0-4/5', 'private, no-store'])
  assert.deepEqual(c.tables.call_recording_access_log.map((l) => l.action), ['play', 'play', 'download'])
})

test('only Edit opens the Recordings page data or deletes; the call and notes stay', async () => {
  const c = crm(); const phone = c.pair('priya'); c.connectDrive()
  const id = await savedCall(c, phone)
  await c.actions.saveCallNote(id, { status: 'contacted', note: 'Keep me' })
  for (const level of ['none', 'view']) {
    c.access.recordings = level
    assert.equal((await c.recordings.deleteRecording(id)).ok, false)
    assert.ok((await c.recordings.listCallGroups({ tab: 'leads' })).error)
    assert.ok((await c.recordings.getNumberCalls('+919876543210')).error)
  }
  const fileId = c.calls()[0].drive_file_id
  assert.ok(google.files.has(fileId))
  c.access.recordings = 'edit'
  assert.equal((await c.recordings.deleteRecording(id)).ok, true)
  assert.equal(google.files.has(fileId), false)
  assert.deepEqual([c.calls()[0].recording_status, c.calls()[0].note], ['deleted', 'Keep me'])
  assert.equal(c.tables.call_recording_access_log.at(-1).action, 'delete')
  assert.deepEqual((await phone.post('recordings/start', { callId: id, size: 10, mime: 'audio/mp4' })).body, { done: true }, 'a deleted recording is not uploaded again')
})

test('people note only their own calls; no Drive id reaches the browser', async () => {
  const c = crm(); const phone = c.pair('priya'); c.connectDrive()
  const id = await savedCall(c, phone)
  c.access.user = 'anil'
  assert.equal((await c.actions.saveCallNote(id, { status: 'contacted', note: 'x' })).ok, false)
  assert.equal((await c.actions.saveCallNote(id, { status: 'hacked', note: 'x' })).ok, false)
  c.access.recordings = 'edit'
  assert.equal((await c.actions.saveCallNote(id, { status: 'contacted', note: 'x' })).ok, true)
  assert.doesNotMatch(JSON.stringify(await c.actions.getLeadCalls(LEAD)), new RegExp(`"${c.calls()[0].drive_file_id}"|drive`))
})

test('the status picked after a call becomes the lead status, on every enquiry with that number', async () => {
  const c = crm(); const phone = c.pair('priya'); c.connectDrive()
  c.tables.leads.push({ id: '00000000-0000-4000-8000-000000000002', name: 'Ravi', phone: '+919876543210', status: 'new', created_at: '2026-12-02T00:00:00Z' })
  c.tables.leads.push({ id: '00000000-0000-4000-8000-000000000003', name: 'Someone else', phone: '9123456780', status: 'new', created_at: '2026-12-02T00:00:00Z' })
  const id = await savedCall(c, phone)
  const save = (input) => c.actions.saveCallNote(id, { leadId: LEAD, note: 'x', ...input })
  assert.equal((await save({ status: 'interested' })).ok, true)
  assert.deepEqual([c.calls()[0].result, ...c.tables.leads.map((l) => l.status)], ['interested', 'interested', 'interested', 'new'])
  // The lead moved on since; correcting the old note must not move it back.
  c.tables.leads[0].status = 'site_visit_scheduled'
  assert.equal((await save({ status: 'interested', note: 'Corrected' })).ok, true)
  assert.deepEqual([c.calls()[0].note, c.tables.leads[0].status], ['Corrected', 'site_visit_scheduled'])
  for (const status of ['answered', 'hacked', '', null]) assert.equal((await save({ status })).ok, false, String(status))
  // Without Leads → Edit: notes only, even for someone who manages recordings.
  c.access.leads = 'view'; c.access.recordings = 'edit'
  assert.equal((await save({ status: 'contacted' })).ok, false)
  assert.equal((await save({ note: 'Manager note' })).ok, true)
  assert.deepEqual([c.calls()[0].note, c.calls()[0].result, c.tables.leads[0].status], ['Manager note', 'interested', 'site_visit_scheduled'])
})

test('a 10 minute call is recorded by the phone alone, with the popup closed and nothing saved in it', async () => {
  const c = crm(); const phone = c.pair('priya'); c.connectDrive()
  const { callId } = await c.actions.startCall(LEAD)
  await phone.post('calls/claim', { callId })
  // From here only the phone talks to the server. Move the start back, as if 10 minutes had passed.
  const began = Date.now() - 605_000
  Object.assign(c.calls()[0], { requested_at: new Date(began - 3000).toISOString(), expires_at: new Date(began + 12_000).toISOString() })
  await c.load('src/lib/calls/server.ts').expireRequests(c.db, { callId })
  assert.deepEqual((await phone.post('calls/report', talk({ callId, startedAt: began, durationSeconds: 600 }))).body, { id: callId, recording: 'pending' })
  const size = 20 * 1024 * 1024
  const file = { callId, size, mime: 'audio/mp4' }
  assert.ok((await phone.post('recordings/start', file)).body.url)
  assert.equal((await phone.post('recordings/finish', { callId })).status, 409, 'internet lost half way: not saved yet')
  assert.ok((await phone.post('recordings/start', file)).body.url, 'the phone can carry on')
  upload(size)
  assert.equal((await phone.post('recordings/finish', { callId })).status, 200)
  assert.deepEqual([c.calls().length, c.calls()[0].recording_status, c.calls()[0].duration_seconds, c.calls()[0].result], [1, 'saved', 600, null])
})

// --- Pairing and the daily job ---------------------------------------------------------------
test('a pairing code works once, for five minutes, and replaces the old phone', async () => {
  const c = crm(); const old = c.pair('priya')
  const post = async (code) => { const r = await c.load('src/app/api/phone/pair/route.ts').POST(new Request('https://x.test', { method: 'POST', body: JSON.stringify({ code, model: 'Galaxy A15' }) })); return { status: r.status, body: await r.json() } }
  const made = await c.actions.createPairingCode()
  assert.match(made.qr, /^data:image\/png/)
  assert.doesNotMatch(JSON.stringify(c.tables.call_pairing_codes), new RegExp(made.code), 'only the hash is stored')
  const ok = await post(made.code.toLowerCase())
  assert.equal(ok.status, 200); assert.equal(ok.body.firebase.senderId, '123456'); assert.equal(ok.body.name, 'Priya')
  assert.ok(old.row.revoked_at)
  assert.doesNotMatch(JSON.stringify(c.tables.call_devices), new RegExp(ok.body.token))
  assert.equal((await post(made.code)).status, 400)
  const late = await c.actions.createPairingCode()
  c.tables.call_pairing_codes.at(-1).expires_at = new Date(Date.now() - 1).toISOString()
  assert.equal((await post(late.code)).status, 400)
  assert.equal((await post('')).status, 400)
})

test('people remove their own phone, never a colleague\'s, and can pair again', async () => {
  const c = crm(); const mine = c.pair('priya'); const other = c.pair('anil')
  mine.row.health = { waiting: 2 }
  assert.equal((await c.actions.getMyPhone()).waiting, 2)
  assert.deepEqual(await c.actions.removeMyPhone(), { ok: true })
  assert.ok(mine.row.revoked_at); assert.equal(mine.row.push_token, null)
  assert.equal(other.row.revoked_at, null); assert.equal(other.row.push_token, 'push-anil')
  assert.equal((await c.actions.getMyPhone()).paired, false)
  assert.equal((await mine.post('health', {})).status, 401, 'the removed phone is told to pair again')
  assert.equal((await c.actions.startCall(LEAD)).needsPhone, true)
  const made = await c.actions.createPairingCode()
  const r = await c.load('src/app/api/phone/pair/route.ts').POST(new Request('https://x.test', { method: 'POST', body: JSON.stringify({ code: made.code, model: 'Galaxy A15' }) }))
  assert.equal(r.status, 200); assert.equal((await c.actions.getMyPhone()).model, 'Galaxy A15')
  c.access.leads = 'view'
  assert.equal((await c.actions.removeMyPhone()).ok, false)
})

test('the daily job deletes audio after 90 days, keeps the call, and needs the secret', async () => {
  const c = crm(); const phone = c.pair('priya'); c.connectDrive()
  const old = await savedCall(c, phone); await savedCall(c, phone)
  c.calls().find((x) => x.id === old).started_at = new Date(Date.now() - 91 * 86_400_000).toISOString()
  const run = (auth) => c.load('src/app/api/cron/call-recordings/route.ts').GET(new Request('https://x.test', { headers: { authorization: auth } }))
  assert.equal((await run('Bearer nope')).status, 401)
  assert.equal((await (await run('Bearer cron-secret')).json()).deleted, 1)
  assert.deepEqual(c.calls().map((x) => x.recording_status), ['deleted', 'saved'])
})

test('phone setup problems are said in plain words', () => {
  const { phoneProblems, cleanHealth } = crm().load('src/lib/calls/shared.ts')
  assert.deepEqual(phoneProblems({ call: true, files: true, missingStreak: 2 }, true), [])
  assert.equal(phoneProblems({ files: false, missingStreak: 3 }, false).length, 3)
  assert.deepEqual(cleanHealth({ call: 'yes', files: true, waiting: -4, evil: '<b>' }), { files: true, waiting: 0 })
})

// --- Is the phone there? -----------------------------------------------------------------------
test('"Check now" wakes the phone, which answers and never dials', async () => {
  const c = crm(); const phone = c.pair('priya')
  const before = new Date(Date.now() - 2 * 3600_000).toISOString()
  Object.assign(phone.row, { last_seen_at: before, created_at: before, model: 'vivo' })
  assert.equal((await c.actions.getMyPhone()).connected, false)
  assert.deepEqual(await c.actions.checkMyPhone(), { ok: true, lastSeen: before })
  const { type, callId } = google.signals.at(-1).data
  assert.equal(type, 'dial', 'the app versions already on phones know only this signal')
  assert.equal(c.calls().length, 0)
  const reply = await phone.post('calls/claim', { callId })
  assert.equal(reply.status, 410); assert.equal(reply.body.number, undefined)
  const now = await c.actions.getMyPhone()
  assert.equal(now.connected, true); assert.notEqual(now.lastSeen, before)

  phone.row.last_seen_at = before
  await phone.post('calls/failed', { callId, reason: 'busy' })
  assert.equal((await c.actions.getMyPhone()).connected, true, 'a phone in a call answers too')

  google.pushStatus = 404
  assert.match((await c.actions.checkMyPhone()).error, /removed from your phone/)
  assert.equal(phone.row.push_token, null)
  assert.match((await c.actions.checkMyPhone()).error, /Finish the setup/)
  c.access.leads = 'view'
  assert.equal((await c.actions.checkMyPhone()).ok, false)
})

test('everyone sees only their own phone: one paired again with another login leaves the first login', async () => {
  const c = crm(); const first = c.pair('priya'); const second = c.pair('boss'); const other = c.pair('anil')
  const pushToken = 'same-app-same-phone-token'
  first.row.push_token = pushToken; second.row.push_token = pushToken // paired twice before this rule existed
  assert.equal((await second.post('health', { pushToken })).status, 200)
  const mine = await c.actions.getMyPhone()
  assert.deepEqual([mine.id, mine.paired, mine.model], [null, false, ''])
  assert.match((await c.actions.checkMyPhone()).error, /No phone is paired/)
  assert.equal((await c.actions.startCall(LEAD)).needsPhone, true)
  assert.equal(google.signals.length, 0)
  assert.equal((await first.post('health', { pushToken })).status, 401, 'the old login cannot take it back')
  c.access.user = 'boss'
  assert.equal((await c.actions.getMyPhone()).id, second.row.id)
  assert.equal(other.row.revoked_at, null, 'other phones are left alone')
})

// --- Download app ------------------------------------------------------------------------------
test('Download app gives the version that was last built', async () => {
  const read = (p) => readFileSync(resolve(root, p), 'utf8')
  const version = /versionName = "([\d.]+)"/.exec(read('mobile-caller/app/build.gradle.kts'))[1]
  const app = read('src/lib/calls/app-download.ts')
  assert.ok(app.includes(`version: '${version}'`) && app.includes(`Bhuwanta-Caller-${version}.apk`), 'copy the new APK to public/downloads and change app-download.ts')
  assert.equal(readFileSync(resolve(root, 'public/downloads/bhuwanta-caller.apk')).subarray(0, 2).toString(), 'PK')
  const qr = await QRCode.toString('https://bhuwanta.com/downloads/bhuwanta-caller.apk', { type: 'svg', margin: 1, color: { dark: '#0f1d33', light: '#ffffff' } })
  const drawing = (svg) => svg.slice(svg.indexOf('<svg')).trim()
  assert.equal(drawing(read('public/downloads/bhuwanta-caller-qr.svg')), drawing(qr), 'the QR code must open the download')
})
