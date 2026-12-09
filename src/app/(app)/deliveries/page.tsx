'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { Check, XCircle } from 'lucide-react';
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
    netQty?: string;
    foodItem: { name: string; serial: string; baseUnit?: string | null; qualityHint?: string | null };
    supplier: { name: string };
  }>;
  readyMadeLines: Array<{
    id: string;
    mealSlot: string;
    qty: number;
    packetType: { id: string; name: string };
  }>;
}

function formatNumberClean(n: number): string {
  if (Number.isInteger(n)) return n.toLocaleString('en-LK');
  return Number(n.toFixed(2)).toLocaleString('en-LK', { maximumFractionDigits: 2 });
}

function formatExpectedAmount(ordered: number, orderUnit: string, baseUnit?: string | null): {
  primary: string;
  secondary: string;
  unitKind: 'WEIGHT' | 'VOLUME' | 'COUNT';
} {
  const u = (orderUnit || '').toLowerCase().trim();
  const bu = (baseUnit || '').toLowerCase().trim();

  if (u === 'kg' || u === 'g' || bu === 'g') {
    const totalGrams = u === 'kg' ? Math.round(ordered * 1000) : Math.round(ordered);
    const kgWhole = Math.floor(totalGrams / 1000);
    const remGrams = totalGrams % 1000;

    if (totalGrams < 1000) {
      return {
        primary: `${totalGrams.toLocaleString('en-LK')} g`,
        secondary: `${(totalGrams / 1000).toFixed(2)} kg · weight`,
        unitKind: 'WEIGHT',
      };
    }
    if (remGrams > 0) {
      return {
        primary: `${(totalGrams / 1000).toFixed(2)} kg`,
        secondary: `${kgWhole.toLocaleString('en-LK')} kg ${remGrams} g (${totalGrams.toLocaleString('en-LK')} g)`,
        unitKind: 'WEIGHT',
      };
    }
    return {
      primary: `${kgWhole.toLocaleString('en-LK')} kg`,
      secondary: `${totalGrams.toLocaleString('en-LK')} g · weight`,
      unitKind: 'WEIGHT',
    };
  }

  if (u === 'l' || u === 'litre' || u === 'litres' || u === 'ml' || bu === 'ml') {
    const totalMl = u === 'ml' ? Math.round(ordered) : Math.round(ordered * 1000);
    if (totalMl < 1000) {
      return {
        primary: `${totalMl.toLocaleString('en-LK')} ml`,
        secondary: `${(totalMl / 1000).toFixed(2)} L · volume`,
        unitKind: 'VOLUME',
      };
    }
    return {
      primary: `${(totalMl / 1000).toFixed(2)} L`,
      secondary: `${totalMl.toLocaleString('en-LK')} ml · volume`,
      unitKind: 'VOLUME',
    };
  }

  const label = u === 'each' ? 'each' : orderUnit;
  return {
    primary: `${formatNumberClean(ordered)} ${label}`,
    secondary: u === 'each' ? 'By count (pcs)' : 'By count',
    unitKind: 'COUNT',
  };
}

function formatShortDiff(diff: number, orderUnit: string, baseUnit?: string | null): string {
  const u = (orderUnit || '').toLowerCase().trim();
  const bu = (baseUnit || '').toLowerCase().trim();
  if (u === 'kg' || bu === 'g') {
    const grams = u === 'kg' ? Math.round(diff * 1000) : Math.round(diff);
    if (grams < 1000) return `${grams.toLocaleString('en-LK')} g`;
    return `${(grams / 1000).toFixed(2)} kg (${grams.toLocaleString('en-LK')} g)`;
  }
  if (u === 'l' || bu === 'ml') {
    const ml = u === 'ml' ? Math.round(diff) : Math.round(diff * 1000);
    if (ml < 1000) return `${ml.toLocaleString('en-LK')} ml`;
    return `${(ml / 1000).toFixed(2)} L`;
  }
  return `${formatNumberClean(diff)} ${orderUnit}`;
}

