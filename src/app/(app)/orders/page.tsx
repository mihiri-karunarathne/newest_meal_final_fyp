'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useApp } from '@/components/AppShell';
import { CalcTraceModal } from '@/components/CalcTraceModal';
import { CalcTrace } from '@/domain/types';

interface OrderLine {
  id: string;
  dietsQty: string;
  extrasQty: string;
  orderQty: string;
  orderUnit: string;
  unitPrice: string;
  isMorningItem: boolean;
  limitPct: string | null;
  overLimitReason: string | null;
  procurementBoardRef: string | null;
  channel: string;
  calcTrace: CalcTrace;
  foodItem: { id: string; serial: string; name: string };
  supplier: { id: string; name: string; email: string | null; orderChannel: string };
}

interface OrderRecord {
  id: string;
  docNo: string;
  type: string;
  dietDate: string;
  window: string;
  deliveryAt: string;
  status: string;
  returnReason: string | null;
  returnCategory: string | null;
  returnOtherText: string | null;
  lines: OrderLine[];
  dispatches: Array<{ id: string; supplierId: string; status: string; channel: string; supplier: { name: string } }>;
}

function fmtRs(n: number) {
  return `Rs. ${n.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

interface ItemBudgetAvailability {
  status: 'AVAILABLE' | 'LOW' | 'BLOCKED';
  blocked: boolean;
  blockReason: string | null;
  noAgreementBlocked?: boolean;
  monthlyRemainingRs: number | null;
  yearlyRemainingRs: number | null;
  monthlyBudgetRs: number | null;
  yearlyBudgetRs: number | null;
  minRemainingRs: number | null;
  suggestedSubstitutes: Array<{ name: string; unitPriceRs: number | null; note: string }>;
}

export default function OrdersPage() {
  const { toast } = useApp();
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [itemAvailability, setItemAvailability] = useState<Record<string, ItemBudgetAvailability>>({});
  const [selectedId, setSelectedId] = useState<string>('');
  const [traceLine, setTraceLine] = useState<{ name: string; trace: CalcTrace } | null>(null);
  const [overInputs, setOverInputs] = useState<Record<string, { reason: string; ref: string }>>({});
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [itemSearch, setItemSearch] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('ALL');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/orders', { cache: 'no-store' });
      if (res.ok) {
        const d = await res.json();
        const rawOrders = (d.orders || []).filter((o: OrderRecord) => o.type !== 'URGENT_READY_MADE');
        setOrders(rawOrders);
        setItemAvailability(d.itemAvailability || {});
        if (rawOrders.length > 0) {
          setSelectedId((prev) => prev || rawOrders[0].id);
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const order = orders.find((o) => o.id === selectedId) ?? orders[0] ?? null;

  const saveOverLimit = async (lineId: string) => {
    if (!order) return;
    const vals = overInputs[lineId];
    if (!vals?.reason || !vals?.ref) {
      toast('Enter both reason and Procurement Board reference', 'error');
      return;
    }
    const res = await fetch(`/api/v1/orders/${order.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'over_limit',
        lineId,
        overLimitReason: vals.reason,
        procurementBoardRef: vals.ref,
      }),
    });
    if (res.ok) {
      toast('Over-limit justification saved');
      await load();
    } else {
      const d = await res.json();
      toast(d.error?.message || 'Failed to save', 'error');
    }
  };

  const handleSubmit = async () => {
    if (!order) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/orders/${order.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'submit' }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast(d.error?.message || 'Could not submit order', 'error');
        return;
      }
      toast('Order submitted for approval');
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <div className="h-48 bg-surface border border-line rounded-l animate-pulse" />;
  }

  if (!order) {
    return (
      <div>
        <h1 className="text-[28px] font-bold mb-1">Order for raw provisions</h1>
        <p className="text-muted mb-5">No calculated orders yet for today.</p>
        <div className="bg-surface border border-line rounded-l p-6 space-y-3">
          <p className="m-0">
            Confirm wards on the <strong>Today</strong> screen and freeze the window to calculate today&apos;s raw provisions order (Health 730 A).
          </p>
          <Link
            href="/today"
            className="min-h-[44px] px-5 inline-flex items-center rounded-m bg-primary text-primary-ink font-bold"
          >
            Go to Today
          </Link>
        </div>
      </div>
    );
  }

  const bySup = new Map<string, OrderLine[]>();
  for (const l of order.lines) {
    const arr = bySup.get(l.supplier.id) ?? [];
    arr.push(l);
    bySup.set(l.supplier.id, arr);
  }

  const totalCost = order.lines.reduce((s, l) => s + Number(l.orderQty) * Number(l.unitPrice), 0);
  const overLines = order.lines.filter((l) => l.limitPct && Number(l.limitPct) > 100);
  const warnLines = order.lines.filter((l) => l.limitPct && Number(l.limitPct) >= 90 && Number(l.limitPct) <= 100);

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-3 mb-1">
        <h1 className="text-[28px] font-bold m-0">Order for raw provisions</h1>
        {orders.length > 1 && (
          <select
            value={order.id}
            onChange={(e) => setSelectedId(e.target.value)}
            aria-label="Select order"
            className="min-h-[40px] px-3 rounded-s border border-line bg-surface text-[15px]"
          >
            {orders.map((o) => (
              <option key={o.id} value={o.id}>
                {o.docNo} ({o.dietDate} · {o.status})
              </option>
            ))}
          </select>
        )}
      </div>

      <p className="text-muted mb-5">
        {order.docNo} · Diet date {order.dietDate} · Window {order.window} · Status: <strong>{order.status}</strong>
      </p>

      {order.status === 'SUBMITTED' && (
        <div className="flex items-center gap-4 bg-turmeric-soft rounded-l p-5 mb-5">
          <div className="text-[40px] leading-none">⏳</div>
          <p className="m-0 text-[17px]">
            <strong>Waiting for approval.</strong>
            <br />
            An Approving Officer must approve this order before suppliers are emailed (Circular para 9.4).
          </p>
        </div>
      )}

      {['APPROVED', 'SENT', 'PARTLY_SENT', 'CLOSED'].includes(order.status) && (
        <div className="flex flex-wrap items-center gap-4 bg-ok-soft rounded-l p-5 mb-5">
          <div className="text-[40px] font-bold leading-none text-ok">✓</div>
          <p className="m-0 text-[17px] flex-1">
            <strong>Approved and dispatched.</strong>
            <br />
            {order.dispatches.filter((d) => d.status === 'SENT').length} supplier(s) emailed ·{' '}
            {order.dispatches.filter((d) => d.status === 'PHONED').length} phone order(s).
          </p>
          <a
            href={`/api/v1/reports/order-h730a?orderId=${order.id}&format=pdf`}
            target="_blank"
            rel="noreferrer"
            className="min-h-[44px] px-4 inline-flex items-center rounded-m border border-line bg-surface font-bold"
          >
            Print Health 730 A
          </a>
        </div>
      )}

      {order.dispatches.some((d) => d.status === 'FAILED') && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 bg-alert-soft border border-alert rounded-l p-5 mb-5">
          <div>
            <strong className="text-alert block">Email not sent — Resend</strong>
            <span className="text-[15px]">
              Order is approved, but email failed for:{' '}
              {order.dispatches
                .filter((d) => d.status === 'FAILED')
                .map((d) => d.supplier.name)
                .join(', ')}
              .
            </span>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await fetch(`/api/v1/orders/${order.id}`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ action: 'resend' }),
                });
                const d = await r.json();
                toast(d.message || (r.ok ? 'Resent.' : 'Resend failed'), !r.ok || d.emailFailed ? 'error' : 'default');
                await load();
              } finally {
                setBusy(false);
              }
            }}
            className="min-h-[42px] px-4 rounded-m bg-primary text-primary-ink font-bold disabled:opacity-50"
          >
            Resend
          </button>
        </div>
      )}

      {order.returnReason && order.status === 'DRAFT' && (
        <div className="flex items-center gap-4 bg-alert-soft rounded-l p-5 mb-5">
          <div className="text-[36px] leading-none text-alert">↩</div>
          <p className="m-0 text-[17px]">
            <strong>Returned by approving officer.</strong>
            <br />
            {order.returnCategory === 'OTHER' ? `Other: ${order.returnOtherText}` : order.returnCategory} — {order.returnReason}
          </p>
        </div>
      )}

      <div className="bg-surface border border-line rounded-l p-5 mb-6">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-5 mb-5">
          <div>
            <span className="block text-muted text-[14px]">Suppliers</span>
            <strong className="text-[26px] tabular-nums">{bySup.size}</strong>
          </div>
          <div>
            <span className="block text-muted text-[14px]">Items</span>
            <strong className="text-[26px] tabular-nums">{order.lines.length}</strong>
          </div>
          <div>
            <span className="block text-muted text-[14px]">Estimated cost</span>
            <strong className="text-[26px] tabular-nums">{fmtRs(totalCost)}</strong>
          </div>
          <div>
            <span className="block text-muted text-[14px]">Needs attention</span>
            <strong className="text-[26px] tabular-nums">{overLines.length + warnLines.length}</strong>
          </div>
        </div>

        {order.status === 'DRAFT' && overLines.length > 0 && (
          <div className="space-y-3 mb-5">
            {overLines.map((l) => {
              const cur = overInputs[l.id] ?? {
                reason: l.overLimitReason ?? '',
                ref: l.procurementBoardRef ?? '',
              };
              return (
                <div key={l.id} className="p-3.5 rounded-m bg-alert-soft border border-alert space-y-2">
                  <p className="font-bold text-[15px] m-0">
                    {l.foodItem.name} is over the monthly limit ({Math.round(Number(l.limitPct))}%).
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      value={cur.reason}
                      onChange={(e) => setOverInputs((p) => ({ ...p, [l.id]: { ...cur, reason: e.target.value } }))}
                      placeholder="Reason (e.g. Ward 4 admissions up 30%)"
                      className="min-h-[42px] px-3 rounded-s border border-line bg-surface"
                    />
                    <div className="flex gap-2">
                      <input
                        value={cur.ref}
                        onChange={(e) => setOverInputs((p) => ({ ...p, [l.id]: { ...cur, ref: e.target.value } }))}
                        placeholder="Procurement Board ref (e.g. PB/2026/118)"
                        className="flex-1 min-h-[42px] px-3 rounded-s border border-line bg-surface"
                      />
                      <button
                        type="button"
                        onClick={() => saveOverLimit(l.id)}
                        className="min-h-[42px] px-3.5 rounded-s bg-primary text-primary-ink font-bold text-[14px]"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap gap-2.5">
          {order.status === 'DRAFT' && (
            <button
              type="button"
              disabled={busy}
              onClick={handleSubmit}
              className="min-h-[44px] px-5 rounded-m bg-primary text-primary-ink font-bold disabled:opacity-50"
            >
              Submit for approval
            </button>
          )}
          <a
            href={`/api/v1/reports/order-h730a?orderId=${order.id}&format=pdf`}
            target="_blank"
            rel="noreferrer"
            className="min-h-[44px] px-4 inline-flex items-center rounded-m border border-line bg-surface hover:bg-sunken font-bold"
          >
            Preview Health 730 A (PDF)
          </a>
          <a
            href={`/api/v1/reports/order-h730a?orderId=${order.id}&format=xlsx`}
            className="min-h-[44px] px-4 inline-flex items-center rounded-m border border-line bg-surface hover:bg-sunken font-bold"
          >
            Download Excel
          </a>
          <a
            href={`/api/v1/reports/order-h730a?orderId=${order.id}&format=csv`}
            className="min-h-[44px] px-4 inline-flex items-center rounded-m border border-line bg-surface hover:bg-sunken font-bold"
          >
            Download CSV
          </a>
          <Link
            href="/donations"
            className="min-h-[44px] px-4 inline-flex items-center rounded-m border border-line bg-surface hover:bg-sunken font-bold"
          >
            Donations
          </Link>
          <Link
            href="/limits"
            className="min-h-[44px] px-4 inline-flex items-center rounded-m border border-line bg-surface hover:bg-sunken font-bold"
          >
            Budget &amp; limits
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3 bg-surface border border-line rounded-l p-3.5 mb-4">
        <div className="flex flex-col gap-1 flex-1 min-w-[200px]">
          <label htmlFor="orders-item-search" className="text-[12px] font-bold text-muted">
            Search items or serials
          </label>
          <input
            id="orders-item-search"
            type="search"
            value={itemSearch}
            onChange={(e) => setItemSearch(e.target.value)}
            placeholder="Item name, serial, supplier…"
            className="min-h-[38px] px-3 rounded-s border border-line bg-surface text-[14px]"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="orders-supplier-filter" className="text-[12px] font-bold text-muted">
            Supplier
          </label>
          <select
            id="orders-supplier-filter"
            value={supplierFilter}
            onChange={(e) => setSupplierFilter(e.target.value)}
            className="min-h-[38px] px-3 rounded-s border border-line bg-surface text-[14px]"
          >
            <option value="ALL">All suppliers ({bySup.size})</option>
            {[...bySup.entries()].map(([id, ls]) => (
              <option key={id} value={id}>
                {ls[0]!.supplier.name}
              </option>
            ))}
          </select>
        </div>
        {(itemSearch.trim() !== '' || supplierFilter !== 'ALL') && (
          <button
            type="button"
            onClick={() => {
              setItemSearch('');
              setSupplierFilter('ALL');
            }}
            className="min-h-[38px] px-3 rounded-s border border-line bg-surface hover:bg-sunken font-bold text-[13px]"
          >
            Clear
          </button>
        )}
      </div>

      <div className="space-y-4">
        {[...bySup.entries()]
          .filter(([supId]) => supplierFilter === 'ALL' || supId === supplierFilter)
          .map(([supId, rawLines]) => {
            const q = itemSearch.trim().toLowerCase();
            const lines = q
              ? rawLines.filter((l) =>
                  `${l.foodItem.name} ${l.foodItem.serial} ${l.supplier.name}`.toLowerCase().includes(q),
                )
              : rawLines;
            if (lines.length === 0) return null;
            const sup = lines[0]!.supplier;
            const flagged = lines.some((l) => l.limitPct && Number(l.limitPct) >= 90);
            const sub = lines.reduce((s, l) => s + Number(l.orderQty) * Number(l.unitPrice), 0);

          return (
            <details key={supId} open={flagged || bySup.size <= 4} className="group">
              <summary className="list-none cursor-pointer flex flex-wrap items-center gap-3 px-5 py-3.5 bg-surface border border-line rounded-l group-open:rounded-b-none">
                <strong className="flex-1 text-[17px]">{sup.name}</strong>
                <span className="text-[13px] font-bold px-2.5 py-0.5 rounded-full bg-sunken text-muted">
                  {lines.length} item{lines.length > 1 ? 's' : ''}
                </span>
                {flagged && (
                  <span className="text-[13px] font-bold px-2.5 py-0.5 rounded-full bg-turmeric-soft text-[#7A5600] dark:text-turmeric">
                    Check limit
                  </span>
                )}
                {sup.orderChannel === 'PHONE' && (
                  <span className="text-[13px] font-bold px-2.5 py-0.5 rounded-full bg-sunken text-muted">
                    Phone order
                  </span>
                )}
                <span className="text-[14px] text-muted tabular-nums">{fmtRs(sub)}</span>
              </summary>

              <div className="overflow-x-auto border border-t-0 border-line rounded-b-l bg-surface">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="bg-sunken text-muted text-[14px]">
                      <th className="py-2.5 px-4 text-left">Item</th>
                      <th className="py-2.5 px-4 text-right">Order</th>
                      <th className="py-2.5 px-4 text-left">Monthly limit</th>
                      <th className="py-2.5 px-4 text-right"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l) => {
                      const pct = l.limitPct ? Number(l.limitPct) : null;
                      const av = itemAvailability[l.foodItem.id];
                      const isBudgetFlag = av?.blocked || av?.status === 'LOW';
                      const rowBg =
                        (pct && pct > 100) || av?.blocked
                          ? 'bg-alert-soft'
                          : (pct && pct >= 90) || av?.status === 'LOW'
                            ? 'bg-turmeric-soft'
                            : '';
                      return (
                        <tr key={l.id} className={`border-t border-line ${rowBg}`}>
                          <td className="py-2.5 px-4">
                            <div>
                              {l.foodItem.name}
                              {l.isMorningItem ? ' ☀' : ''}
                            </div>
                            <span className="text-[13px] text-muted">{l.foodItem.serial}</span>
                          </td>
                          <td className="py-2.5 px-4 text-right font-bold tabular-nums">
                            {l.orderUnit === 'kg' ? Number(l.orderQty).toFixed(2) : Number(l.orderQty)} {l.orderUnit}
                          </td>
                          <td className="py-2.5 px-4">
                            {pct !== null ? (
                              <span
                                className={`text-[13px] font-bold px-2.5 py-0.5 rounded-full ${
                                  pct > 100
                                    ? 'bg-alert-soft text-alert'
                                    : pct >= 90
                                      ? 'bg-turmeric-soft text-[#7A5600] dark:text-turmeric'
                                      : 'bg-sunken text-muted'
                                }`}
                              >
                                {Math.round(pct)}% of monthly limit
                              </span>
                            ) : (
                              <span className="text-[14px] text-muted">Within limit</span>
                            )}
                            {av?.monthlyRemainingRs !== null && av?.monthlyRemainingRs !== undefined && (
                              <span className={`block text-[13px] mt-1 tabular-nums ${av.blocked ? 'text-alert font-bold' : 'text-muted'}`}>
                                Budget rem: {fmtRs(av.monthlyRemainingRs)}
                                {av.blocked ? ' (Blocked for MO)' : ''}
                              </span>
                            )}
                            {av?.noAgreementBlocked && (
                              <span className="block text-[13px] text-alert font-bold mt-1">
                                No active agreement for this item on this date.
                              </span>
                            )}
                            {(isBudgetFlag || (pct !== null && pct >= 90)) &&
                              av?.suggestedSubstitutes &&
                              av.suggestedSubstitutes.length > 0 && (
                                <span className="block text-[13px] text-primary font-bold mt-1">
                                  Suggested substitutes (Sch. 1): {av.suggestedSubstitutes.map((s) => s.name).join(', ')}
                                </span>
                              )}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => setTraceLine({ name: l.foodItem.name, trace: l.calcTrace })}
                              className="text-primary underline text-[15px]"
                            >
                              How was this worked out?
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </details>
          );
        })}
      </div>

      <CalcTraceModal
        itemName={traceLine?.name ?? ''}
        trace={traceLine?.trace ?? null}
        onClose={() => setTraceLine(null)}
      />
    </div>
  );
}
