'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useApp } from '@/components/AppShell';
import { ChoiceWithOther } from '@/components/ChoiceWithOther';
import { ApprovedHistorySection } from '@/components/ApprovedHistorySection';

interface SubmittedOrder {
  id: string;
  docNo: string;
  type: string;
  dietDate: string;
  window: string;
  status: string;
  submittedAt: string | null;
  submittedBy: { fullName: string } | null;
  lines: Array<{
    id: string;
    orderQty: string;
    orderUnit: string;
    unitPrice: string;
    limitPct: string | null;
    overLimitReason: string | null;
    procurementBoardRef: string | null;
    foodItem: { serial: string; name: string };
    supplier: { name: string };
  }>;
  readyMadeLines: Array<{
    id: string;
    mealSlot: string;
    qty: number;
    unitPrice: string;
    packetType: { name: string };
    ward: { name: string };
  }>;
  readyMadeExtras: Array<{
    id: string;
    qty: number;
    unitPrice: string;
    standbyExtraItem: { name: string };
  }>;
  specialSituation: {
    reason: string;
    reasonText: string | null;
    arrangement: { contractRef: string; vendorSupplier: { name: string } };
  } | null;
  dispatches?: Array<{
    id: string;
    supplierId: string;
    status: string;
    lastError: string | null;
    supplier: { name: string };
  }>;
}

