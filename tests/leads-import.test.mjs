import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import * as phoneLib from 'libphonenumber-js/max'
import * as XLSX from 'xlsx'
import ts from 'typescript'

const load = (file, mocks = {}) => {
  const exports = {}
  const { outputText } = ts.transpileModule(readFileSync(new URL('../' + file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } })
  new Function('require', 'exports', outputText)((id) => { if (!(id in mocks)) throw new Error(`No mock for ${id}`); return mocks[id] }, exports)
  return exports
}
const phoneInput = load('src/lib/phone-input.ts', { 'libphonenumber-js/max': phoneLib })
const lib = load('src/lib/leads-import.ts', { '@/lib/phone-input': phoneInput, xlsx: XLSX })
const { checkImportRow, readImportTable, parseImportDate, leadIdentity, importBatches, readImportFile } = lib
const STATUSES = [{ key: 'new', name: 'New' }, { key: 'site_visit_done', name: 'Site Visit Done' }, { key: 'call_later', name: 'Call Later' }]
const NOW = Date.parse('2027-01-02T06:00:00Z')
const check = (row) => checkImportRow(row, STATUSES, NOW)
const xlsxFile = (sheets, name = 'leads.xlsx') => {
  const book = XLSX.utils.book_new()
  for (const [n, cells] of Object.entries(sheets)) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(cells), n)
  return new File([XLSX.write(book, { type: 'array', bookType: 'xlsx' })], name)
}

test('headings are found in any order, under a title, with other words', () => {
  const t = readImportTable([['My list'], [], ['Mobile No.', 'Budget', 'Customer Name', 'Remarks'], [9876543210, '40L', 'Ravi', 'Call'], ['', '', '', ''], ['9876543211', '', 'Sita', '']])
  assert.deepEqual(t.rows.map((r) => [r.line, r.row.name, r.row.phone]), [[4, 'Ravi', 9876543210], [6, 'Sita', '9876543211']])
  assert.deepEqual(t.unusedHeadings, ['Budget'])
  assert.equal(readImportTable([['Ravi', '9876543210']]), null, 'no headings')
})

test('the first filled column counts when two mean the same', () => {
  const t = readImportTable([['Name', 'Phone', 'WhatsApp'], ['A', '9876543210', '9876543211'], ['B', '', '9876543212']])
  assert.deepEqual(t.rows.map((r) => r.row.phone), ['9876543210', '9876543212'])
})

test('phone numbers are saved the same way as our forms save them', () => {
  for (const phone of ['9876543210', 9876543210, 919876543210, '+91 98765 43210', '098765-43210', 'p:+919876543210']) assert.equal(check({ name: 'A', phone }).lead?.phone, '9876543210', String(phone))
  assert.equal(check({ name: 'A', phone: '+971501234567' }).lead.phone, '+971501234567')
  for (const phone of ['12345', '9.87654E+11', '98765432101234', '9876543210 / 9876543211']) assert.match(check({ name: 'A', phone }).problem, /not valid/, phone)
})

test('a name and a phone or email are needed, and "-" from our export is empty', () => {
  assert.equal(check({ name: '-', phone: '9876543210' }).problem, 'No name')
  assert.equal(check({ name: 'A', phone: '-', email: '-' }).problem, 'No phone number or email')
  assert.equal(check({ name: 'A', email: 'A@B.com' }).lead.email, 'a@b.com')
  assert.match(check({ name: 'A', email: 'nope' }).problem, /Email/)
  assert.equal(check({ name: 'Ravi', last_name: 'Kumar', phone: '9876543210' }).lead.name, 'Ravi Kumar')
  assert.match(check({ name: 'A', phone: '9876543210', notes: 'x'.repeat(3001) }).problem, /notes is longer/)
})

test('status matches by name or key; an unknown one becomes New and is reported', () => {
  const s = (status) => { const r = check({ name: 'A', phone: '9876543210', status }); return [r.lead.status, r.badStatus] }
  assert.deepEqual(s('Site_visit_done'), ['site_visit_done', ''])
  assert.deepEqual(s('call later'), ['call_later', ''])
  assert.deepEqual(s(''), ['new', ''])
  assert.deepEqual(s('Hot'), ['new', 'Hot'])
})

