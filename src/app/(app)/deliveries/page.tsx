'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useApp } from '@/components/AppShell';
import { ChoiceWithOther } from '@/components/ChoiceWithOther';

interface DeliveryOrder {
  id: string;
  docNo: string;
  type: string;
  dietDate: string;
  status: string;
  lines: Array<{
    id: string;
    orderQty: string;
    orderUnit: string;
    foodItem: { name: string; serial: string; qualityHint?: string | null };
    supplier: { name: string };
  }>;
  readyMadeLines: Array<{
    id: string;
    mealSlot: string;
    qty: number;
    packetType: { id: string; name: string };
  }>;
}

export default function DeliveriesPage() {
  const { toast } = useApp();
  const [orders, setOrders] = useState<DeliveryOrder[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [qtyMap, setQtyMap] = useState<Record<string, string>>({});
  const [reasonMap, setReasonMap] = useState<Record<string, string>>({});
  const [otherMap, setOtherMap] = useState<Record<string, string>>({});
  const [showErr, setShowErr] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [itemSearch, setItemSearch] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('ALL');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/orders?status=APPROVED,SENT,PARTLY_SENT,RECEIVING&includeAvailability=false', { cache: 'no-store' });
      if (res.ok) {
        const d = await res.json();
        const approved = (d.orders || []).filter((o: DeliveryOrder) =>
          ['APPROVED', 'SENT', 'PARTLY_SENT', 'RECEIVING'].includes(o.status),
        );
        setOrders(approved);
        setSelectedId((prev) => prev || approved[0]?.id || '');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const order = orders.find((o) => o.id === selectedId) ?? orders[0] ?? null;

  const handleSave = async () => {
    if (!order) return;
    const isRM = order.type === 'URGENT_READY_MADE';

    const items = isRM
      ? Object.values(
          order.readyMadeLines.reduce<Record<string, { key: string; packetTypeId: string; name: string; ordered: number }>>(
            (acc, l) => {
              const cur = acc[l.packetType.id];
              if (cur) cur.ordered += l.qty;
              else acc[l.packetType.id] = { key: l.packetType.id, packetTypeId: l.packetType.id, name: l.packetType.name, ordered: l.qty };
              return acc;
            },
            {},
          ),
        )
      : order.lines.map((l) => ({
          key: l.id,
          orderLineId: l.id,
          name: l.foodItem.name,
          ordered: Number(l.orderQty),
        }));

    const blankCount = items.filter((i) => (qtyMap[i.key] ?? '').trim() === '').length;
    if (blankCount > 0) {
      toast(`${blankCount} item(s) still need a received quantity`, 'error');
      return;
    }

    const payloadLines = [];
    for (const item of items) {
      const rec = parseFloat(qtyMap[item.key]!);
      const isShort = rec < item.ordered;
      const reason = reasonMap[item.key] || '';
      const otherText = otherMap[item.key] || '';
      if (isShort) {
        if (!reason) {
          toast(`Choose a shortage reason for ${item.name}`, 'error');
          return;
        }
        if (reason === 'OTHER' && otherText.trim().length < 3) {
          setShowErr(true);
          toast('You chose Other. Please say what it is.', 'error');
          return;
        }
      }
      payloadLines.push({
        orderLineId: 'orderLineId' in item ? item.orderLineId : null,
        packetTypeId: 'packetTypeId' in item ? item.packetTypeId : null,
        orderedQty: item.ordered,
        receivedQty: rec,
        status: isShort ? 'SHORT' : 'FULL',
        shortageReason: isShort ? reason : null,
        shortageOtherText: isShort && reason === 'OTHER' ? otherText.trim() : null,
      });
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/v1/orders/${order.id}/receipts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lines: payloadLines }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast(d.error?.message || 'Could not save receipt', 'error');
        return;
      }
      toast('Receipt saved. Shortage Register (Health 945) updated.');
      setQtyMap({});
      setReasonMap({});
      setOtherMap({});
      await load();
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div>
        <h1 className="text-[28px] font-bold mb-1">Deliveries</h1>
        <p className="text-muted mb-5">Enter what you actually received. Short items go to the Shortage Register (Health 945).</p>
        <div className="h-44 bg-surface border border-line rounded-l animate-pulse" />
      </div>
    );
  }

  if (!order) {
    return (
      <div>
        <h1 className="text-[28px] font-bold mb-1">Deliveries</h1>
        <p className="text-muted mb-5">Enter what you actually received. Short items go to the Shortage Register (Health 945).</p>
        <div className="flex items-center gap-5 bg-turmeric-soft rounded-l p-5">
          <div className="text-[40px] font-bold">—</div>
          <p className="m-0 text-[17px]">
            <strong>No approved orders waiting for delivery right now.</strong>
            <br />
            Once an Approving Officer approves an order, its delivery lines appear here.
          </p>
        </div>
      </div>
    );
  }

  const isRM = order.type === 'URGENT_READY_MADE';
  const rows = isRM
    ? Object.values(
        order.readyMadeLines.reduce<Record<string, { key: string; name: string; supplier: string; ordered: number; unit: string; hint?: string | null }>>(
          (acc, l) => {
            const cur = acc[l.packetType.id];
            if (cur) cur.ordered += l.qty;
            else acc[l.packetType.id] = { key: l.packetType.id, name: l.packetType.name, supplier: 'Standby Vendor', ordered: l.qty, unit: 'packets' };
            return acc;
          },
          {},
        ),
      )
    : order.lines.map((l) => ({
        key: l.id,
        name: l.foodItem.name,
        supplier: l.supplier.name,
        ordered: Number(l.orderQty),
        unit: l.orderUnit,
        hint: l.foodItem.qualityHint,
      }));

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-3 mb-1">
        <h1 className="text-[28px] font-bold m-0">Deliveries — {order.docNo}</h1>
        {orders.length > 1 && (
          <select
            value={order.id}
            onChange={(e) => setSelectedId(e.target.value)}
            className="min-h-[40px] px-3 rounded-s border border-line bg-surface"
          >
            {orders.map((o) => (
              <option key={o.id} value={o.id}>
                {o.docNo} ({o.type === 'URGENT_READY_MADE' ? 'Ready-made' : 'Raw provisions'})
              </option>
            ))}
          </select>
        )}
      </div>
      <p className="text-muted mb-4">
        Enter what you actually received (fields start blank by policy). Short items go to the Shortage Register (Health 945).
      </p>

      <div className="flex flex-wrap items-end gap-3 bg-surface border border-line rounded-l p-3.5 mb-4">
        <div className="flex flex-col gap-1 flex-1 min-w-[200px]">
          <label htmlFor="deliv-search" className="text-[12px] font-bold text-muted">
            Search items
          </label>
          <input
            id="deliv-search"
            type="search"
            value={itemSearch}
            onChange={(e) => setItemSearch(e.target.value)}
            placeholder="Item or supplier name…"
            className="min-h-[38px] px-3 rounded-s border border-line bg-surface text-[14px]"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="deliv-supplier" className="text-[12px] font-bold text-muted">
            Supplier
          </label>
          <select
            id="deliv-supplier"
            value={supplierFilter}
            onChange={(e) => setSupplierFilter(e.target.value)}
            className="min-h-[38px] px-3 rounded-s border border-line bg-surface text-[14px]"
          >
            <option value="ALL">All suppliers</option>
            {[...new Set(rows.map((r) => r.supplier))].sort().map((sup) => (
              <option key={sup} value={sup}>
                {sup}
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

      <div className="overflow-x-auto border border-line rounded-l bg-surface">
        <table className="w-full border-collapse">
          <thead>
            <tr className="bg-sunken text-muted text-[14px]">
              <th className="py-2.5 px-4 text-left">Item</th>
              <th className="py-2.5 px-4 text-left">Supplier</th>
              <th className="py-2.5 px-4 text-right">Ordered</th>
              <th className="py-2.5 px-4 text-right">Received</th>
              <th className="py-2.5 px-4 text-left">Result</th>
            </tr>
          </thead>
          <tbody>
            {rows
              .filter((r) => {
                if (supplierFilter !== 'ALL' && r.supplier !== supplierFilter) return false;
                if (itemSearch.trim()) {
                  const hay = `${r.name} ${r.supplier}`.toLowerCase();
                  if (!hay.includes(itemSearch.trim().toLowerCase())) return false;
                }
                return true;
              })
              .map((r) => {
              const raw = qtyMap[r.key] ?? '';
              const num = parseFloat(raw);
              const isShort = raw !== '' && !isNaN(num) && num < r.ordered;
              const isFull = raw !== '' && !isNaN(num) && num >= r.ordered;

              return (
                <tr key={r.key} className="border-t border-line align-top">
                  <td className="py-3 px-4">
                    <div className="font-bold">{r.name}</div>
                    {r.hint && <span className="text-[13px] text-muted">{r.hint}</span>}
                  </td>
                  <td className="py-3 px-4 text-muted text-[15px]">{r.supplier}</td>
                  <td className="py-3 px-4 text-right tabular-nums">
                    {r.unit === 'kg' ? r.ordered.toFixed(2) : r.ordered} {r.unit}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={raw}
                      onChange={(e) => setQtyMap((p) => ({ ...p, [r.key]: e.target.value }))}
                      aria-label={`Received ${r.name}`}
                      className="w-24 min-h-[42px] px-2.5 rounded-s border border-line bg-surface text-right tabular-nums"
                    />
                  </td>
                  <td className="py-3 px-4 min-w-[230px]">
                    {raw === '' ? (
                      <span className="text-[14px] text-muted">Not entered</span>
                    ) : isFull ? (
                      <span className="inline-block text-[13px] font-bold px-2.5 py-0.5 rounded-full bg-ok-soft text-ok">
                        Received in full
                      </span>
                    ) : isShort ? (
                      <div className="space-y-2">
                        <span className="inline-block text-[13px] font-bold px-2.5 py-0.5 rounded-full bg-alert-soft text-alert">
                          Short {(r.ordered - num).toFixed(2)} {r.unit}
                        </span>
                        <ChoiceWithOther
                          id={`sr-${r.key}`}
                          label="Reason"
                          value={reasonMap[r.key] ?? ''}
                          otherText={otherMap[r.key] ?? ''}
                          onChange={(v) => setReasonMap((p) => ({ ...p, [r.key]: v }))}
                          onOtherChange={(t) => setOtherMap((p) => ({ ...p, [r.key]: t }))}
                          showError={showErr}
                          placeholder="e.g. Spoiled in transport"
                          options={[
                            { value: 'SUPPLIER_SHORT', label: 'Supplier short' },
                            { value: 'REJECTED_QUALITY', label: 'Rejected — poor quality' },
                            { value: 'WRONG_ITEM', label: 'Wrong item delivered' },
                            { value: 'LATE_WILL_SUPPLY', label: 'Late — will supply later' },
                          ]}
                        />
                      </div>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-4 mt-5">
        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="min-h-[44px] px-5 rounded-m bg-primary text-primary-ink font-bold disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save receipt'}
        </button>
        <span className="text-[14px] text-muted">
          You cannot receive an order you placed or approved (Circular para 11.1).
        </span>
      </div>
    </div>
  );
}
