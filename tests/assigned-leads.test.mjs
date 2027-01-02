import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import ts from 'typescript'

// Roles that only see the leads assigned to them (Directors). Real permission and action code, in-memory data.
// The browser reads the tables directly too: those rules live in the migration, checked at the end.
const require = createRequire(import.meta.url)
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CRM = 'src/app/(CRM_SOFTWARE)/crm/'
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const [SUPER, DIRECTOR, SELLER] = [uuid(1), uuid(2), uuid(3)]
const [MINE, THEIRS, SAME_PERSON] = [uuid(11), uuid(12), uuid(13)]
const [ASHA, RAVI, GONE] = [uuid(31), uuid(32), uuid(33)] // agents in Modules → Agent Names
const AUDIO_MINE = uuid(21), AUDIO_THEIRS = uuid(22)

function crm(userId, { directorPerms = { leads: 'edit' }, own = [] } = {}) {
  const tables = {
    profiles: [{ id: SUPER, role: 'Super Admin', name: 'Owner' }, { id: DIRECTOR, role: 'Directors', name: 'Asha' }, { id: SELLER, role: 'Telecaller', name: 'Tele' }],
    roles: [{ id: 'r-d', name: 'Directors', own_leads_only: true }, { id: 'r-t', name: 'Telecaller', own_leads_only: false }],
    role_permissions: [...Object.entries(directorPerms).map(([module_name, access_level]) => ({ role_id: 'r-d', module_name, access_level })), { role_id: 'r-t', module_name: 'leads', access_level: 'edit' }],
    user_permissions: own,
    leads: [
      { id: MINE, name: 'A', phone: '+919876543210', status: 'new', follow_up_at: null },
      { id: THEIRS, name: 'B', phone: '+919876500000', status: 'new', follow_up_at: null },
      { id: SAME_PERSON, name: 'A again', phone: '98765 43210', status: 'new', follow_up_at: null },
    ],
    lead_assignments: [{ lead_id: MINE, agent_id: ASHA, user_id: DIRECTOR }, { lead_id: THEIRS, agent_id: RAVI, user_id: null }],
    lead_statuses: [{ key: 'new' }, { key: 'contacted' }],
    lead_calls: [
      { id: AUDIO_MINE, lead_id: MINE, phone_key: '+919876543210', user_id: SELLER, status: 'ended', recording_status: 'saved', drive_file_id: 'f1' },
      { id: AUDIO_THEIRS, lead_id: THEIRS, phone_key: '+919876500000', user_id: SELLER, status: 'ended', recording_status: 'saved', drive_file_id: 'f2' },
    ],
    call_devices: [], lead_notes: [], lead_note_pins: [], lead_activities: [], call_recording_access_log: [], lead_agents: [{ id: ASHA, name: 'Asha', user_id: DIRECTOR }, { id: RAVI, name: 'Ravi', user_id: null }, { id: GONE, name: 'Gone', user_id: null, removed_at: '2026-12-01' }], lead_sources: [],
  }
  const writes = []; const rpc = []
  const client = (via) => ({
    auth: {
      getUser: async () => ({ data: { user: { id: userId, email: '', app_metadata: {} } } }),
      admin: { getUserById: async (id) => ({ data: { user: { id, app_metadata: {} } } }) },
    },
    rpc: async (name, args) => { rpc.push([name, args]); return { data: args.p_leads?.length ?? {}, error: null } },
    from(name) {
      const tests = []; let change = null; let kind = ''
      const q = {}
      const add = (f) => { tests.push(f); return q }
      Object.assign(q, {
        eq: (c, v) => add((r) => r[c] === v), neq: (c, v) => add((r) => r[c] !== v), in: (c, v) => add((r) => v.includes(r[c])), is: (c, v) => add((r) => (r[c] ?? null) === v), not: (c) => add((r) => r[c] != null),
        ilike: (c, p) => add((r) => new RegExp(p.replace(/%/g, '.*').replace(/\+/g, '\\+'), 'i').test(r[c] || '')),
        lt: () => add(() => false), gte: () => add(() => false), or: () => q, select: () => q, order: () => q, limit: () => q, range: () => q,
        insert: (b) => { kind = 'insert'; change = b; return q }, update: (b) => { kind = 'update'; change = b; return q }, delete: () => { kind = 'delete'; return q }, upsert: (b, { onConflict: key }) => { tables[name] = tables[name].filter((r) => r[key] !== b[key]); kind = 'insert'; change = b; return q },
      })
      const run = () => {
        const hit = tables[name].filter((r) => tests.every((f) => f(r)))
        if (kind) writes.push(`${via} ${kind} ${name}`)
        if (kind === 'insert') tables[name].push(...[change].flat())
        if (kind === 'update') hit.forEach((r) => Object.assign(r, change))
        return { data: hit.map((r) => ({ ...r })), error: null, count: hit.length }
      }
      q.maybeSingle = async () => { const r = run(); return { ...r, data: r.data[0] ?? null } }
      q.single = q.maybeSingle
      q.then = (ok, no) => Promise.resolve(run()).then(ok, no)
      return q
    },
  })
  const mocks = {
    '@/lib/supabase/server': { createClient: async () => client('user'), createServiceClient: () => client('server') },
    'next/navigation': { redirect: (path) => { throw Object.assign(new Error('redirect'), { path }) } },
    'next/cache': { revalidatePath() {} },
    'next/server': { NextResponse: { json: (b, i) => new Response(JSON.stringify(b), i) } },
    '@/lib/fcm': { pushConfigured: () => true, sendDialSignal: async () => ({ ok: true }) },
    '@/lib/monitoring/alerts': { sendSystemMonitoringAlert: async () => {} },
    '@/lib/google-drive': { DriveError: class extends Error {}, downloadDriveFile: async () => new Response('sound') },
    '@/lib/resend': {},
  }
  const cache = new Map()
  const load = (path) => {
    if (cache.has(path)) return cache.get(path)
    const { outputText } = ts.transpileModule(readFileSync(resolve(root, path), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true } })
    const exports = {}; cache.set(path, exports)
    const local = (n) => mocks[n] ?? (n.startsWith('@/') ? load(`src/${n.slice(2)}.ts`) : n.startsWith('.') ? load(`${dirname(path)}/${n.replace(/^\.\//, '')}.ts`) : require(n))
    new Function('require', 'exports', 'console', outputText)(local, exports, { log() {}, error() {}, warn() {} })
    return exports
  }
  return { tables, writes, rpc, load, permissions: load('src/lib/auth/permissions.ts'), leads: load(CRM + 'leads/actions.ts'), calls: load(CRM + 'leads/call-actions.ts'), follow: load(CRM + 'leads/follow-up-actions.ts'), assign: load(CRM + 'leads/assign-actions.ts'), notes: load(CRM + 'leads/note-actions.ts') }
}
const form = () => { const f = new FormData(); f.set('name', 'X'); f.set('phone', '+919800000000'); return f }