test('dates are read as India time, day first', () => {
  const d = (v) => parseImportDate(v, NOW)
  const expected = '2026-12-22T10:09:00.000Z'
  for (const v of ['22 Dec 2026, 03:39 pm', '22/12/2026 15:39', 'Dec 22, 2026, 03:39 PM', '2026-12-22 15:39', '12/22/2026 3:39 PM', expected]) assert.equal(d(v), expected, v)
  assert.equal(d('05/12/2026'), '2026-12-04T18:30:00.000Z', '5 December, not 12 May')
  assert.equal(d('22-Dec-26'), '2026-12-21T18:30:00.000Z')
  const serial = (Date.UTC(2026, 11, 22, 15, 39) - Date.UTC(1899, 11, 30)) / 86400000
  assert.equal(d(serial), expected, 'a real Excel date')
  for (const v of ['31/02/2026', '2026-12-22 25:10', 'yesterday', '03/01/2027', 12, '', '22 Foo 2026']) assert.equal(d(v), null, String(v))
  const r = check({ name: 'A', phone: '9876543210', date: 'soon' })
  assert.deepEqual([r.lead.date, r.badDate], ['', 'soon'])
})

test('checking a checked lead again changes nothing', () => {
  const { lead } = check({ name: ' Ravi  K ', phone: '+91 98765 43210', email: 'R@x.in', status: 'Call Later', date: '22/12/2026', notes: 'a\nb', source: 'Expo' })
  assert.deepEqual(check(lead).lead, lead)
})

test('the same person is recognised in every stored format', () => {
  for (const phone of ['9876543210', '919876543210', '+919876543210', '+91 98765-43210']) assert.equal(leadIdentity({ phone, email: 'x@y.z' }), '+919876543210')
  assert.equal(leadIdentity({ phone: null, email: ' A@b.com ' }), 'a@b.com')
})

test('batches keep every lead once, in order, within both limits', () => {
  const lead = (i, notes = '') => ({ ...check({ name: `L${i}`, phone: '9876543210' }).lead, notes })
  const many = Array.from({ length: 450 }, (_, i) => lead(i))
  assert.deepEqual(importBatches(many).map((b) => b.length), [200, 200, 50])
  const long = Array.from({ length: 200 }, (_, i) => lead(i, 'అ'.repeat(3000)))
  const batches = importBatches(long)
  assert.deepEqual(batches.flat(), long)
  for (const b of batches) assert.ok(Buffer.byteLength(JSON.stringify(b)) < 1_000_000, 'fits the 1 MB server limit')
})

test('Excel and CSV files are read, including the second sheet and Telugu', async () => {
  const x = await readImportFile(xlsxFile({ Cover: [['Hello']], Data: [['Name', 'Phone'], ['రవి', 919876543210]] }))
  assert.equal(check(x.rows[0].row).lead.phone, '9876543210')
  const c = await readImportFile(new File(['\uFEFFName,Phone,Date,Notes\r\n"రవి, K",+919876543210,05/12/2026,"two\nlines"\r\n'], 'a.CSV'))
  const { lead } = check(c.rows[0].row)
  assert.deepEqual([lead.name, lead.phone, lead.date, lead.notes], ['రవి, K', '9876543210', '2026-12-04T18:30:00.000Z', 'two\nlines'])
})

test('files we cannot use say why', async () => {
  await assert.rejects(readImportFile(new File(['x'], 'a.pdf')), /Excel file/)
  await assert.rejects(readImportFile(new File(['a,b\n1,2'], 'a.csv')), /headings/)
  await assert.rejects(readImportFile(new File(['Name,Phone\n'], 'a.csv')), /no leads/)
  await assert.rejects(readImportFile(new File([`Name,Phone\n${'A,1\n'.repeat(5001)}`], 'a.csv')), /up to 5000/)
})

