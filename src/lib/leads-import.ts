import { canonicalPhoneNumber } from '@/lib/phone-input'

// Reading an Excel or CSV file of leads. The popup and the server run the same check, so both always agree.

export const IMPORT_MAX_ROWS = 5000
export const IMPORT_MAX_FILE_MB = 5
/** Leads sent to the server in one go */
export const IMPORT_BATCH_ROWS = 200
const IMPORT_BATCH_CHARS = 250_000

const LIMITS = { name: 150, email: 150, project: 200, location: 200, source: 300, notes: 3000, enquiry_type: 200, property_interest: 200, downloaded_item: 300, referred_by: 100 } as const

export type ImportField = 'name' | 'last_name' | 'phone' | 'email' | 'project' | 'location' | 'source' | 'status' | 'notes' | 'date' | 'enquiry_type' | 'property_interest' | 'downloaded_item' | 'referred_by'
export type ImportRow = Partial<Record<ImportField, unknown>>

/** A lead ready to be saved. Empty text = the file did not say. */
export interface ImportLead {
  name: string
  phone: string
  email: string
  project: string
  location: string
  source: string
  /** A key from Modules → Lead Statuses */
  status: string
  notes: string
  /** ISO time, or '' for now */
  date: string
  enquiry_type: string
  property_interest: string
  downloaded_item: string
  referred_by: string
}

/** Column headings we understand, written without spaces, capitals or punctuation. Includes every heading our own Export writes. */
const HEADINGS: Record<ImportField, string[]> = {
  name: ['name', 'customername', 'fullname', 'leadname', 'clientname', 'contactname', 'contactperson', 'customer', 'firstname'],
  last_name: ['lastname', 'surname'],
  phone: ['phone', 'phonenumber', 'phoneno', 'mobile', 'mobilenumber', 'mobileno', 'contact', 'contactnumber', 'contactno', 'cell', 'number', 'customerphone', 'customermobile', 'whatsapp', 'whatsappnumber', 'whatsappno'],
  email: ['email', 'emailaddress', 'emailid', 'mail', 'mailid'],
  project: ['project', 'projectname', 'interestedproject'],
  location: ['location', 'projectlocation'],
  source: ['source', 'leadsource', 'sourcepage'],
  status: ['status', 'leadstatus'],
  notes: ['notes', 'note', 'message', 'customermessagenotes', 'customermessage', 'remarks', 'remark', 'comments', 'comment', 'feedback', 'requirement', 'requirements'],
  date: ['date', 'datetime', 'datetimeist', 'createdat', 'createdon', 'createddate', 'createdtime', 'leaddate', 'enquirydate', 'timestamp'],
  enquiry_type: ['enquirytype', 'inquirytype'],
  property_interest: ['propertyinterest'],
  downloaded_item: ['downloadeditem', 'downloadeditems'],
  referred_by: ['agentreferredby', 'referredby', 'agent', 'agentname'],
}
/** Our own Export numbers its rows; nothing is lost by leaving that out */
const IGNORED = ['srno', 'sno', 'slno', 'serialno', 'no']

const bare = (value: unknown) => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
const fieldOf = (heading: unknown) => (Object.keys(HEADINGS) as ImportField[]).find((f) => HEADINGS[f].includes(bare(heading)))
/** Our Export writes "-" for an empty box */
const text = (value: unknown) => {
  const t = typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : ''
  return t === '-' ? '' : t
}
const oneLine = (value: unknown) => text(value).replace(/\s+/g, ' ')

export interface ImportTable {
  rows: { line: number; row: ImportRow }[]
  /** Headings in the file that are not used */
  unusedHeadings: string[]
}