test('a limited role never opens pages about everyone, whatever is ticked for the role or the person', async () => {
  const all = Object.fromEntries(['leads', 'bulk_sender', 'reports', 'meta', 'modules', 'users', 'recordings', 'dashboard'].map((m) => [m, 'edit']))
  const map = await crm(DIRECTOR, { directorPerms: all, own: [{ user_id: DIRECTOR, module_name: 'users', access_level: 'edit' }] }).permissions.getEffectivePermissions()
  assert.deepEqual(['bulk_sender', 'modules', 'users'].map((m) => map[m]), Array(3).fill('none'))
  assert.equal(map.meta, 'edit', 'Meta opens: it shows only the Facebook accounts they connected (meta-own-accounts.test.mjs)')
  assert.equal(map.reports, 'edit', 'Reports opens: it counts only their own leads')
  assert.equal(map.recordings, 'view')
  assert.equal(map.leads, 'edit')
  assert.equal((await crm(SELLER).permissions.getCrmStaff()).ownLeadsOnly, false)
  assert.equal((await crm(SUPER).permissions.getCrmStaff()).ownLeadsOnly, false)
  const gone = crm(DIRECTOR); gone.tables.roles = []
  assert.equal((await gone.permissions.getCrmStaff()).ownLeadsOnly, true, 'an unknown role is limited, not open')
})

test('a director changes the status of an assigned lead only', async () => {
  const c = crm(DIRECTOR)
  assert.match((await c.leads.updateLeadStatus(THEIRS, 'contacted')).error, /not assigned/)
  assert.deepEqual(c.writes, [])
  assert.equal((await c.leads.updateLeadStatus(MINE, 'contacted')).success, true)
  assert.deepEqual(c.tables.leads.map((l) => l.status), ['contacted', 'new', 'contacted'], 'the same person’s other enquiry follows, as for everyone')
})