export default function DeliveriesPage() {
  const { toast } = useApp();
  const [orders, setOrders] = useState<DeliveryOrder[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [qtyMap, setQtyMap] = useState<Record<string, string>>({});
  const [rejectedMap, setRejectedMap] = useState<Record<string, boolean>>({});
  const [reasonMap, setReasonMap] = useState<Record<string, string>>({});
  const [otherMap, setOtherMap] = useState<Record<string, string>>({});
  const [noteMap, setNoteMap] = useState<Record<string, string>>({});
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

  const handleTickReceivedOk = (key: string, ordered: number, currentlyChecked: boolean) => {
    if (currentlyChecked) {
      setQtyMap((p) => {
        const next = { ...p };
        delete next[key];
        return next;
      });
      return;
    }
    setRejectedMap((p) => ({ ...p, [key]: false }));
    setQtyMap((p) => ({ ...p, [key]: String(ordered) }));
    setReasonMap((p) => {
      const next = { ...p };
      delete next[key];
      return next;
    });
    setOtherMap((p) => {
      const next = { ...p };
      delete next[key];
      return next;
    });
    setNoteMap((p) => {
      const next = { ...p };
      delete next[key];
      return next;
    });
  };

  const handleToggleReject = (key: string, currentlyRejected: boolean) => {
    if (currentlyRejected) {
      setRejectedMap((p) => ({ ...p, [key]: false }));
      setQtyMap((p) => {
        const next = { ...p };
        delete next[key];
        return next;
      });
      return;
    }
    setRejectedMap((p) => ({ ...p, [key]: true }));
    setQtyMap((p) => ({ ...p, [key]: '0' }));
    setReasonMap((p) => ({ ...p, [key]: p[key] || 'REJECTED_QUALITY' }));
  };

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

    const blankCount = items.filter((i) => !rejectedMap[i.key] && (qtyMap[i.key] ?? '').trim() === '').length;
    if (blankCount > 0) {
      toast(`${blankCount} item(s) still need to be ticked off, entered, or rejected`, 'error');
      return;
    }

    const payloadLines = [];
    for (const item of items) {
      const isRejected = Boolean(rejectedMap[item.key]);
      const rec = isRejected ? 0 : parseFloat(qtyMap[item.key]!);
      const isShort = !isRejected && rec < item.ordered;
      const needsReason = isRejected || isShort;
      const reason = reasonMap[item.key] || '';
      const otherText = otherMap[item.key] || '';
      const noteText = (noteMap[item.key] || '').trim();
      if (needsReason) {
        if (!reason) {
          toast(`Choose a ${isRejected ? 'rejection' : 'shortage'} reason for ${item.name}`, 'error');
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
        status: isRejected ? 'REJECTED' : isShort ? 'SHORT' : 'FULL',
        shortageReason: needsReason ? reason : null,
        shortageOtherText: needsReason && reason === 'OTHER' ? otherText.trim() : null,
        note: noteText || null,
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
      setRejectedMap({});
      setReasonMap({});
      setOtherMap({});
      setNoteMap({});
      await load();
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div>
        <h1 className="text-[28px] font-bold mb-1">Deliveries</h1>
        <p className="text-muted mb-5">Check calculated ingredient amounts, tick off items received in good condition, or reject defective items with a reason.</p>
        <div className="h-44 bg-surface border border-line rounded-l animate-pulse" />
      </div>
    );
  }

  if (!order) {
    return (
      <div>
        <h1 className="text-[28px] font-bold mb-1">Deliveries</h1>
        <p className="text-muted mb-5">Check calculated ingredient amounts, tick off items received in good condition, or reject defective items with a reason.</p>
        <div className="flex items-center gap-5 bg-turmeric-soft rounded-l p-5">
          <div className="text-[40px] font-bold">—</div>
          <p className="m-0 text-[17px]">
            <strong>No approved orders waiting for delivery right now.</strong>
            <br />
            Once an Approving Officer approves an order, its calculated delivery items appear here.
          </p>
        </div>
      </div>
    );
  }

  const isRM = order.type === 'URGENT_READY_MADE';
  const rows = isRM
    ? Object.values(
        order.readyMadeLines.reduce<
          Record<string, { key: string; name: string; supplier: string; ordered: number; unit: string; baseUnit?: string | null; hint?: string | null }>
        >((acc, l) => {
          const cur = acc[l.packetType.id];
          if (cur) cur.ordered += l.qty;
          else acc[l.packetType.id] = { key: l.packetType.id, name: l.packetType.name, supplier: 'Standby Vendor', ordered: l.qty, unit: 'packets', baseUnit: 'each' };
          return acc;
        }, {}),
      )
    : order.lines.map((l) => ({
        key: l.id,
        name: l.foodItem.name,
        supplier: l.supplier.name,
        ordered: Number(l.orderQty),
        unit: l.orderUnit,
        baseUnit: l.foodItem.baseUnit,
        hint: l.foodItem.qualityHint,
      }));

  let okCount = 0;
  let shortCount = 0;
  let rejectedCount = 0;
  for (const r of rows) {
    const isRej = Boolean(rejectedMap[r.key]);
    const raw = qtyMap[r.key] ?? '';
    const num = parseFloat(raw);
    if (isRej) rejectedCount++;
    else if (raw !== '' && !isNaN(num) && num >= r.ordered) okCount++;
    else if (raw !== '' && !isNaN(num) && num < r.ordered) shortCount++;
  }
  const checkedCount = okCount + shortCount + rejectedCount;

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-3 mb-1">
        <h1 className="text-[28px] font-bold m-0">Deliveries — {order.docNo}</h1>
        {orders.length > 1 && (
          <select
            value={order.id}
            onChange={(e) => {
              setSelectedId(e.target.value);
              setQtyMap({});
              setRejectedMap({});
              setReasonMap({});
              setOtherMap({});
              setNoteMap({});
            }}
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
        Review the calculated amounts (kg / g / count). Tick <strong>Received OK</strong> if the correct amount arrived with no defects, enter a lower amount if short, or click <strong>Reject</strong> with the defect reason. Rejected and short items go to the Shortage Register (Health 945).
      </p>

      {/* Progress summary strip */}
      <div className="flex flex-wrap items-center gap-3 bg-surface border border-line rounded-l px-4 py-3 mb-4 text-[14px]">
        <span className="font-bold tabular-nums">
          Checked: {checkedCount} / {rows.length}
        </span>
        <span className="text-ok font-bold tabular-nums">Received OK: {okCount}</span>
        {shortCount > 0 && <span className="text-turmeric font-bold tabular-nums">Short: {shortCount}</span>}
        {rejectedCount > 0 && <span className="text-alert font-bold tabular-nums">Rejected: {rejectedCount}</span>}
      </div>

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
              <th className="py-2.5 px-4 text-right whitespace-nowrap">Expected amount</th>
              <th className="py-2.5 px-4 text-left whitespace-nowrap">Check / Reject</th>
              <th className="py-2.5 px-4 text-right whitespace-nowrap">Received qty</th>
              <th className="py-2.5 px-4 text-left">Status &amp; reason</th>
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
                const isRejected = Boolean(rejectedMap[r.key]);
                const raw = qtyMap[r.key] ?? '';
                const num = parseFloat(raw);
                const isFull = !isRejected && raw !== '' && !isNaN(num) && num >= r.ordered;
                const isShort = !isRejected && raw !== '' && !isNaN(num) && num < r.ordered;
                const expected = formatExpectedAmount(r.ordered, r.unit, r.baseUnit);

                return (
                  <tr
                    key={r.key}
                    className={`border-t border-line align-top transition-colors ${
                      isRejected ? 'bg-alert-soft/40' : isFull ? 'bg-ok-soft/30' : ''
                    }`}
                  >
                    <td className="py-3 px-4">
                      <div className="font-bold">{r.name}</div>
                      {r.hint && <span className="text-[13px] text-muted block">{r.hint}</span>}
                    </td>
                    <td className="py-3 px-4 text-muted text-[14px]">{r.supplier}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="font-bold text-[15px] tabular-nums">{expected.primary}</div>
                      <div className="text-[12px] text-muted tabular-nums">{expected.secondary}</div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          aria-pressed={isFull}
                          onClick={() => handleTickReceivedOk(r.key, r.ordered, isFull)}
                          className={`min-h-[38px] px-3 rounded-m border font-bold text-[13px] inline-flex items-center gap-1.5 transition-colors ${
                            isFull
                              ? 'bg-ok text-white border-ok'
                              : 'bg-surface border-line hover:bg-ok-soft hover:border-ok text-ink'
                          }`}
                        >
                          <Check className="w-4 h-4" />
                          <span>Received OK</span>
                        </button>
                        <button
                          type="button"
                          aria-pressed={isRejected}
                          onClick={() => handleToggleReject(r.key, isRejected)}
                          className={`min-h-[38px] px-3 rounded-m border font-bold text-[13px] inline-flex items-center gap-1.5 transition-colors ${
                            isRejected
                              ? 'bg-alert text-white border-alert'
                              : 'bg-surface border-line hover:bg-alert-soft hover:border-alert text-ink'
                          }`}
                        >
                          <XCircle className="w-4 h-4" />
                          <span>Reject</span>
                        </button>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          disabled={isRejected}
                          value={raw}
                          onChange={(e) => {
                            setRejectedMap((p) => ({ ...p, [r.key]: false }));
                            setQtyMap((p) => ({ ...p, [r.key]: e.target.value }));
                          }}
                          aria-label={`Received ${r.name}`}
                          className="w-24 min-h-[40px] px-2.5 rounded-s border border-line bg-surface text-right tabular-nums disabled:opacity-50"
                        />
                        <span className="text-[13px] text-muted">{r.unit}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 min-w-[250px]">
                      {isRejected ? (
                        <div className="space-y-2">
                          <span className="inline-block text-[13px] font-bold px-2.5 py-0.5 rounded-full bg-alert-soft text-alert">
                            Rejected — {expected.primary}
                          </span>
                          <ChoiceWithOther
                            id={`sr-${r.key}`}
                            label="Rejection reason"
                            value={reasonMap[r.key] ?? ''}
                            otherText={otherMap[r.key] ?? ''}
                            onChange={(v) => setReasonMap((p) => ({ ...p, [r.key]: v }))}
                            onOtherChange={(t) => setOtherMap((p) => ({ ...p, [r.key]: t }))}
                            showError={showErr}
                            placeholder="e.g. Spoiled, damaged packaging"
                            options={[
                              { value: 'REJECTED_QUALITY', label: 'Rejected — poor quality / defective' },
                              { value: 'WRONG_ITEM', label: 'Wrong item delivered' },
                              { value: 'SUPPLIER_SHORT', label: 'Supplier short / not delivered' },
                              { value: 'LATE_WILL_SUPPLY', label: 'Late — will supply later' },
                            ]}
                          />
                          <input
                            type="text"
                            value={noteMap[r.key] ?? ''}
                            onChange={(e) => setNoteMap((p) => ({ ...p, [r.key]: e.target.value }))}
                            placeholder="Defect details (optional, e.g. rotten, expired)"
                            maxLength={250}
                            className="w-full min-h-[38px] px-3 rounded-s border border-line bg-surface text-[13px]"
                          />
                        </div>
                      ) : raw === '' ? (
                        <span className="text-[14px] text-muted">Not checked yet</span>
                      ) : isFull ? (
                        <span className="inline-block text-[13px] font-bold px-2.5 py-0.5 rounded-full bg-ok-soft text-ok">
                          Received in full — no defect
                        </span>
                      ) : isShort ? (
                        <div className="space-y-2">
                          <span className="inline-block text-[13px] font-bold px-2.5 py-0.5 rounded-full bg-alert-soft text-alert">
                            Short {formatShortDiff(r.ordered - num, r.unit, r.baseUnit)}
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
                              { value: 'REJECTED_QUALITY', label: 'Rejected — poor quality / defective' },
                              { value: 'WRONG_ITEM', label: 'Wrong item delivered' },
                              { value: 'LATE_WILL_SUPPLY', label: 'Late — will supply later' },
                            ]}
                          />
                          <input
                            type="text"
                            value={noteMap[r.key] ?? ''}
                            onChange={(e) => setNoteMap((p) => ({ ...p, [r.key]: e.target.value }))}
                            placeholder="Defect / shortage note (optional)"
                            maxLength={250}
                            className="w-full min-h-[38px] px-3 rounded-s border border-line bg-surface text-[13px]"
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