/** Finds the heading row (it may sit under a title) and gives each row its named values. Null = no usable headings. */
export function readImportTable(cells: unknown[][]): ImportTable | null {
  const at = cells.slice(0, 15).findIndex((row) => {
    const found = (row || []).map(fieldOf)
    return found.includes('name') && (found.includes('phone') || found.includes('email'))
  })
  if (at < 0) return null
  const headings = Array.from(cells[at], (h) => h)
  const fields = headings.map(fieldOf)
  const rows = cells.slice(at + 1).flatMap((values, i) => {
    const row: ImportRow = {}
    fields.forEach((field, c) => {
      // Two columns can mean the same thing (Phone and WhatsApp): the first one filled in counts
      if (field && !text(row[field])) row[field] = values?.[c]
    })
    return Object.values(row).some((v) => text(v)) ? [{ line: at + 2 + i, row }] : []
  })
  return { rows, unusedHeadings: headings.filter((h, c) => !fields[c] && text(h) && !IGNORED.includes(bare(h))).map(oneLine) }
}

const IST = 5.5 * 3600_000
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** A date from a spreadsheet, read as India time and day first (22/12/2026). Null = not a date we can be sure of, or in the future. */
export function parseImportDate(value: unknown, now = Date.now()): string | null {
  let ms = NaN
  if (typeof value === 'number') {
    // Excel keeps dates as days since 1900
    if (value > 30_000 && value < 80_000) ms = Math.round((value - 25_569) * 86_400) * 1000 - IST
  } else {
    const s = oneLine(value)
    if (/^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:?\d\d)$/.test(s)) ms = Date.parse(s)
    else {
      const m = /^(.+?)(?:(?:,| at|T)?\s*(\d{1,2}):(\d\d)(?::(\d\d)(?:\.\d+)?)?\s*([ap])?\.?(?:m\.?)?)?$/i.exec(s)
      const day = m?.[1].replace(/,/g, ' ').trim() || ''
      let y = 0, mo = 0, d = 0
      let p = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(day)
      if (p) [y, mo, d] = [+p[1], +p[2], +p[3]]
      else if ((p = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d\d)$/.exec(day))) {
        ;[d, mo, y] = [+p[1], +p[2], +p[3]]
        // 12/22/2026 can only be month first
        if (mo > 12) [d, mo] = [mo, d]
      } else if ((p = /^(\d{1,2})[\s-]+([a-z]{3,9})\.?[\s-]+(\d{4}|\d\d)$/i.exec(day))) [d, mo, y] = [+p[1], MONTHS.indexOf(p[2].slice(0, 3).toLowerCase()) + 1, +p[3]]
      else if ((p = /^([a-z]{3,9})\.?\s+(\d{1,2})\s+(\d{4})$/i.exec(day))) [mo, d, y] = [MONTHS.indexOf(p[1].slice(0, 3).toLowerCase()) + 1, +p[2], +p[3]]
      if (m && y && mo && d) {
        if (y < 100) y += 2000
        let h = +(m[2] || 0)
        const half = m[5]?.toLowerCase()
        if (half && (h < 1 || h > 12)) return null
        if (half) h = (h % 12) + (half === 'p' ? 12 : 0)
        const wall = new Date(Date.UTC(y, mo - 1, d, h, +(m[3] || 0), +(m[4] || 0)))
        // 31/02 or 25:70 would quietly roll over into another day
        if (wall.getUTCDate() === d && wall.getUTCMonth() === mo - 1 && h < 24 && +(m[3] || 0) < 60) ms = wall.getTime() - IST
      }
    }
  }
  return ms >= Date.UTC(2000, 0, 1) && ms <= now ? new Date(ms).toISOString() : null
}

export interface ImportCheck {
  lead: ImportLead | null
  /** Why the row cannot be imported */
  problem: string
  /** The lead is imported, but this value was not understood */
  badStatus: string
  badDate: string
}