test('a file made with Export can be imported back', async () => {
  const exporter = load('src/lib/reports/leads-export.ts', { jspdf: {}, 'jspdf-autotable': {}, xlsx: XLSX, '@/lib/lead-notes': load('src/lib/lead-notes.ts', { './timezone': {} }) })
  const lead = { created_at: '2026-12-22T10:09:00Z', name: 'Ravi', phone: '+919876543210', email: 'r@x.in', source_page: 'WhatsApp Bot', project: 'Arudra', status: 'site_visit_done', message: 'Hi', enquiry_type: 'Visit', downloaded_item: 'Brochure', referred_by: 'Kiran' }
  const keys = exporter.EXPORTABLE_COLUMNS.map((c) => c.key)
  const file = new File([XLSX.write(exporter.generateLeadsExcelWorkbook([lead], keys), { type: 'array', bookType: 'xlsx' })], 'export.xlsx')
  const table = await readImportFile(file)
  assert.deepEqual(table.unusedHeadings, [])
  assert.deepEqual(check(table.rows[0].row).lead, { name: 'Ravi', phone: '9876543210', email: 'r@x.in', project: 'Arudra', location: '', source: 'WhatsApp Bot', status: 'site_visit_done', notes: 'Hi', date: '2026-12-22T10:09:00.000Z', enquiry_type: 'Visit', property_interest: '', downloaded_item: 'Brochure', referred_by: 'Kiran' })
})

// The server part, with a small stand-in for the database
const server = ({ staff = { isSuperAdmin: true, ownLeadsOnly: false }, existing = [], insertError = null } = {}) => {
  const saved = []
  const table = (name) => {
    const q = { select: () => q, order: () => q, limit: () => q, gt: () => q, eq: (_, v) => { q.name = v; return q }, maybeSingle: async () => ({ data: q.name === 'Website' ? { name: 'Website' } : null }),
      insert: async (rows) => { if (!insertError) saved.push(...rows); return { error: insertError } },
      then: (ok) => ok({ data: name === 'lead_statuses' ? STATUSES : existing, error: null }) }
    return q
  }
  const db = { from: table }
  const actions = load('src/app/(CRM_SOFTWARE)/crm/leads/import-actions.ts', {
    '@/lib/supabase/server': { createClient: async () => db, createServiceClient: () => db },
    '@/lib/auth/permissions': { requireCrmAction: async () => { if (!staff) throw new Error('no'); return staff } },
    '@/lib/leads-import': lib,
  })
  return { ...actions, saved }
}
const row = (name, phone, more = {}) => ({ ...check({ name, phone }).lead, ...more })

test('server: adds new people only, whatever format their number was saved in', async () => {
  const s = server({ existing: [{ id: '1', phone: '919876543210', email: 'a@whatsapp.lead' }] })
  const r = await s.importLeads([row('Old', '9876543210'), row('New', '9876543211'), row('New again', '9876543211'), { name: '', phone: 'x' }, null], 'Website')
  assert.deepEqual(r, { ok: true, added: 1, skipped: 4 })
  assert.deepEqual([s.saved[0].name, s.saved[0].phone, s.saved[0].source_page, s.saved[0].status], ['New', '9876543211', 'Website', 'new'])
  assert.deepEqual(await s.findExistingLeads(['+919876543210', '+919876543211']), { ok: true, existing: ['+919876543210'] })
})

test('server: only people who may add leads can import, and only the Super Admin gives leads to agents', async () => {
  for (const staff of [null, { isSuperAdmin: false, ownLeadsOnly: true }]) {
    const s = server({ staff })
    assert.equal((await s.importLeads([row('A', '9876543210')], '')).ok, false)
    assert.equal((await s.findExistingLeads([])).ok, false)
    assert.equal(s.saved.length, 0)
  }
  const agent = async (isSuperAdmin) => { const s = server({ staff: { isSuperAdmin, ownLeadsOnly: false } }); await s.importLeads([row('A', '9876543210', { referred_by: 'Kiran' })], ''); return s.saved[0].referred_by }
  assert.equal(await agent(true), 'Kiran')
  assert.equal(await agent(false), null)
})

test('server: an unknown source and a failed save are handled', async () => {
  const s = server()
  await s.importLeads([row('A', '9876543210')], 'Made up')
  assert.equal(s.saved[0].source_page, 'Unassigned')
  assert.equal((await server({ insertError: { message: 'x' } }).importLeads([row('A', '9876543210')], '')).ok, false)
})
