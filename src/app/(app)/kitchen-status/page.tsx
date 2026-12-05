'use client';

import React, { useEffect, useState, useCallback } from 'react';

interface KitchenStatusPayload {
  dietDate: string;
  summary: {
    ordersApproved: number;
    ordersReceived: number;
    ordersWithShortages: number;
    mealChecksDone: number;
    mealChecksWithDifferences: number;
    donationsWaitingKitchen: number;
  };
  orders: Array<{
    id: string;
    docNo: string;
    type: string;
    window: string;
    status: string;
    deliveryAt: string;
    totalLines: number;
    receivedLines: number;
    shortageLines: number;
    receiptStatus: 'WAITING_DELIVERY' | 'RECEIVED_IN_FULL' | 'RECEIVED_WITH_SHORTAGES';
    receivedBy: string | null;
    receivedAt: string | null;
    lines: Array<{
      id: string;
      serial: string;
      itemName: string;
      supplierName: string;
      orderedQty: number;
      orderUnit: string;
      receivedQty: number | null;
      receiptStatus: string;
      shortageReason: string | null;
      shortageOtherText: string | null;
    }>;
  }>;
  shortages: Array<{
    id: string;
    createdAt: string;
    orderNo: string;
    itemName: string;
    supplierName: string;
    shortQty: number;
    reason: string;
    reasonOtherText: string | null;
    laterSuppliedQty: number | null;
    receivedBy: string;
  }>;
  distribution: Array<{
    wardId: string;
    wardName: string;
    eveningTea: { full: number; half: number; special: number; total: number };
    dinner: { full: number; half: number; special: number; total: number };
    morningTea: { full: number; half: number; special: number; total: number };
    lunch: { full: number; half: number; special: number; total: number };
  }>;
  mealChecks: Array<{
    id: string;
    mealSlot: string;
    mode: string;
    allAsOrdered: boolean;
    late: boolean;
    receivedAt: string;
    reason: string | null;
    reasonOtherText: string | null;
    note: string | null;
    ward: { name: string };
    checkedBy: { fullName: string };
  }>;
  donations: Array<{
    id: string;
    date: string;
    donor: string;
    status: string;
    ward: { name: string } | null;
    lines: Array<{
      id: string;
      foodItem: { name: string } | null;
      otherItemText: string | null;
      qty: string;
      unit: string;
      receivedQty: string | null;
      receivedBy: { fullName: string } | null;
    }>;
  }>;
}

function fmtPortions(c: { full: number; half: number; special: number }) {
  const parts = [`${c.full} full`];
  if (c.half > 0) parts.push(`${c.half} half`);
  if (c.special > 0) parts.push(`${c.special} special`);
  return parts.join(' + ');
}

