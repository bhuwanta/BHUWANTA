'use client';

import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { cancelRegistrationAction, markRefundedAction } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/modules/registration-status/actions';

export type SaleAction = 'cancel' | 'refund';

interface SaleActionDialogProps {
  action: SaleAction;
  sale: { id: string; customer_name: string; plot_size_sqyd: number; payment_status: string; totalAmount: number; s_projects?: { name: string } | null };
  onClose: () => void;
  onDone: () => void;
}

/** The Operation Manager's "Cancel this sale" and "Mark as refunded"
 * popups. Neither can be undone, so both show exactly which sale it is. */
export default function SaleActionDialog({ action, sale, onClose, onDone }: SaleActionDialogProps) {
  const [ticked, setTicked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const isCancel = action === 'cancel';
  const amount = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(sale.totalAmount);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticked || saving) return;
    setSaving(true);
    setError('');
    try {
      const res = isCancel ? await cancelRegistrationAction(sale.id) : await markRefundedAction(sale.id);
      if (res.success) return onDone();
      setError(res.error || 'Something went wrong. Please try again.');
    } catch {
      setError('Lost the connection. Reload the page to see whether it went through before trying again.');
    }
    setSaving(false);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#0f1d33]/50 backdrop-blur-sm">
      <form onSubmit={handleSubmit} role="dialog" aria-modal="true" aria-labelledby="sale-action-title" className="bg-white rounded-xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto p-5">
        <h3 id="sale-action-title" className="text-lg font-bold text-[#0f1d33]">{isCancel ? 'Cancel this sale?' : 'Mark this refund as paid?'}</h3>
        <div className="mt-4 rounded-lg border border-[#e8ecf2] bg-[#f7f8fa] p-4">
          {!isCancel && <p className="text-2xl font-bold text-[#0f1d33] mb-1">{amount}</p>}
          <p className="text-sm font-semibold text-[#0f1d33]">{sale.customer_name}</p>
          <p className="text-xs text-[#5a6a82] mt-1">{sale.s_projects?.name || 'Unknown project'} · {sale.plot_size_sqyd} sq.yd</p>
        </div>

        {isCancel && sale.payment_status === 'paid' && (
          <p className="mt-4 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
            This customer is marked as paid, so {amount} will show as <span className="font-semibold">Refund Pending</span> until you mark it refunded. If the money never arrived, go back and use Undo payment first.
          </p>
        )}

        <label className="mt-4 flex items-start gap-2.5 cursor-pointer text-sm text-[#0f1d33]">
          <input type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} disabled={saving} className="mt-0.5 w-4 h-4 accent-[#c4a55a] shrink-0" />
          {isCancel ? 'I have checked that this is the right sale to cancel.' : 'I have checked the name and amount, and the money has been sent back.'}
        </label>

        <p className="text-xs text-red-600 mt-3">This cannot be undone.</p>
        {error && <p role="alert" className="mt-3 text-sm text-red-700 bg-red-50 border border-red-100 rounded-lg p-2.5">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" autoFocus onClick={onClose} disabled={saving} className="px-4 py-2 rounded-lg border border-[#e8ecf2] text-sm font-semibold text-[#5a6a82] hover:bg-[#f3f5f8] transition-colors disabled:opacity-50">
            Go back
          </button>
          <button
            type="submit"
            disabled={!ticked || saving}
            className={`text-white text-sm font-semibold px-4 py-2 rounded-lg shadow-sm transition-opacity hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1.5 ${isCancel ? 'bg-red-600' : 'gradient-gold'}`}
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            {isCancel ? 'Yes, cancel the sale' : 'Yes, mark as refunded'}
          </button>
        </div>
      </form>
    </div>
  );
}