test('a director cannot add, edit or delete leads; a telecaller still adds and edits', async () => {
  const c = crm(DIRECTOR)
  for (const r of [await c.leads.createLead(form()), await c.leads.updateLead(MINE, form()), await c.leads.deleteLead(MINE), await c.leads.deleteMultipleLeads([MINE])]) assert.ok(r.error)
  assert.deepEqual(c.writes, [])
  const s = crm(SELLER)
  assert.equal((await s.leads.createLead(form())).success, true)
  assert.equal((await s.leads.updateLead(MINE, form())).success, true)
})

test('follow ups, calls and call history work for assigned leads and say "not found" for others', async () => {
  const c = crm(DIRECTOR)
  const later = new Date(Date.now() + 86400000)
  const input = { date: later.toISOString().slice(0, 10), time: '11:00', note: 'Call again' }
  assert.equal((await c.follow.scheduleFollowUp(THEIRS, input)).error, 'Lead not found.')
  assert.equal((await c.follow.completeFollowUp(THEIRS)).error, 'Lead not found.')
  assert.equal((await c.follow.getFollowUpHistory(THEIRS)).error, 'Lead not found.')
  assert.equal((await c.calls.startCall(THEIRS)).error, 'Lead not found.')
  assert.equal((await c.calls.getLeadCalls(THEIRS)).error, 'Lead not found.')
  assert.deepEqual(c.writes.filter((w) => w.includes(' leads')), [])
  assert.equal((await c.calls.startCall(MINE)).needsPhone, true)
  assert.equal((await c.calls.getLeadCalls(MINE)).error, undefined)
  assert.deepEqual(Object.keys(await c.calls.getCallSummaries([MINE, THEIRS])), [MINE])
})

test('with Call Recordings on View, a director plays only recordings of assigned leads', async () => {
  const play = async (id, user = DIRECTOR, perms = { leads: 'edit', recordings: 'view' }) =>
    (await crm(user, { directorPerms: perms }).load('src/app/api/crm/calls/[id]/audio/route.ts').GET(new Request('https://x.test/a'), { params: Promise.resolve({ id }) })).status
  assert.equal(await play(AUDIO_MINE), 200)
  assert.equal(await play(AUDIO_THEIRS), 403)
  assert.equal(await play(AUDIO_THEIRS, DIRECTOR, { leads: 'edit', recordings: 'edit' }), 403, 'Edit is not more for a limited role')
  assert.equal(await play(AUDIO_MINE, DIRECTOR, { leads: 'edit' }), 403)
  assert.equal(await play(AUDIO_THEIRS, SUPER), 200)
})

test('only the Super Admin assigns, only to agents from Modules, and the choice reaches the database as made', async () => {
  for (const who of [DIRECTOR, SELLER]) {
    const c = crm(who)
    assert.equal((await c.assign.assignLeads([MINE], [ASHA], { split: true, keep: false })).ok, false)
    assert.deepEqual([c.rpc, await c.assign.getAssignees(), await c.assign.getCrmLogins()], [[], [], []])
  }
  assert.deepEqual(await crm(DIRECTOR).assign.getLeadAssignments([MINE, THEIRS]), {})
  const c = crm(SUPER)
  assert.deepEqual(await c.assign.assignLeads([MINE, THEIRS, MINE], [ASHA, RAVI], { split: true, keep: false }), { ok: true, count: 2 })
  assert.deepEqual(c.rpc[0], ['crm_assign_leads', { p_leads: [MINE, THEIRS], p_agents: [ASHA, RAVI], p_split: true, p_move: true, p_by: SUPER }])
  for (const not of [uuid(99), GONE, DIRECTOR]) assert.match((await c.assign.assignLeads([MINE], [not], { split: true, keep: false })).error, /not in the list/)
  assert.equal((await c.assign.assignLeads(['x'], [ASHA], { split: true, keep: false })).ok, false)
  assert.equal(c.rpc.length, 1)
  assert.deepEqual(await c.assign.assignLeads([MINE], [], { split: false, keep: false }), { ok: true, count: 1 }, 'taking leads back')
  assert.deepEqual((await c.assign.getAssignees()).map((a) => [a.name, a.login?.name, a.removed]), [['Asha', 'Asha', false], ['Ravi', undefined, false]])
  c.tables.lead_assignments.push({ lead_id: SAME_PERSON, agent_id: GONE })
  assert.equal((await c.assign.getAssignees()).at(-1).removed, true, 'a removed agent who still has leads stays in the filter')
  assert.deepEqual((await c.assign.getCrmLogins()).map((p) => [p.name, p.seesAll, p.problem]), [['Asha', false, null], ['Tele', true, null]])
  assert.deepEqual(await c.assign.getLeadAssignments([MINE, THEIRS]), { [MINE]: [{ id: ASHA, name: 'Asha' }], [THEIRS]: [{ id: RAVI, name: 'Ravi' }] })
})