function fmtRs(n: number) {
  return `Rs. ${n.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function ApprovalsPage() {
  const { toast } = useApp();
  const [orders, setOrders] = useState<SubmittedOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);

  const [returnOrderId, setReturnOrderId] = useState<string | null>(null);
  const [retCat, setRetCat] = useState('');
  const [retOther, setRetOther] = useState('');
  const [retDetails, setRetDetails] = useState('');
  const [retErr, setRetErr] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/orders?status=SUBMITTED,APPROVED,PARTLY_SENT&includeAvailability=false', { cache: 'no-store' });
      if (res.ok) {
        const d = await res.json();
        const visible = ((d.orders || []) as SubmittedOrder[]).filter(
          (o) => o.status === 'SUBMITTED' || (o.dispatches ?? []).some((disp) => disp.status === 'FAILED'),
        );
        setOrders(visible);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleApprove = async (orderId: string, isReadyMade: boolean) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/orders/${orderId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'approve' }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast(d.error?.message || 'Approval failed', 'error');
        return;
      }
      if (d.emailFailed) {
        toast(d.message || 'Approved, but email not sent — tap Resend to try again.', 'error');
      } else {
        toast(
          isReadyMade
            ? 'Approved. Standby vendor emailed with the packet list.'
            : 'Approved. Supplier order emails dispatched.',
        );
      }
      await load();
      setHistoryRefreshKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async (orderId: string) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/orders/${orderId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'resend' }),
      });
      const d = await res.json();
      if (!res.ok || d.emailFailed) {
        toast(d.message || d.error?.message || 'Email not sent — try Resend again.', 'error');
      } else {
        toast('Order email resent successfully.');
      }
      await load();
      setHistoryRefreshKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  };

  const handleReturn = async () => {
    if (!returnOrderId) return;
    if (!retCat) {
      toast('Choose what needs fixing', 'error');
      return;
    }
    if (retCat === 'OTHER' && retOther.trim().length < 3) {
      setRetErr(true);
      toast('You chose Other. Please say what it is.', 'error');
      return;
    }
    if (retDetails.trim().length < 3) {
      toast('Enter details so the clerk knows what to fix', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/orders/${returnOrderId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'return',
          category: retCat,
          otherText: retCat === 'OTHER' ? retOther.trim() : null,
          details: retDetails.trim(),
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast(d.error?.message || 'Could not return order', 'error');
        return;
      }
      toast('Order returned to Diet Clerk');
      setReturnOrderId(null);
      setRetCat('');
      setRetOther('');
      setRetDetails('');
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div>
        <h1 className="text-[28px] font-bold mb-1">Approvals</h1>
        <p className="text-muted mb-5">Orders waiting for your approval appear here.</p>
        <div className="h-44 bg-surface border border-line rounded-l animate-pulse" />
        <ApprovedHistorySection
          refreshKey={historyRefreshKey}
          onResend={handleResend}
          busy={busy}
        />
      </div>
    );
  }

  if (orders.length === 0) {
    return (
      <div>
        <h1 className="text-[28px] font-bold mb-1">Approvals</h1>
        <p className="text-muted mb-5">Orders waiting for your approval appear here.</p>
        <div className="bg-surface border border-line rounded-l p-5">
          <strong className="block">Nothing waiting</strong>
          <span className="text-muted text-[15px]">
            There are no submitted orders awaiting approval right now.
          </span>
        </div>

        <ApprovedHistorySection
          refreshKey={historyRefreshKey}
          onResend={handleResend}
          busy={busy}
        />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-[28px] font-bold mb-1">Approvals</h1>
        <p className="text-muted">
          Suppliers and vendors receive orders only after you approve (Circular para 9.4).
        </p>
      </div>

      {orders.map((o) => {
        const isRM = o.type === 'URGENT_READY_MADE';
        const cost = isRM
          ? o.readyMadeLines.reduce((s, l) => s + l.qty * Number(l.unitPrice), 0) +
            o.readyMadeExtras.reduce((s, e) => s + e.qty * Number(e.unitPrice), 0)
          : o.lines.reduce((s, l) => s + Number(l.orderQty) * Number(l.unitPrice), 0);
        const overLines = o.lines.filter((l) => l.limitPct && Number(l.limitPct) > 100);
        const packetTotal = o.readyMadeLines.reduce((s, l) => s + l.qty, 0);

        return (
          <section key={o.id} className="bg-surface border border-line rounded-l p-6 space-y-5">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-[22px] font-bold m-0">
                {o.docNo} — {isRM ? 'Ready-made meals' : 'Raw provisions (Health 730 A)'}
              </h2>
              {(isRM || o.type === 'EMERGENCY') && (
                <span className="text-[13px] font-bold px-2.5 py-0.5 rounded-full bg-alert-soft text-alert">
                  Urgent
                </span>
              )}
            </div>

            <p className="text-muted text-[15px] m-0">
              Submitted by {o.submittedBy?.fullName || 'Diet Clerk'} · Diet date {o.dietDate}
              {isRM && o.specialSituation
                ? ` · Special situation: ${o.specialSituation.reason === 'OTHER' ? `Other: ${o.specialSituation.reasonText}` : o.specialSituation.reason}`
                : ''}
            </p>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-5">
              <div>
                <span className="block text-muted text-[14px]">Estimated cost</span>
                <strong className="text-[24px] tabular-nums">{fmtRs(cost)}</strong>
              </div>
              {isRM ? (
                <>
                  <div>
                    <span className="block text-muted text-[14px]">Vendor</span>
                    <strong className="text-[18px]">
                      {o.specialSituation?.arrangement.vendorSupplier.name}
                    </strong>
                  </div>
                  <div>
                    <span className="block text-muted text-[14px]">Meal packets</span>
                    <strong className="text-[24px] tabular-nums">{packetTotal}</strong>
                  </div>
                  <div>
                    <span className="block text-muted text-[14px]">Contract</span>
                    <strong className="text-[18px]">{o.specialSituation?.arrangement.contractRef}</strong>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <span className="block text-muted text-[14px]">Items</span>
                    <strong className="text-[24px] tabular-nums">{o.lines.length}</strong>
                  </div>
                  <div>
                    <span className="block text-muted text-[14px]">Over item limits</span>
                    <strong className="text-[24px] tabular-nums">{overLines.length}</strong>
                  </div>
                  <div>
                    <span className="block text-muted text-[14px]">Window</span>
                    <strong className="text-[24px]">{o.window}</strong>
                  </div>
                </>
              )}
            </div>

            {overLines.length > 0 && (
              <div className="p-3.5 rounded-m bg-turmeric-soft text-[15px]">
                <strong>Over-limit justifications:</strong>
                <ul className="m-0 mt-1 pl-5 list-disc">
                  {overLines.map((l) => (
                    <li key={l.id}>
                      {l.foodItem.name}: {l.overLimitReason} ({l.procurementBoardRef})
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {(() => {
              const failedDispatches = (o.dispatches ?? []).filter((disp) => disp.status === 'FAILED');
              if (failedDispatches.length === 0) return null;
              return (
                <div role="alert" className="p-4 rounded-m bg-alert-soft border border-alert flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <strong className="text-alert block">Email not sent — Resend</strong>
                    <span className="text-[14px]">
                      Order is approved, but email failed for:{' '}
                      {failedDispatches.map((fd) => `${fd.supplier.name}${fd.lastError ? ` (${fd.lastError})` : ''}`).join(', ')}.
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleResend(o.id)}
                    className="min-h-[40px] px-4 rounded-m bg-primary text-primary-ink font-bold disabled:opacity-50"
                  >
                    Resend
                  </button>
                </div>
              );
            })()}

            <div className="flex flex-wrap gap-3">
              {o.status === 'SUBMITTED' && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleApprove(o.id, isRM)}
                    className="min-h-[44px] px-5 rounded-m bg-primary text-primary-ink font-bold disabled:opacity-50"
                  >
                    {isRM ? 'Approve and send to vendor' : 'Approve and send to suppliers'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setReturnOrderId(o.id)}
                    className="min-h-[44px] px-4 rounded-m border border-alert text-alert bg-surface hover:bg-alert-soft font-bold"
                  >
                    Return to clerk
                  </button>
                </>
              )}
              {!isRM && (
                <a
                  href={`/api/v1/reports/order-h730a?orderId=${o.id}&format=pdf`}
                  target="_blank"
                  rel="noreferrer"
                  className="min-h-[44px] px-4 inline-flex items-center rounded-m border border-line bg-surface hover:bg-sunken font-bold"
                >
                  Print for signature
                </a>
              )}
            </div>

            <div className="overflow-x-auto border border-line rounded-l">
              {isRM ? (
                <table className="w-full border-collapse text-[15px]">
                  <thead>
                    <tr className="bg-sunken text-muted text-[14px]">
                      <th className="py-2 px-4 text-left">Ward</th>
                      <th className="py-2 px-4 text-left">Meal</th>
                      <th className="py-2 px-4 text-left">Packet type</th>
                      <th className="py-2 px-4 text-right">Packets</th>
                    </tr>
                  </thead>
                  <tbody>
                    {o.readyMadeLines.map((l) => (
                      <tr key={l.id} className="border-t border-line">
                        <td className="py-2 px-4">{l.ward.name}</td>
                        <td className="py-2 px-4">{l.mealSlot}</td>
                        <td className="py-2 px-4">{l.packetType.name}</td>
                        <td className="py-2 px-4 text-right font-bold tabular-nums">{l.qty}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <table className="w-full border-collapse text-[15px]">
                  <thead>
                    <tr className="bg-sunken text-muted text-[14px]">
                      <th className="py-2 px-4 text-left">Supplier</th>
                      <th className="py-2 px-4 text-left">Item</th>
                      <th className="py-2 px-4 text-right">Order qty</th>
                      <th className="py-2 px-4 text-right">Est. cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {o.lines.map((l) => (
                      <tr key={l.id} className="border-t border-line">
                        <td className="py-2 px-4 text-muted">{l.supplier.name}</td>
                        <td className="py-2 px-4">{l.foodItem.name}</td>
                        <td className="py-2 px-4 text-right font-bold tabular-nums">
                          {l.orderUnit === 'kg' ? Number(l.orderQty).toFixed(2) : Number(l.orderQty)} {l.orderUnit}
                        </td>
                        <td className="py-2 px-4 text-right tabular-nums">
                          {fmtRs(Number(l.orderQty) * Number(l.unitPrice))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        );
      })}

      <ApprovedHistorySection
        refreshKey={historyRefreshKey}
        onResend={handleResend}
        busy={busy}
      />

      {returnOrderId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A1411]/50"
          onClick={() => setReturnOrderId(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-[560px] bg-surface rounded-l border border-line shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="px-6 pt-5 pb-2">
              <h2 className="text-[20px] font-bold m-0">Return order to clerk</h2>
            </header>
            <div className="px-6 py-4 space-y-4">
              <ChoiceWithOther
                id="ret-cat"
                label="What needs fixing?"
                value={retCat}
                otherText={retOther}
                onChange={setRetCat}
                onOtherChange={setRetOther}
                showError={retErr}
                placeholder="e.g. Duplicate order for Ward 2"
                options={[
                  { value: 'QUANTITIES_WRONG', label: 'Quantities look wrong' },
                  { value: 'OVER_LIMIT_NO_REASON', label: 'Over limit without good reason' },
                  { value: 'WARD_NOT_REVIEWED', label: 'Ward not reviewed' },
                  { value: 'WRONG_SUPPLIER', label: 'Wrong supplier' },
                ]}
              />
              <div className="flex flex-col gap-1.5">
                <label htmlFor="ret-det" className="font-bold text-[15px]">
                  Details for the clerk
                </label>
                <textarea
                  id="ret-det"
                  rows={3}
                  value={retDetails}
                  onChange={(e) => setRetDetails(e.target.value)}
                  className="p-3 rounded-s border border-line bg-surface"
                />
              </div>
            </div>
            <footer className="px-6 py-4 border-t border-line flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setReturnOrderId(null)}
                className="min-h-[44px] px-4 rounded-m border border-line bg-surface font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleReturn}
                className="min-h-[44px] px-5 rounded-m border border-alert bg-alert text-white font-bold"
              >
                Return order
              </button>
            </footer>
          </div>
        </div>
      )}
    </div>
  );
}
