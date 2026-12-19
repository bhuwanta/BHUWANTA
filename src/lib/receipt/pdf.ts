import { jsPDF } from 'jspdf'
import { amountInWords, formatAmount, PAYMENT_MODES, PAYMENT_TOWARDS } from './format'

export interface ReceiptData {
  /** Invoice number, e.g. INV-20261219-K7M3Q */
  receiptNo: string
  customerName: string
  mobile: string
  address: string
  projectName: string
  plotNo: string
  plotArea: string
  location: string
  amount: number
  paymentTowards: string
  paymentMode: string
  transactionRef: string
  notes: string
  issuedAt: Date
  /** PNG/JPEG data URL. */
  logoDataUrl?: string | null
  /** True for a user-uploaded logo: it is placed on a white chip, not straight on the green. */
  customLogo?: boolean
}

type RGB = [number, number, number]
const GREEN: RGB = [11, 61, 32]
const GOLD: RGB = [212, 160, 23]
const YELLOW: RGB = [242, 194, 48]
const INK: RGB = [11, 61, 32]
const MUTED: RGB = [70, 84, 76]
const W = 210
const L = 10
const R = 200

// jsPDF's built-in Helvetica has no rupee glyph, so amounts print as "Rs.".
export function buildReceiptPdf(d: ReceiptData): Uint8Array {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })

  const pill = (text: string, x: number, y: number) => {
    doc.setFont('helvetica', 'bold').setFontSize(8)
    const w = doc.getTextWidth(text) + 9
    doc.setFillColor(...GREEN).roundedRect(x, y - 3.2, w, 6.4, 3.2, 3.2, 'F')
    doc.setTextColor(255, 255, 255).text(text, x + 4.5, y + 1)
  }
  const box = (x: number, y: number, w: number, h: number) =>
    doc.setDrawColor(...GREEN).setLineWidth(0.35).roundedRect(x, y, w, h, 4, 4, 'S')
  /** "Label :" then an underlined value that runs to x2. */
  const field = (label: string, value: string, x: number, y: number, x2: number, labelW: number) => {
    doc.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(...MUTED).text(label, x, y)
    doc.setDrawColor(150, 170, 158).setLineWidth(0.2).line(x + labelW, y + 1.3, x2, y + 1.3)
    doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(...INK)
    const fit = doc.splitTextToSize(value || '', x2 - x - labelW - 2)[0] ?? ''
    doc.text(fit, x + labelW + 1.5, y)
  }
  const check = (label: string, on: boolean, x: number, y: number) => {
    doc.setDrawColor(...GREEN).setLineWidth(0.35)
    if (on) doc.setFillColor(...GREEN).rect(x, y - 3, 3.4, 3.4, 'FD')
    else doc.rect(x, y - 3, 3.4, 3.4, 'S')
    if (on) doc.setDrawColor(255, 255, 255).setLineWidth(0.5).line(x + 0.7, y - 1.2, x + 1.5, y - 0.4).line(x + 1.5, y - 0.4, x + 2.8, y - 2.3)
    doc.setFont('helvetica', on ? 'bold' : 'normal').setFontSize(9.5).setTextColor(...(on ? INK : MUTED))
    doc.text(label, x + 6, y)
  }

  // ── Header ──────────────────────────────────────────────
  doc.setFillColor(...GREEN).rect(0, 0, W, 41.6, 'F')
  doc.setFillColor(...GOLD).rect(0, 41.6, W, 1.2, 'F')
  if (d.logoDataUrl) {
    try {
      const p = doc.getImageProperties(d.logoDataUrl)
      if (d.customLogo) {
        doc.setFillColor(255, 255, 255).roundedRect(L, 6, 40, 30, 3, 3, 'F')
        const s = Math.min(36 / p.width, 26 / p.height)
        doc.addImage(d.logoDataUrl, p.fileType, L + 20 - (p.width * s) / 2, 21 - (p.height * s) / 2, p.width * s, p.height * s)
      } else {
        doc.addImage(d.logoDataUrl, p.fileType, L, 4.5, 31.5, 31.5)
      }
    } catch { /* unreadable logo: print without it */ }
  }
  doc.setFont('helvetica', 'bold').setFontSize(25).setTextColor(...YELLOW)
  doc.text('PAYMENT INVOICE', 112, 17, { align: 'center' })
  const dd = d.issuedAt.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, ' / ')
  doc.setFont('helvetica', 'normal').setFontSize(10.5).setTextColor(255, 255, 255)
  doc.text(`Invoice No : ${d.receiptNo}     |     Date : ${dd}`, 112, 27, { align: 'center' })

  // ── Customer details ────────────────────────────────────
  box(L, 55.5, R - L, 27)
  pill('CUSTOMER DETAILS', 15, 55.5)
  field('Customer Name :', d.customerName, 16, 68, 124, 31)
  field('Mobile No. :', d.mobile, 130, 68, 194, 23)
  field('Address :', d.address, 16, 77, 194, 18)

  // ── Plot details ────────────────────────────────────────
  box(L, 95, R - L, 27)
  doc.setDrawColor(...GREEN).setLineWidth(0.35).line(105, 95, 105, 122)
  pill('PLOT DETAILS', 15, 95)
  field('Project Name :', d.projectName, 16, 108, 98, 27)
  field('Plot No. :', d.plotNo, 16, 117, 98, 18)
  field('Plot Area :', d.plotArea, 111, 108, 194, 21)
  field('Location :', d.location, 111, 117, 194, 20)

  // ── Payment details ─────────────────────────────────────
  box(L, 134.5, R - L, 84.5)
  pill('PAYMENT DETAILS', 15, 134.5)
  doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(...INK).text('AMOUNT (Rs.) :', 16, 148)
  doc.setDrawColor(150, 170, 158).setLineWidth(0.2).line(46, 149.3, 194, 149.3)
  doc.setFontSize(11).text(formatAmount(d.amount), 47.5, 148)
  doc.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(...MUTED).text('(In words) :', 16, 157)
  const words = doc.splitTextToSize(amountInWords(d.amount), 150) as string[]
  doc.setDrawColor(150, 170, 158).line(39, 158.3, 194, 158.3).line(16, 164.8, 194, 164.8)
  doc.setFont('helvetica', 'bold').setFontSize(9.5).setTextColor(...INK).text(words[0] ?? '', 40.5, 157)
  if (words[1]) doc.text(words[1], 17, 163.5)

  doc.setDrawColor(...GREEN).setLineWidth(0.35).line(L, 168.4, R, 168.4).line(L, 188, R, 188)
  doc.setFont('helvetica', 'bold').setFontSize(9.5).setTextColor(...INK).text('Payment Towards :', 16, 175)
  const tx = [16, 75, 142]
  PAYMENT_TOWARDS.forEach((t, i) => check(t, d.paymentTowards === t, tx[i], 183))

  doc.setFont('helvetica', 'bold').setFontSize(9.5).setTextColor(...INK).text('PAYMENT MODE', 16, 195)
  const mx = [16, 48, 82, 114, 148]
  PAYMENT_MODES.forEach((m, i) => check(m, d.paymentMode === m, mx[i], 202))
  field('Transaction/Cheque No. :', d.transactionRef, 16, 212, 194, 43)

  // ── Notes + signature ───────────────────────────────────
  doc.setDrawColor(...GREEN).setLineWidth(0.35).line(105, 225.7, 105, 263.6)
  doc.setFont('helvetica', 'bold').setFontSize(9.5).setTextColor(...INK).text('Notes :', 16, 232)
  doc.setDrawColor(150, 170, 158).setLineWidth(0.2)
  const notes = doc.splitTextToSize(d.notes || '', 82) as string[]
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...INK)
  for (let i = 0; i < 4; i++) {
    const ly = 238 + i * 6.4
    doc.line(16, ly + 1.4, 98, ly + 1.4)
    if (notes[i]) doc.text(notes[i], 17, ly)
  }
  doc.setFont('helvetica', 'bold').setFontSize(9.5).setTextColor(...INK).text('For BHUWANTA Developers Pvt. Ltd.', 113, 232)
  doc.setDrawColor(...GREEN).setLineWidth(0.6).rect(113, 238.5, 63, 14, 'S')
  doc.setLineWidth(0.2).rect(114.2, 239.7, 60.6, 11.6, 'S')
  doc.setFontSize(11).text('SYSTEM GENERATED', 144.5, 246.8, { align: 'center' })
  doc.setDrawColor(150, 170, 158).setLineWidth(0.2).line(113, 258.5, 194, 258.5)
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...MUTED).text('AUTHORIZED SIGNATORY', 153.5, 263, { align: 'center' })

  // ── Footer ──────────────────────────────────────────────
  doc.setFillColor(...GREEN).rect(0, 287, W, 10, 'F')
  doc.setFillColor(...GOLD).rect(0, 287, W, 0.8, 'F')
  doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(255, 255, 255)
  doc.text('This is a computer-generated invoice.', W / 2, 293, { align: 'center' })

  return new Uint8Array(doc.output('arraybuffer'))
}
