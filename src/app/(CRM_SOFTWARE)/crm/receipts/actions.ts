'use server'

import { requireCrmAction } from '@/lib/auth/permissions'
import { createServiceClient } from '@/lib/supabase/server'
import { pdfFromRow, type ReceiptRow } from '@/lib/receipt/saved'

const INVOICE_NO_RE = /^INV-\d{8}-[A-HJ-NP-Z2-9]{5}$/

/** CRM download: rebuilds the invoice PDF from its saved record. */
export async function downloadReceiptPdf(invoiceNo: string): Promise<{ ok: true; fileName: string; pdfBase64: string } | { ok: false; error: string }> {
  try {
    await requireCrmAction('receipts')
  } catch {
    return { ok: false, error: 'You do not have access to receipts.' }
  }
  if (typeof invoiceNo !== 'string' || !INVOICE_NO_RE.test(invoiceNo)) return { ok: false, error: 'Invalid invoice number.' }
  const { data } = (await createServiceClient().from('payment_receipts').select('*').eq('receipt_no', invoiceNo).maybeSingle()) as { data: ReceiptRow | null }
  if (!data) return { ok: false, error: 'Invoice not found.' }
  const { pdf, fileName } = await pdfFromRow(data)
  return { ok: true, fileName, pdfBase64: Buffer.from(pdf).toString('base64') }
}

/** Permanently deletes the given invoices. Needs edit access to Receipts. */
export async function deleteReceipts(invoiceNos: string[]): Promise<{ ok: true; deleted: string[] } | { ok: false; error: string }> {
  try {
    await requireCrmAction('receipts', 'edit')
  } catch {
    return { ok: false, error: 'You do not have permission to delete receipts.' }
  }
  if (!Array.isArray(invoiceNos) || !invoiceNos.length || invoiceNos.length > 500 || !invoiceNos.every((n) => typeof n === 'string' && INVOICE_NO_RE.test(n))) {
    return { ok: false, error: 'Invalid selection.' }
  }
  const { data, error } = await createServiceClient().from('payment_receipts').delete().in('receipt_no', invoiceNos).select('receipt_no')
  if (error) {
    console.error('Error deleting receipts:', error)
    return { ok: false, error: 'Could not delete. Please try again.' }
  }
  return { ok: true, deleted: ((data ?? []) as { receipt_no: string }[]).map((r) => r.receipt_no) }
}