/** Checks one row. Running it again on its own result gives the same lead. */
export function checkImportRow(row: ImportRow, statuses: { key: string; name: string }[], now = Date.now()): ImportCheck {
  const fail = (problem: string): ImportCheck => ({ lead: null, problem, badStatus: '', badDate: '' })
  const name = [oneLine(row.name), oneLine(row.last_name)].filter(Boolean).join(' ')
  // Meta writes numbers as p:+919876543210
  const phoneText = oneLine(row.phone).replace(/^p:\s*/i, '')
  const email = oneLine(row.email).toLowerCase()
  if (!name) return fail('No name')
  if (!phoneText && !email) return fail('No phone number or email')
  const phone = phoneText ? canonicalPhoneNumber(phoneText) : ''
  if (phone === null) return fail(`Phone number is not valid: ${phoneText.slice(0, 40)}`)
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(`Email is not valid: ${email.slice(0, 60)}`)

  const statusText = oneLine(row.status)
  const status = statuses.find((s) => bare(s.key) === bare(statusText) || bare(s.name) === bare(statusText))
  const dateText = oneLine(row.date)
  const date = dateText ? parseImportDate(row.date, now) : null
  const lead: ImportLead = {
    name,
    // Indian numbers are kept as 10 digits like our forms do; other countries keep their code
    phone: phone.startsWith('+91') ? phone.slice(3) : phone,
    email,
    project: oneLine(row.project), location: oneLine(row.location), source: oneLine(row.source),
    status: statusText && status ? status.key : 'new',
    notes: text(row.notes), date: date || '',
    enquiry_type: oneLine(row.enquiry_type), property_interest: oneLine(row.property_interest),
    downloaded_item: oneLine(row.downloaded_item), referred_by: oneLine(row.referred_by),
  }
  const tooLong = (Object.keys(LIMITS) as (keyof typeof LIMITS)[]).find((f) => lead[f].length > LIMITS[f])
  if (tooLong) return fail(`${tooLong.replace(/_/g, ' ')} is longer than ${LIMITS[tooLong]} characters`)
  return { lead, problem: '', badStatus: statusText && !status ? statusText : '', badDate: dateText && !date ? dateText : '' }
}

/** Who this lead is: the phone number, or the email when there is no number. Families share an email, so a number always decides first. */
export function leadIdentity(lead: { phone?: string | null; email?: string | null }): string {
  return canonicalPhoneNumber(lead.phone || '') || (lead.email || '').trim().toLowerCase()
}

/** Groups small enough to send: by number of leads, and by size because notes can be long. */
export function importBatches(leads: ImportLead[]): ImportLead[][] {
  const out: ImportLead[][] = []
  let size = 0
  for (const lead of leads) {
    const chars = JSON.stringify(lead).length
    const last = out[out.length - 1]
    if (!last || last.length >= IMPORT_BATCH_ROWS || size + chars > IMPORT_BATCH_CHARS) { out.push([lead]); size = chars }
    else { last.push(lead); size += chars }
  }
  return out
}

/** Reads the file in the browser. The first sheet with usable headings counts. */
export async function readImportFile(file: File): Promise<ImportTable> {
  const isCsv = /\.csv$/i.test(file.name)
  if (!isCsv && !/\.xlsx?$/i.test(file.name)) throw new Error('Choose an Excel file (.xlsx or .xls) or a CSV file.')
  if (file.size > IMPORT_MAX_FILE_MB * 1024 * 1024) throw new Error(`This file is too big. Keep it under ${IMPORT_MAX_FILE_MB} MB.`)
  const XLSX = await import('xlsx')
  let sheets: unknown[][][]
  try {
    // CSV stays plain text: otherwise dates are read month first. Excel cells keep their real value, so long numbers are not shortened.
    const book = isCsv ? XLSX.read(await file.text(), { type: 'string', raw: true }) : XLSX.read(await file.arrayBuffer(), { type: 'array' })
    sheets = book.SheetNames.map((n) => XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[n], { header: 1, raw: true, blankrows: true, defval: '' }))
  } catch { throw new Error('This file could not be opened. Save it again as Excel or CSV and retry.') }
  const table = sheets.map(readImportTable).find((t) => t)
  if (!table) throw new Error('The first row needs column headings, with at least Name and Phone (or Email).')
  if (!table.rows.length) throw new Error('There are no leads under the headings in this file.')
  if (table.rows.length > IMPORT_MAX_ROWS) throw new Error(`This file has ${table.rows.length} leads. Import up to ${IMPORT_MAX_ROWS} at a time.`)
  return table
}
