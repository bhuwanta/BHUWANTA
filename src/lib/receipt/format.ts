// Shared (client + server) helpers for the payment receipt feature.

export const PLOT_UNITS = ['Sq. Yds', 'Sq. Ft', 'Acres', 'Gunthas'] as const
export type PlotUnit = (typeof PLOT_UNITS)[number]

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
  'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

function below100(n: number): string {
  return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ' ' + ONES[n % 10] : ''}`
}
function below1000(n: number): string {
  const h = Math.floor(n / 100)
  const r = n % 100
  return `${h ? ONES[h] + ' Hundred' : ''}${h && r ? ' ' : ''}${r ? below100(r) : ''}`
}

/** Whole rupees in the Indian system (Crore / Lakh / Thousand). */
function rupeesInWords(n: number): string {
  if (n === 0) return 'Zero'
  const parts: string[] = []
  const crore = Math.floor(n / 10000000)
  const lakh = Math.floor((n % 10000000) / 100000)
  const thousand = Math.floor((n % 100000) / 1000)
  const rest = n % 1000
  if (crore) parts.push(`${rupeesInWords(crore)} Crore`)
  if (lakh) parts.push(`${below100(lakh)} Lakh`)
  if (thousand) parts.push(`${below100(thousand)} Thousand`)
  if (rest) parts.push(below1000(rest))
  return parts.join(' ')
}

/** "Two Lakh Fifty Thousand Rupees Only" (paise: "... Rupees and Fifty Paise Only") */
export function amountInWords(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return ''
  const total = Math.round(amount * 100)
  const rupees = Math.floor(total / 100)
  const paise = total % 100
  let out = rupees > 0 ? `${rupeesInWords(rupees)} Rupees` : ''
  if (paise) out += `${out ? ' and ' : ''}${below100(paise)} Paise`
  return `${out} Only`
}

export const PAYMENT_TOWARDS = ['Plot Booking', 'Advance Payment', 'Sale Consideration'] as const
export const PAYMENT_MODES = ['Cash', 'Cheque', 'UPI', 'RTGS', 'Bank Transfer'] as const

/** The built-in PDF font is Latin-1 only; other scripts would print as garbage. */
export const isLatin = (s: string) => /^[\x20-\x7E\u00A0-\u00FF\n]*$/.test(s)

/** 25999 -> "25,999.00" (Indian digit grouping). */
export function formatAmount(amount: number): string {
  return new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount)
}

// Invoice number = INV-<YYYYMMDD>-<5 chars>. No 0/O/1/I, so it is never
// misread over the phone. crypto.getRandomValues works in Node and browsers.
export const INVOICE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const INVOICE_TAIL_RE = /^[A-HJ-NP-Z2-9]{5}$/
export function randomInvoiceTail(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(5))
  return Array.from(bytes, (b) => INVOICE_ALPHABET[b % INVOICE_ALPHABET.length]).join('')
}
export const invoiceNumber = (dateYmd: string, tail: string) => `INV-${dateYmd.replace(/-/g, '')}-${tail}`

/**
 * Max characters per field. Shared by the form (maxLength), the server
 * (validation) and the PDF, whose boxes are sized so text at these lengths
 * always fits, even all-wide letters ("WWW..."), without being cut off.
 */
export const LIMITS = {
  firstName: 30,
  surname: 30,
  email: 100,
  address: 120,
  location: 40,
  projectName: 40,
  plotNo: 20,
  plotArea: 30,
  transactionRef: 40,
  notes: 140,
} as const

/** Logo upload cap; server actions accept 1 MB bodies in total. */
export const LOGO_MAX_BYTES = 500_000

/** Plain email shape: one address, no lists, no spaces. */
export const EMAIL_RE = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,24}$/

/** Amount as typed: up to 10 digits and 2 decimals, max Rs. 99,99,99,999.99. */
export const AMOUNT_RE = /^\d{1,9}(\.\d{1,2})?$/