test('Add and Edit Lead: "Assigned to" gives the lead to that agent, only when changed and only for the Super Admin', async () => {
  const f = (agent) => { const x = form(); if (agent !== undefined) x.set('agent', agent); return x }
  const c = crm(SUPER)
  assert.ok((await c.leads.updateLead(MINE, f())).success)
  assert.equal(c.rpc.length, 0, 'a saved note does not touch who has the lead')
  assert.ok((await c.leads.updateLead(MINE, f(RAVI))).success)
  assert.ok((await c.leads.updateLead(MINE, f(''))).success)
  assert.deepEqual(c.rpc.map(([, a]) => [a.p_agents, a.p_move]), [[[RAVI], true], [[], true]])
  assert.match((await c.leads.updateLead(MINE, f(GONE))).error, /not in the list/)
  assert.ok(c.tables.leads.every((l) => !('referred_by' in l)), 'who brought the lead is never overwritten')
  const nobody = f(RAVI); nobody.set('phone', ''); assert.match((await c.leads.updateLead(MINE, nobody)).error, /phone number or an email/)
  const s = crm(SELLER)
  assert.ok((await s.leads.updateLead(MINE, f(RAVI))).success)
  assert.ok((await s.leads.createLead(f(RAVI))).success)
  assert.equal(s.rpc.length, 0)
})

test('Reports counts the director’s own leads, and every lead for everyone else', async () => {
  const run = async (user, perms) => {
    const c = crm(user, { directorPerms: perms })
    if (user === SELLER) c.tables.role_permissions.push({ role_id: 'r-t', module_name: 'reports', access_level: 'view' })
    const r = await c.load(CRM + 'reports/actions.ts').getLeadsReport('30d')
    return { error: r.error, own: r.data?.ownLeadsOnly, user: c.rpc[0]?.[1].p_user }
  }
  assert.deepEqual(await run(DIRECTOR, { leads: 'edit', reports: 'view' }), { error: null, own: true, user: DIRECTOR })
  assert.deepEqual(await run(DIRECTOR, { leads: 'edit' }), { error: 'Not authorized.', own: undefined, user: undefined })
  for (const who of [SELLER, SUPER]) assert.deepEqual(await run(who), { error: null, own: false, user: undefined })
})

test('the database itself limits the browser, not only the screen', () => {
  const sql = readFileSync(resolve(root, 'supabase/migrations/20270109_assigned_leads.sql'), 'utf8')
  for (const cmd of ['select', 'insert', 'update']) assert.match(sql, new RegExp(`on public\\.leads for ${cmd} to authenticated[^;]*crm_sees_all_leads`))
  assert.match(sql, /revoke all on public\.lead_assignments from anon, authenticated/)
  const agents = readFileSync(resolve(root, 'supabase/migrations/20270111_assign_to_agents.sql'), 'utf8')
  for (const one of [sql, agents]) assert.match(one, /revoke all on function public\.crm_assign_leads\([^)]*\) from public, anon, authenticated/)
})

