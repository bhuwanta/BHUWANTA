import { checkAccess, requireAccess } from '@/lib/auth/permissions'
import { createServiceClient } from '@/lib/supabase/server'
import type { ReceiptRow } from '@/lib/receipt/saved'
import ReceiptsClient from './ReceiptsClient'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Receipts | Bhuwanta CRM', robots: { index: false, follow: false } }

export default async function ReceiptsPage() {
  await requireAccess('receipts')
  // payment_receipts has RLS with no policies: only the service role reads it,
  // and only after the CRM permission check above.
  const { data, error } = await createServiceClient()
    .from('payment_receipts')
    .select('id, receipt_no, invoice_date, first_name, surname, mobile, email, address, project_name, plot_no, plot_size, location, amount, payment_towards, payment_mode, transaction_ref, notes, email_status, whatsapp_status, created_at')
    .order('created_at', { ascending: false })
    .limit(5000)
  if (error) console.error('Error loading receipts:', error)
  const canDelete = (await checkAccess('receipts')) === 'edit'
  return <ReceiptsClient rows={(data ?? []) as ReceiptRow[]} canDelete={canDelete} />
}
