'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, GripVertical, Loader2, PanelLeft, RotateCcw, CheckCircle2, AlertCircle } from 'lucide-react';
import { getMySidebarOrderAction, saveMySidebarOrderAction } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/ui/sidebar-order/actions';

/**
 * Per-user sidebar order (migration 017). Each layout passes its own
 * nav items through useSidebarOrder, renders the returned orderedItems,
 * and wraps its page content in <SidebarOrderContext.Provider> so the
 * Settings page's <SidebarOrderCard /> can show and edit exactly the
 * links that person's sidebar has — no second list to keep in sync.
 */

type NavItemLike = { path: string; label: string };

interface SidebarOrderContextValue {
  /** The links this person's sidebar has, in the role's default order. */
  defaultItems: NavItemLike[];
  /** Their saved order, or null for the default. */
  savedOrder: string[] | null;
  save: (order: string[] | null) => Promise<{ success: boolean; error?: string }>;
}

export const SidebarOrderContext = createContext<SidebarOrderContextValue | null>(null);

/** Saved paths first, in the saved order (skipping any link this person
 * no longer has); then every link not mentioned, in default order — so a
 * module switched on later still appears. */
export function applySidebarOrder<T extends NavItemLike>(items: T[], order: string[] | null): T[] {
  if (!order || order.length === 0) return items;
  const byPath = new Map(items.map((i) => [i.path, i]));
  const ordered: T[] = [];
  for (const p of order) {
    const item = byPath.get(p);
    if (item) {
      ordered.push(item);
      byPath.delete(p);
    }
  }
  return [...ordered, ...items.filter((i) => byPath.has(i.path))];
}

export function useSidebarOrder<T extends NavItemLike>(items: T[]) {
  const [savedOrder, setSavedOrder] = useState<string[] | null>(null);
  // False until the saved order has been fetched, so layouts can hold the
  // links back instead of drawing the default order and then re-sorting.
  const [orderReady, setOrderReady] = useState(false);

  useEffect(() => {
    getMySidebarOrderAction()
      .then(setSavedOrder)
      .catch(() => {})
      .finally(() => setOrderReady(true));
  }, []);

  const save = useCallback(async (order: string[] | null) => {
    const res = await saveMySidebarOrderAction(order);
    if (res.success) setSavedOrder(order);
    return res;
  }, []);

  const orderedItems = useMemo(() => applySidebarOrder(items, savedOrder), [items, savedOrder]);

  // Only path + label go to Settings — icons stay with the layout.
  const itemsKey = items.map((i) => `${i.path}|${i.label}`).join(',');
  const defaultItems = useMemo(
    () => items.map((i) => ({ path: i.path, label: i.label })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [itemsKey]
  );

  const context = useMemo<SidebarOrderContextValue>(() => ({ defaultItems, savedOrder, save }), [defaultItems, savedOrder, save]);

  return { orderedItems, context, orderReady };
}

/** Settings card: reorder your own sidebar by dragging or with the
 * arrows, then Save. Renders nothing outside a layout that provides the
 * context. */
export function SidebarOrderCard() {
  const ctx = useContext(SidebarOrderContext);
  const [draft, setDraft] = useState<NavItemLike[] | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const current = useMemo(() => (ctx ? applySidebarOrder(ctx.defaultItems, ctx.savedOrder) : []), [ctx]);

  if (!ctx || ctx.defaultItems.length === 0) return null;

  const list = draft ?? current;
  const dirty = draft !== null && draft.map((i) => i.path).join(',') !== current.map((i) => i.path).join(',');
  const isDefault = !ctx.savedOrder;

  const move = (from: number, to: number) => {
    if (to < 0 || to >= list.length || from === to) return;
    const next = [...list];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    setDraft(next);
    setMessage(null);
  };

  const handleSave = async (order: string[] | null) => {
    setSaving(true);
    setMessage(null);
    const res = await ctx.save(order);
    setSaving(false);
    if (res.success) {
      setDraft(null);
      setMessage({ type: 'success', text: order ? 'Sidebar order saved.' : 'Sidebar reset to the default order.' });
    } else {
      setMessage({ type: 'error', text: res.error || 'Could not save.' });
    }
  };

  return (
    <div className="bg-white border border-[#e8ecf2] rounded-xl shadow-sm p-5">
      <div className="flex items-start gap-3 mb-4">
        <div className="w-9 h-9 rounded-lg bg-[#1e3a5f]/10 flex items-center justify-center shrink-0">
          <PanelLeft className="w-4 h-4 text-[#1e3a5f]" />
        </div>
        <div>
          <h2 className="text-base font-bold text-[#0f1d33]">Sidebar Order</h2>
          <p className="text-xs text-[#5a6a82] mt-0.5">Drag, or use the arrows, to put your most-used pages first. Saved to your account, so it applies every time you sign in.</p>
        </div>
      </div>

      <div className="space-y-1.5">
        {list.map((item, i) => (
          <div
            key={item.path}
            draggable
            onDragStart={() => setDragIndex(i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (dragIndex !== null) move(dragIndex, i);
              setDragIndex(null);
            }}
            onDragEnd={() => setDragIndex(null)}
            className={`flex items-center gap-2 border rounded-lg px-2.5 py-2 bg-white transition-colors ${
              dragIndex === i ? 'border-[#c4a55a] bg-[#c4a55a]/5' : 'border-[#e8ecf2] hover:bg-[#f7f8fa]'
            }`}
          >
            <GripVertical className="w-4 h-4 text-[#a0abbb] cursor-grab shrink-0" />
            <span className="text-xs font-semibold text-[#a0abbb] w-5 shrink-0">{i + 1}</span>
            <span className="text-sm font-medium text-[#0f1d33] flex-1">{item.label}</span>
            <button type="button" onClick={() => move(i, i - 1)} disabled={i === 0} title="Move up" className="p-1 rounded text-[#5a6a82] hover:bg-[#f3f5f8] disabled:opacity-30">
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => move(i, i + 1)} disabled={i === list.length - 1} title="Move down" className="p-1 rounded text-[#5a6a82] hover:bg-[#f3f5f8] disabled:opacity-30">
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>

      {message && (
        <p className={`flex items-center gap-1.5 text-xs mt-3 ${message.type === 'success' ? 'text-emerald-700' : 'text-red-700'}`}>
          {message.type === 'success' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
          {message.text}
        </p>
      )}

      <div className="flex items-center justify-between gap-2 mt-4">
        <button
          type="button"
          onClick={() => handleSave(null)}
          disabled={saving || (isDefault && !dirty)}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#5a6a82] hover:bg-[#f3f5f8] rounded-lg transition-colors disabled:opacity-40"
        >
          <RotateCcw className="w-3.5 h-3.5" /> Reset to default
        </button>
        <div className="flex items-center gap-2">
          {dirty && (
            <button type="button" onClick={() => setDraft(null)} disabled={saving} className="px-3 py-2 text-xs font-semibold text-[#5a6a82] hover:bg-[#f3f5f8] rounded-lg transition-colors">
              Cancel
            </button>
          )}
          <button
            type="button"
            onClick={() => handleSave(list.map((i) => i.path))}
            disabled={saving || !dirty}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0f1d33] hover:bg-[#1e3a5f] rounded-lg transition-colors disabled:opacity-40"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Save order
          </button>
        </div>
      </div>
    </div>
  );
}