test('notes: many per lead with name and date, next to call and follow-up notes, newest first', async () => {
  const c = crm(SELLER)
  assert.deepEqual(await c.notes.addLeadNote(MINE, '  First visit done\r\nLiked plot 12  '), { ok: true })
  assert.deepEqual(await c.notes.addLeadNote(MINE, 'Will decide on Sunday'), { ok: true })
  assert.deepEqual(c.tables.lead_notes.map((n) => [n.lead_id, n.user_id, n.user_name, n.note]), [[MINE, SELLER, 'Tele', 'First visit done\nLiked plot 12'], [MINE, SELLER, 'Tele', 'Will decide on Sunday']])
  Object.assign(c.tables.lead_notes[0], { id: uuid(41), created_at: '2027-01-01T05:00:00Z' })
  Object.assign(c.tables.lead_notes[1], { id: uuid(42), created_at: '2027-01-03T05:00:00Z' })
  Object.assign(c.tables.lead_calls[0], { note: 'Asked for the price', user_name: 'Tele', noted_at: '2027-01-02T05:00:00Z' })
  c.tables.lead_activities.push(
    { id: uuid(51), lead_id: MINE, activity_type: 'follow_up_scheduled', created_at: '2027-01-04T05:00:00Z', metadata: { note: 'Call back', by_id: SUPER, by_name: 'Owner', follow_up_at: '2027-01-05T05:00:00Z' } },
    { id: uuid(52), lead_id: MINE, activity_type: 'Incoming WhatsApp message', created_at: '2027-01-04T06:00:00Z', metadata: { note: 'not a note' } })
  const { data } = await c.notes.getLeadNotes(MINE)
  assert.deepEqual(data.map((n) => [n.kind, n.text, n.by, n.mine]), [['follow_up', 'Call back', 'Owner', false], ['note', 'Will decide on Sunday', 'Tele', true], ['call', 'Asked for the price', 'Tele', true], ['note', 'First visit done\nLiked plot 12', 'Tele', true]])
  const counts = await c.notes.getNoteSummaries([MINE, THEIRS, SAME_PERSON])
  assert.deepEqual([counts[MINE].count, counts[MINE].latest.text, counts[THEIRS]], [4, 'Call back', undefined])
  assert.equal(counts[SAME_PERSON].count, 1, 'a second enquiry of the same person shows the call note')
  for (const bad of ['', '   ', null, {}, 'x'.repeat(2001)]) assert.equal((await c.notes.addLeadNote(MINE, bad)).ok, false)
  assert.equal(c.tables.lead_notes.length, 2)
})

test('notes: only on leads you may see, changed only by the writer, deleted only by the Super Admin', async () => {
  const note = (over) => ({ id: uuid(41), lead_id: MINE, user_id: SELLER, user_name: 'Tele', note: 'Old', created_at: '2027-01-01T05:00:00Z', ...over })
  const d = crm(DIRECTOR); d.tables.lead_notes.push(note(), note({ id: uuid(42), lead_id: THEIRS, user_id: DIRECTOR }))
  assert.equal((await d.notes.getLeadNotes(THEIRS)).error, 'Lead not found.')
  assert.equal((await d.notes.addLeadNote(THEIRS, 'Hi')).error, 'Lead not found.')
  assert.equal((await d.notes.editLeadNote(uuid(42), 'Hi')).error, 'Note not found.', 'their own note on a lead they no longer have')
  assert.match((await d.notes.editLeadNote(uuid(41), 'Hi')).error, /your own notes/)
  assert.match((await d.notes.deleteLeadNote(uuid(41))).error, /Super Admin/)
  assert.deepEqual(Object.keys(await d.notes.getNoteSummaries([MINE, THEIRS])), [MINE])
  assert.deepEqual(d.writes, [])
  assert.equal((await d.notes.addLeadNote(MINE, 'Met today')).ok, true)

  const s = crm(SELLER); s.tables.lead_notes.push(note())
  assert.equal((await s.notes.editLeadNote(uuid(41), 'Old')).ok, true)
  assert.equal(s.tables.lead_notes[0].edited_at, undefined, 'nothing changed, so not marked as changed')
  assert.equal((await s.notes.editLeadNote(uuid(41), 'New')).ok, true)
  assert.equal(s.tables.lead_notes[0].note, 'New'); assert.ok(s.tables.lead_notes[0].edited_at)
  assert.match((await s.notes.deleteLeadNote(uuid(41))).error, /Super Admin/)

  const view = crm(DIRECTOR, { directorPerms: { leads: 'view' } }); view.tables.lead_notes.push(note())
  assert.equal((await view.notes.getLeadNotes(MINE)).data.length, 1)
  assert.ok((await view.notes.addLeadNote(MINE, 'Hi')).error)
  const owner = crm(SUPER); owner.tables.lead_notes.push(note())
  assert.match((await owner.notes.editLeadNote(uuid(41), 'Hi')).error, /your own notes/)
  assert.equal((await owner.notes.deleteLeadNote(uuid(41))).ok, true)
  assert.deepEqual(owner.writes, ['server delete lead_notes'])
  const day = owner.load('src/lib/lead-notes.ts').noteDay
  assert.deepEqual(['2027-01-02T20:00:00Z', '2027-01-02T10:00:00Z', '2026-12-27T10:00:00Z'].map((t) => day(t, new Date('2027-01-03T05:00:00Z'))), ['Today', 'Yesterday', '27 December 2026'], 'days in India time')
})

