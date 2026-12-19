import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { buildReceiptPdf } from './pdf'

/** A row of public.payment_receipts. */
export interface ReceiptRow {
  id: string
  receipt_no: string
  invoice_date: string | null
  first_name: string
  surname: string
  mobile: string
  email: string
  address: string | null
  project_name: string | null
  plot_no: string | null
  plot_size: string | null
  location: string | null
  amount: number | string
  payment_towards: string | null
  payment_mode: string | null
  transaction_ref: string | null
  notes: string | null
  email_status: string | null
  whatsapp_status: string | null
  created_at: string
}

export async function loadDefaultLogo(): Promise<string | null> {
  try {
    const buf = await readFile(path.join(process.cwd(), 'public', 'logo-badge.png'))
    return `data:image/png;base64,${buf.toString('base64')}`
  } catch {
    try {
      const res = await fetch('https://bhuwanta.com/logo-badge.png')
      if (!res.ok) return null
      return `data:image/png;base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`
    } catch {
      return null
    }
  }
}

/** Rebuilds a saved invoice's PDF from its record (default logo). */
export async function pdfFromRow(r: ReceiptRow): Promise<{ pdf: Uint8Array; fileName: string; name: string }> {
  const name = `${r.first_name} ${r.surname}`
  const pdf = buildReceiptPdf({
    receiptNo: r.receipt_no, customerName: name, mobile: r.mobile, address: r.address ?? '',
    projectName: r.project_name ?? '', plotNo: r.plot_no ?? '', plotArea: r.plot_size ?? '', location: r.location ?? '',
    amount: Number(r.amount), paymentTowards: r.payment_towards ?? '', paymentMode: r.payment_mode ?? '',
    transactionRef: r.transaction_ref ?? '', notes: r.notes ?? '',
    issuedAt: new Date(`${r.invoice_date ?? String(r.created_at).slice(0, 10)}T12:00:00+05:30`),
    logoDataUrl: await loadDefaultLogo(),
  })
  return { pdf, fileName: `Bhuwanta-Invoice-${r.receipt_no}.pdf`, name }
}
