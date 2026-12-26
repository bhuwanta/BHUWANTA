import { getActiveLogoDataUrl, getPublicBranding } from '@/lib/branding-public'
import { renderFallbackPng } from '@/lib/branding-server'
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
  const active = await getActiveLogoDataUrl({ preferSolid: true })
  if (active) return active
  try {
    const branding = await getPublicBranding()
    const png = await renderFallbackPng(256, branding.name, { solid: true })
    return `data:image/png;base64,${png.toString('base64')}`
  } catch {
    return null
  }
}

/** Rebuilds a saved invoice's PDF from its record using the active brand logo. */
export async function pdfFromRow(r: ReceiptRow): Promise<{ pdf: Uint8Array; fileName: string; name: string }> {
  const name = `${r.first_name} ${r.surname}`
  const pdf = buildReceiptPdf({
    receiptNo: r.receipt_no, customerName: name, mobile: r.mobile, address: r.address ?? '',
    projectName: r.project_name ?? '', plotNo: r.plot_no ?? '', plotArea: r.plot_size ?? '', location: r.location ?? '',
    amount: Number(r.amount), paymentTowards: r.payment_towards ?? '', paymentMode: r.payment_mode ?? '',
    transactionRef: r.transaction_ref ?? '', notes: r.notes ?? '',
    issuedAt: new Date(`${r.invoice_date ?? String(r.created_at).slice(0, 10)}T12:00:00+05:30`),
    logoDataUrl: await loadDefaultLogo(),
    customLogo: true,
  })
  return { pdf, fileName: `Bhuwanta-Invoice-${r.receipt_no}.pdf`, name }
}