test('notes: one is pinned per lead, of any kind, and shown with the newest in the list', async () => {
  const note = (id, text, at, lead = MINE) => ({ id: uuid(id), lead_id: lead, user_id: SUPER, user_name: 'Owner', note: text, created_at: at })
  const fill = (c) => {
    c.tables.lead_notes.push(note(41, 'Budget 50 lakhs', '2027-01-01T05:00:00Z'), note(42, 'No answer', '2027-01-03T05:00:00Z'), note(43, 'Other lead', '2027-01-03T05:00:00Z', THEIRS))
    Object.assign(c.tables.lead_calls[0], { note: 'Asked for the price', user_name: 'Tele', noted_at: '2027-01-02T05:00:00Z' })
    return c
  }
  const d = fill(crm(DIRECTOR))
  const shown = async () => { const s = (await d.notes.getNoteSummaries([MINE]))[MINE]; return [s.count, s.latest.text, s.pinned?.text] }
  assert.deepEqual(await shown(), [3, 'No answer', undefined])
  assert.deepEqual(await d.notes.pinLeadNote(MINE, uuid(41)), { ok: true }, 'somebody else’s note can be pinned')
  assert.deepEqual(await shown(), [3, 'No answer', 'Budget 50 lakhs'])
  assert.deepEqual((await d.notes.getLeadNotes(MINE)).data.map((n) => n.pinned), [false, false, true])
  assert.deepEqual(await d.notes.pinLeadNote(MINE, d.tables.lead_calls[0].id), { ok: true })
  assert.deepEqual([await shown(), d.tables.lead_note_pins.length], [[3, 'No answer', 'Asked for the price'], 1], 'a new pin takes the place of the old one')
  assert.deepEqual((await d.notes.getNoteSummaries([SAME_PERSON]))[SAME_PERSON]?.pinned ?? null, null, 'pinned on this lead only')
  assert.equal((await d.notes.pinLeadNote(MINE, uuid(43))).error, 'Note not found.', 'a note of another lead')
  assert.equal((await d.notes.pinLeadNote(THEIRS, uuid(43))).error, 'Lead not found.')
  d.tables.lead_note_pins[0].note_id = uuid(99)
  assert.deepEqual(await shown(), [3, 'No answer', undefined], 'the pinned note was deleted')
  const view = fill(crm(DIRECTOR, { directorPerms: { leads: 'view' } }))
  assert.ok((await view.notes.pinLeadNote(MINE, uuid(41))).error)
  assert.deepEqual(view.writes, [])
  const off = fill(crm(SELLER))
  assert.deepEqual(await off.notes.pinLeadNote(MINE, null), { ok: true })
  assert.deepEqual(off.writes, ['server delete lead_note_pins'])
})

test('the website tracking record is hidden from people but kept with the lead', () => {
  const { enquiryText, splitLeadMessage } = crm(SUPER).load('src/lib/lead-notes.ts')
  const record = '\nCampaign metadata (browser supplied): {"utm_source":"google","utm_campaign":"shabad_plots"}'
  assert.deepEqual(splitLeadMessage('Please call me' + record), { text: 'Please call me', tracking: record })
  assert.deepEqual(splitLeadMessage(null), { text: '', tracking: '' })
  assert.equal(enquiryText('Please call me' + record), 'Please call me\nAd campaign: shabad plots')
  assert.equal(enquiryText('\nCampaign metadata (browser supplied): {"gclid":"abc"}'), '')
  for (const auto of ['Enquiry via WhatsApp Bot', 'Lead imported from Meta (Form: Yadadri form)', 'Latest WhatsApp message: "area_Shabad "', '', null]) assert.equal(enquiryText(auto), '')
  assert.equal(enquiryText('Latest WhatsApp message: "Cost ?"'), 'Latest WhatsApp message: "Cost ?"')
})
