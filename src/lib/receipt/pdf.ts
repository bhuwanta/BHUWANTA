import { jsPDF } from 'jspdf'
import { amountInWords, formatAmount } from './format'

export interface ReceiptData {
  receiptNo: string
  firstName: string
  surname: string
  mobile: string
  email: string
  plotSize: string
  amount: number
  issuedAt: Date
  /** PNG/JPEG data URL; falls back to no logo when absent. */
  logoDataUrl?: string | null
}

const NAVY: [number, number, number] = [15, 29, 51]
const GOLD: [number, number, number] = [196, 165, 90]
const SLATE: [number, number, number] = [90, 106, 130]
const LIGHT: [number, number, number] = [247, 248, 250]
const LINE: [number, number, number] = [232, 236, 242]

// jsPDF's built-in Helvetica has no rupee glyph, so amounts print as "Rs.".
export function buildReceiptPdf(d: ReceiptData): Uint8Array {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const W = 210
  const M = 16

  // Top accent
  doc.setFillColor(...NAVY).rect(0, 0, W, 6, 'F')
  doc.setFillColor(...GOLD).rect(0, 6, W, 1.4, 'F')

  // Logo (kept in proportion inside a 46 x 24 box)
  if (d.logoDataUrl) {
    try {
      const p = doc.getImageProperties(d.logoDataUrl)
      const scale = Math.min(46 / p.width, 24 / p.height)
      doc.addImage(d.logoDataUrl, p.fileType, M, 14, p.width * scale, p.height * scale)
    } catch {
      /* unreadable logo: print the receipt without it */
    }
  }

  // Title block
  doc.setTextColor(...NAVY).setFont('helvetica', 'bold').setFontSize(22)
  doc.text('PAYMENT RECEIPT', W - M, 24, { align: 'right' })
  doc.setFontSize(9).setTextColor(...SLATE).setFont('helvetica', 'normal')
  doc.text('Payment Voucher No.', W - M, 31, { align: 'right' })
  doc.setFont('helvetica', 'bold').setFontSize(13).setTextColor(...GOLD)
  doc.text(d.receiptNo, W - M, 37, { align: 'right' })
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...SLATE)
  const dateStr = d.issuedAt.toLocaleDateString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata',
  })
  doc.text(`Date: ${dateStr}`, W - M, 43, { align: 'right' })

  doc.setDrawColor(...LINE).setLineWidth(0.4).line(M, 52, W - M, 52)

  // Received-from card
  let y = 60
  doc.setFillColor(...LIGHT).setDrawColor(...LINE).roundedRect(M, y, W - 2 * M, 50, 3, 3, 'FD')
  doc.setFont('helvetica', 'bold').setFontSize(8).setTextColor(...GOLD)
  doc.text('RECEIVED WITH THANKS FROM', M + 8, y + 9)
  doc.setFontSize(16).setTextColor(...NAVY)
  doc.text(`${d.firstName} ${d.surname}`.toUpperCase(), M + 8, y + 19)

  const rows: [string, string][] = [
    ['Mobile', d.mobile],
    ['Email', d.email],
    ['Plot Size', d.plotSize],
  ]
  doc.setFontSize(9.5)
  rows.forEach(([k, v], i) => {
    const ry = y + 29 + i * 7
    doc.setFont('helvetica', 'normal').setTextColor(...SLATE).text(k, M + 8, ry)
    doc.setFont('helvetica', 'bold').setTextColor(...NAVY).text(v, M + 36, ry)
  })

  // Amount band
  y = 120
  doc.setFillColor(...NAVY).roundedRect(M, y, W - 2 * M, 34, 3, 3, 'F')
  doc.setFont('helvetica', 'bold').setFontSize(8).setTextColor(...GOLD)
  doc.text('AMOUNT RECEIVED', M + 8, y + 10)
  doc.setFontSize(26).setTextColor(255, 255, 255)
  doc.text(`Rs. ${formatAmount(d.amount)}`, M + 8, y + 24)
  // Paid stamp
  doc.setDrawColor(...GOLD).setLineWidth(0.8).roundedRect(W - M - 44, y + 9, 36, 16, 2, 2, 'S')
  doc.setFontSize(12).setTextColor(...GOLD).text('PAID', W - M - 26, y + 19.5, { align: 'center' })

  // Amount in words
  y = 164
  doc.setFont('helvetica', 'bold').setFontSize(8).setTextColor(...GOLD).text('AMOUNT IN WORDS', M, y)
  doc.setFont('helvetica', 'normal').setFontSize(11).setTextColor(...NAVY)
  doc.text(doc.splitTextToSize(amountInWords(d.amount), W - 2 * M), M, y + 7)

  // Signature
  doc.setDrawColor(...SLATE).setLineWidth(0.3).line(W - M - 56, 232, W - M, 232)
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...SLATE)
  doc.text('Authorised Signatory', W - M - 28, 238, { align: 'center' })
  doc.setFont('helvetica', 'bold').setTextColor(...NAVY).text('Bhuwanta', W - M - 28, 243, { align: 'center' })

  // Footer
  doc.setFillColor(...NAVY).rect(0, 280, W, 17, 'F')
  doc.setFillColor(...GOLD).rect(0, 280, W, 1, 'F')
  doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(255, 255, 255)
  doc.text('This is a computer-generated receipt.', M, 289)
  doc.setTextColor(...GOLD).text('bhuwanta.com', W - M, 289, { align: 'right' })

  return new Uint8Array(doc.output('arraybuffer'))
}