export default function KitchenStatusPage() {
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [tab, setTab] = useState<'ingredients' | 'prep' | 'checks'>('ingredients');
  const [data, setData] = useState<KitchenStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/kitchen-status?date=${date}`, { cache: 'no-store' });
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading || !data) {
    return <div className="h-56 bg-surface border border-line rounded-l animate-pulse" />;
  }

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-3 mb-1">
        <h1 className="text-[28px] font-bold m-0">Kitchen status</h1>
        <div className="flex items-center gap-2">
          <label htmlFor="ks-date" className="font-bold text-[14px]">
            Date
          </label>
          <input
            id="ks-date"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="min-h-[40px] px-3 rounded-s border border-line bg-surface"
          />
          <button
            type="button"
            onClick={load}
            className="min-h-[40px] px-3.5 rounded-m border border-line bg-surface hover:bg-sunken font-bold text-[14px]"
          >
            Refresh
          </button>
        </div>
      </div>

      <p className="text-muted mb-5">
        Read-only live view of whether the kitchen received ordered ingredients, prepared &amp; distributed ward meals, and whether nurses confirmed meal arrival (separation of duties preserved).
      </p>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
        <div className="bg-surface border border-line rounded-l p-4">
          <span className="block text-[14px] text-muted">Orders received by kitchen</span>
          <strong className="text-[26px] tabular-nums">
            {data.summary.ordersReceived} / {data.summary.ordersApproved}
          </strong>
        </div>
        <div className="bg-surface border border-line rounded-l p-4">
          <span className="block text-[14px] text-muted">Orders with shortages</span>
          <strong className={`text-[26px] tabular-nums ${data.summary.ordersWithShortages > 0 ? 'text-alert' : ''}`}>
            {data.summary.ordersWithShortages}
          </strong>
        </div>
        <div className="bg-surface border border-line rounded-l p-4">
          <span className="block text-[14px] text-muted">Ward meal checks</span>
          <strong className="text-[26px] tabular-nums">{data.summary.mealChecksDone}</strong>
          {data.summary.mealChecksWithDifferences > 0 && (
            <span className="block text-[13px] text-alert font-bold">
              {data.summary.mealChecksWithDifferences} difference / late
            </span>
          )}
        </div>
        <div className="bg-surface border border-line rounded-l p-4">
          <span className="block text-[14px] text-muted">Donations waiting kitchen</span>
          <strong className="text-[26px] tabular-nums">{data.summary.donationsWaitingKitchen}</strong>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 mb-5">
        {(
          [
            ['ingredients', `1. Ingredients received (${data.orders.length})`],
            ['prep', '2. Meal prep & distribution'],
            ['checks', `3. Ward meal checks (${data.mealChecks.length})`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`min-h-[42px] px-4 rounded-m font-bold text-[15px] border ${
              tab === k ? 'bg-primary text-primary-ink border-primary' : 'bg-surface border-line hover:bg-sunken'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'ingredients' && (
        <div className="space-y-5">
          {data.orders.length === 0 ? (
            <div className="bg-surface border border-line rounded-l p-5 text-muted">
              No approved orders for {date} yet. Once an Approving Officer approves an order, delivery and kitchen receipt status will appear here.
            </div>
          ) : (
            data.orders.map((o) => (
              <details key={o.id} open={o.receiptStatus !== 'RECEIVED_IN_FULL'} className="group">
                <summary className="list-none cursor-pointer flex flex-wrap items-center gap-3 px-5 py-4 bg-surface border border-line rounded-l group-open:rounded-b-none">
                  <strong className="flex-1 text-[17px]">
                    {o.docNo} · Window {o.window} ({o.type === 'URGENT_READY_MADE' ? 'Ready-made' : 'Raw provisions'})
                  </strong>
                  <span
                    className={`text-[13px] font-bold px-2.5 py-0.5 rounded-full ${
                      o.receiptStatus === 'RECEIVED_IN_FULL'
                        ? 'bg-ok-soft text-ok'
                        : o.receiptStatus === 'RECEIVED_WITH_SHORTAGES'
                          ? 'bg-alert-soft text-alert'
                          : 'bg-turmeric-soft text-[#7A5600] dark:text-turmeric'
                    }`}
                  >
                    {o.receiptStatus === 'RECEIVED_IN_FULL'
                      ? 'Received in full'
                      : o.receiptStatus === 'RECEIVED_WITH_SHORTAGES'
                        ? `Shortages (${o.shortageLines})`
                        : 'Waiting for kitchen receipt'}
                  </span>
                  {o.receivedBy && (
                    <span className="text-[14px] text-muted">
                      Received by {o.receivedBy}
                      {o.receivedAt ? ` at ${new Date(o.receivedAt).toLocaleTimeString('en-LK', { hour: 'numeric', minute: '2-digit' })}` : ''}
                    </span>
                  )}
                </summary>

                <div className="overflow-x-auto border border-t-0 border-line rounded-b-l bg-surface">
                  <table className="w-full border-collapse text-[15px]">
                    <thead>
                      <tr className="bg-sunken text-muted text-[14px]">
                        <th className="py-2.5 px-4 text-left">Item</th>
                        <th className="py-2.5 px-4 text-left">Supplier</th>
                        <th className="py-2.5 px-4 text-right">Ordered</th>
                        <th className="py-2.5 px-4 text-right">Received</th>
                        <th className="py-2.5 px-4 text-left">Kitchen status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {o.lines.map((l) => (
                        <tr
                          key={l.id}
                          className={`border-t border-line ${l.receiptStatus === 'SHORT' || l.receiptStatus === 'REJECTED' ? 'bg-alert-soft' : ''}`}
                        >
                          <td className="py-2.5 px-4 font-bold">{l.itemName}</td>
                          <td className="py-2.5 px-4 text-muted">{l.supplierName}</td>
                          <td className="py-2.5 px-4 text-right tabular-nums">
                            {l.orderedQty} {l.orderUnit}
                          </td>
                          <td className="py-2.5 px-4 text-right tabular-nums">
                            {l.receivedQty !== null ? `${l.receivedQty} ${l.orderUnit}` : '—'}
                          </td>
                          <td className="py-2.5 px-4">
                            {l.receiptStatus === 'PENDING' ? (
                              <span className="text-muted text-[14px]">Not received yet</span>
                            ) : l.receiptStatus === 'FULL' ? (
                              <span className="text-ok font-bold text-[14px]">Received in full</span>
                            ) : (
                              <span className="text-alert font-bold text-[14px]">
                                {l.receiptStatus}
                                {l.shortageReason
                                  ? ` — ${l.shortageReason === 'OTHER' ? `Other: ${l.shortageOtherText}` : l.shortageReason}`
                                  : ''}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            ))
          )}

          <h2 className="text-[20px] font-bold pt-2 mb-2">Recent Shortage Register (Health 945)</h2>
          <div className="overflow-x-auto border border-line rounded-l bg-surface">
            <table className="w-full border-collapse text-[15px]">
              <thead>
                <tr className="bg-sunken text-muted text-[14px]">
                  <th className="py-2.5 px-4 text-left">Order</th>
                  <th className="py-2.5 px-4 text-left">Item</th>
                  <th className="py-2.5 px-4 text-left">Supplier</th>
                  <th className="py-2.5 px-4 text-right">Short qty</th>
                  <th className="py-2.5 px-4 text-left">Reason</th>
                </tr>
              </thead>
              <tbody>
                {data.shortages.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-4 text-muted">
                      No shortages recorded.
                    </td>
                  </tr>
                ) : (
                  data.shortages.map((s) => (
                    <tr key={s.id} className="border-t border-line">
                      <td className="py-2.5 px-4 font-bold">{s.orderNo}</td>
                      <td className="py-2.5 px-4">{s.itemName}</td>
                      <td className="py-2.5 px-4 text-muted">{s.supplierName}</td>
                      <td className="py-2.5 px-4 text-right font-bold text-alert tabular-nums">{s.shortQty}</td>
                      <td className="py-2.5 px-4">
                        {s.reason === 'OTHER' ? `Other: ${s.reasonOtherText}` : s.reason}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'prep' && (
        <div className="space-y-6">
          <div>
            <h2 className="text-[20px] font-bold mb-3">Today&apos;s meal preparation &amp; ward distribution</h2>
            <div className="overflow-x-auto border border-line rounded-l bg-surface">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="bg-sunken text-muted text-[14px]">
                    <th className="py-2.5 px-4 text-left">Ward</th>
                    <th className="py-2.5 px-4 text-right">Evening tea 2:30</th>
                    <th className="py-2.5 px-4 text-right">Dinner 5:30</th>
                    <th className="py-2.5 px-4 text-right">Morning tea 6:30</th>
                    <th className="py-2.5 px-4 text-right">Lunch 11:30</th>
                  </tr>
                </thead>
                <tbody>
                  {data.distribution.map((w) => (
                    <tr key={w.wardId} className="border-t border-line">
                      <td className="py-2.5 px-4 font-bold">{w.wardName}</td>
                      <td className="py-2.5 px-4 text-right tabular-nums">{fmtPortions(w.eveningTea)}</td>
                      <td className="py-2.5 px-4 text-right tabular-nums">{fmtPortions(w.dinner)}</td>
                      <td className="py-2.5 px-4 text-right tabular-nums">{fmtPortions(w.morningTea)}</td>
                      <td className="py-2.5 px-4 text-right tabular-nums">{fmtPortions(w.lunch)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <h2 className="text-[20px] font-bold mb-3">Donations — kitchen receipt confirmation</h2>
            <div className="overflow-x-auto border border-line rounded-l bg-surface">
              <table className="w-full border-collapse text-[15px]">
                <thead>
                  <tr className="bg-sunken text-muted text-[14px]">
                    <th className="py-2.5 px-4 text-left">Date</th>
                    <th className="py-2.5 px-4 text-left">Donor</th>
                    <th className="py-2.5 px-4 text-left">Item</th>
                    <th className="py-2.5 px-4 text-right">Recorded</th>
                    <th className="py-2.5 px-4 text-left">Kitchen confirmation</th>
                  </tr>
                </thead>
                <tbody>
                  {data.donations.flatMap((d) =>
                    d.lines.map((l) => (
                      <tr key={l.id} className="border-t border-line">
                        <td className="py-2.5 px-4 tabular-nums">{d.date}</td>
                        <td className="py-2.5 px-4 font-bold">{d.donor}</td>
                        <td className="py-2.5 px-4">{l.foodItem?.name ?? `Other: ${l.otherItemText ?? ''}`}</td>
                        <td className="py-2.5 px-4 text-right tabular-nums">
                          {Number(l.qty)} {l.unit}
                        </td>
                        <td className="py-2.5 px-4">
                          {l.receivedQty !== null ? (
                            <span className="text-ok font-bold text-[14px]">
                              Confirmed {Number(l.receivedQty)} {l.unit}
                              {l.receivedBy ? ` by ${l.receivedBy.fullName}` : ''}
                            </span>
                          ) : (
                            <span className="text-[13px] font-bold px-2.5 py-0.5 rounded-full bg-turmeric-soft text-[#7A5600] dark:text-turmeric">
                              Waiting for kitchen
                            </span>
                          )}
                        </td>
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'checks' && (
        <div className="overflow-x-auto border border-line rounded-l bg-surface">
          <table className="w-full border-collapse text-[15px]">
            <thead>
              <tr className="bg-sunken text-muted text-[14px]">
                <th className="py-2.5 px-4 text-left">Ward</th>
                <th className="py-2.5 px-4 text-left">Meal</th>
                <th className="py-2.5 px-4 text-left">Checked by (NO)</th>
                <th className="py-2.5 px-4 text-left">Time</th>
                <th className="py-2.5 px-4 text-left">Outcome</th>
              </tr>
            </thead>
            <tbody>
              {data.mealChecks.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-5 text-muted">
                    No ward meal checks logged for {date} yet. Nurses confirm arrival on the Meal check screen once meals reach the wards.
                  </td>
                </tr>
              ) : (
                data.mealChecks.map((c) => (
                  <tr key={c.id} className={`border-t border-line ${!c.allAsOrdered || c.late ? 'bg-alert-soft' : ''}`}>
                    <td className="py-2.5 px-4 font-bold">{c.ward.name}</td>
                    <td className="py-2.5 px-4">{c.mealSlot}</td>
                    <td className="py-2.5 px-4">{c.checkedBy.fullName}</td>
                    <td className="py-2.5 px-4 tabular-nums">
                      {new Date(c.receivedAt).toLocaleTimeString('en-LK', { hour: 'numeric', minute: '2-digit' })}
                    </td>
                    <td className="py-2.5 px-4">
                      {c.allAsOrdered ? (
                        <span className="text-ok font-bold">
                          All received as ordered{c.late ? ' (Late)' : ''}
                        </span>
                      ) : (
                        <span className="text-alert font-bold">
                          Difference: {c.reason === 'OTHER' ? `Other: ${c.reasonOtherText}` : c.reason}
                          {c.note ? ` — ${c.note}` : ''}
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
