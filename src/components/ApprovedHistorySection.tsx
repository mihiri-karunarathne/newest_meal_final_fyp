'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useApp } from '@/components/AppShell';

export interface ApprovedHistoryRow {
  id: string;
  docNo: string;
  type: 'NORMAL' | 'URGENT_READY_MADE' | 'EMERGENCY' | 'EMPLOYEE';
  typeLabel: string;
  dietDate: string;
  window: string;
  status: string;
  statusLabel: string;
  submittedAt: string | null;
  submittedBy: { id: string; fullName: string; designation: string } | null;
  approvedAt: string | null;
  approvedBy: { id: string; fullName: string; designation: string } | null;
  totalRs: number;
  emailSummary: {
    totalDispatches: number;
    sentCount: number;
    failedCount: number;
    queuedCount: number;
  };
  dispatches: Array<{
    id: string;
    supplierId: string;
    status: string;
    lastError: string | null;
    supplier: { name: string };
  }>;
  returnCount: number;
  returnReasons: string[];
}

interface ApproverOption {
  id: string;
  fullName: string;
  designation: string;
}

interface OrderDetailModalData {
  id: string;
  docNo: string;
  type: string;
  dietDate: string;
  window: string;
  status: string;
  submittedAt: string | null;
  approvedAt: string | null;
  submittedBy: { fullName: string; designation: string } | null;
  approvedBy: { fullName: string; designation: string } | null;
  lines: Array<{
    id: string;
    orderQty: string;
    orderUnit: string;
    unitPrice: string;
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
    standbyExtraItem: { name: string; unit: string };
  }>;
  specialSituation: {
    reason: string;
    reasonText: string | null;
    arrangement: { contractRef: string; vendorSupplier: { name: string } };
  } | null;
}

function fmtRs(n: number) {
  return `Rs. ${n.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtDdMmYyyy(ymd: string): string {
  const parts = ymd.split('-');
  if (parts.length !== 3) return ymd;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function fmtDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const parts = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Colombo',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`;
}

export function ApprovedHistorySection({
  refreshKey,
  onResend,
  busy,
}: {
  refreshKey: number;
  onResend: (orderId: string) => Promise<void>;
  busy: boolean;
}) {
  const { user, toast } = useApp();
  const canResend = user.roles.includes('APPROVER') || user.roles.includes('CLERK');

  const [rows, setRows] = useState<ApprovedHistoryRow[]>([]);
  const [approvers, setApprovers] = useState<ApproverOption[]>([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [approvedBy, setApprovedBy] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalAllTime, setTotalAllTime] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedReturnId, setExpandedReturnId] = useState<string | null>(null);
  const skipSyncReloadRef = React.useRef(false);

  const [viewOrder, setViewOrder] = useState<OrderDetailModalData | null>(null);
  const [viewLoading, setViewLoading] = useState(false);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        view: 'history',
        page: String(page),
        pageSize: '20',
      });
      if (showAll) {
        qs.set('showAll', 'true');
      } else {
        if (from) qs.set('from', from);
        if (to) qs.set('to', to);
      }
      if (typeFilter) qs.set('type', typeFilter);
      if (approvedBy) qs.set('approvedBy', approvedBy);

      const res = await fetch(`/api/v1/orders?${qs.toString()}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error?.message || 'Could not load approved history.');
        return;
      }
      setRows(Array.isArray(data.orders) ? data.orders : []);
      setApprovers(Array.isArray(data.approvers) ? data.approvers : []);
      setTotal(typeof data.total === 'number' ? data.total : 0);
      setTotalAllTime(typeof data.totalAllTime === 'number' ? data.totalAllTime : 0);
      setTotalPages(typeof data.totalPages === 'number' ? data.totalPages : 1);
      if (!showAll && ((!from && data.defaultFrom) || (!to && data.defaultTo))) {
        skipSyncReloadRef.current = true;
        if (!from && data.defaultFrom) setFrom(data.defaultFrom);
        if (!to && data.defaultTo) setTo(data.defaultTo);
      }
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, [page, from, to, typeFilter, approvedBy, showAll]);

  useEffect(() => {
    if (skipSyncReloadRef.current) {
      skipSyncReloadRef.current = false;
      return;
    }
    loadHistory();
  }, [loadHistory, refreshKey]);

  const openOrderView = async (orderId: string) => {
    setViewLoading(true);
    try {
      const res = await fetch(`/api/v1/orders/${orderId}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.order) {
        toast(data?.error?.message || 'Could not load order details', 'error');
        return;
      }
      setViewOrder(data.order);
    } catch {
      toast('Could not load order details', 'error');
    } finally {
      setViewLoading(false);
    }
  };

  const exportParams = new URLSearchParams({ view: 'history' });
  if (showAll) {
    exportParams.set('showAll', 'true');
  } else {
    if (from) exportParams.set('from', from);
    if (to) exportParams.set('to', to);
  }
  if (typeFilter) exportParams.set('type', typeFilter);
  if (approvedBy) exportParams.set('approvedBy', approvedBy);

  return (
    <section aria-labelledby="approved-history-heading" className="mt-10 space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="approved-history-heading" className="text-[22px] font-bold m-0">
            Approved history
          </h2>
          <p className="text-muted text-[15px] m-0 mt-0.5">
            Orders already approved (read-only). Showing last 30 days by default, newest first.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href={`/api/v1/orders?${exportParams.toString()}&export=pdf`}
            target="_blank"
            rel="noreferrer"
            className="min-h-[40px] px-3.5 inline-flex items-center rounded-m border border-line bg-surface hover:bg-sunken font-bold text-[14px]"
          >
            Export PDF
          </a>
          <a
            href={`/api/v1/orders?${exportParams.toString()}&export=xlsx`}
            className="min-h-[40px] px-3.5 inline-flex items-center rounded-m border border-line bg-surface hover:bg-sunken font-bold text-[14px]"
          >
            Export Excel
          </a>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-surface border border-line rounded-l p-4 flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1">
          <label htmlFor="hist-from" className="font-bold text-[13px] text-muted">
            From date
          </label>
          <input
            id="hist-from"
            type="date"
            value={from}
            disabled={showAll}
            onChange={(e) => {
              setShowAll(false);
              setFrom(e.target.value);
              setPage(1);
            }}
            className="min-h-[40px] px-3 rounded-s border border-line bg-surface text-[14px] disabled:opacity-50"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="hist-to" className="font-bold text-[13px] text-muted">
            To date
          </label>
          <input
            id="hist-to"
            type="date"
            value={to}
            disabled={showAll}
            onChange={(e) => {
              setShowAll(false);
              setTo(e.target.value);
              setPage(1);
            }}
            className="min-h-[40px] px-3 rounded-s border border-line bg-surface text-[14px] disabled:opacity-50"
          />
        </div>
        {showAll && (
          <button
            type="button"
            onClick={() => {
              setShowAll(false);
              setPage(1);
            }}
            className="min-h-[40px] px-3.5 rounded-s border border-line bg-surface hover:bg-sunken font-bold text-[14px]"
          >
            Last 30 days
          </button>
        )}
        <div className="flex flex-col gap-1">
          <label htmlFor="hist-type" className="font-bold text-[13px] text-muted">
            Type
          </label>
          <select
            id="hist-type"
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              setPage(1);
            }}
            className="min-h-[40px] px-3 rounded-s border border-line bg-surface text-[14px]"
          >
            <option value="">All types</option>
            <option value="NORMAL">Normal provisions (Health 730 A)</option>
            <option value="URGENT_READY_MADE">Ready-made (urgent)</option>
            <option value="EMERGENCY">Emergency top-up</option>
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="hist-approver" className="font-bold text-[13px] text-muted">
            Approved by
          </label>
          <select
            id="hist-approver"
            value={approvedBy}
            onChange={(e) => {
              setApprovedBy(e.target.value);
              setPage(1);
            }}
            className="min-h-[40px] px-3 rounded-s border border-line bg-surface text-[14px]"
          >
            <option value="">All approvers</option>
            {approvers.map((a) => (
              <option key={a.id} value={a.id}>
                {a.fullName} ({a.designation})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Table states */}
      {loading ? (
        <div
          aria-busy="true"
          aria-label="Loading approved history"
          className="h-48 bg-surface border border-line rounded-l animate-pulse"
        />
      ) : error ? (
        <div
          role="alert"
          className="bg-alert-soft border border-alert rounded-l p-5 flex flex-wrap items-center justify-between gap-4"
        >
          <div>
            <strong className="block text-alert text-[16px]">Could not load approved history</strong>
            <p className="m-0 mt-1 text-[15px]">{error}</p>
          </div>
          <button
            type="button"
            onClick={loadHistory}
            className="min-h-[44px] px-5 rounded-m bg-primary text-primary-ink font-bold text-[15px]"
          >
            Retry
          </button>
        </div>
      ) : rows.length === 0 ? (
        <div className="bg-surface border border-line rounded-l p-5 flex flex-wrap items-center justify-between gap-3">
          <span className="text-muted text-[15px]">
            {!showAll && totalAllTime > 0
              ? 'No approved orders in the last 30 days.'
              : 'No approved orders in this period.'}
          </span>
          {!showAll && totalAllTime > 0 && (
            <button
              type="button"
              onClick={() => {
                setShowAll(true);
                setPage(1);
              }}
              className="min-h-[40px] px-4 rounded-m bg-primary text-primary-ink font-bold text-[14px]"
            >
              Show all ({totalAllTime})
            </button>
          )}
        </div>
      ) : (
        <div className="bg-surface border border-line rounded-l overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[14px]">
              <thead>
                <tr className="bg-sunken text-muted text-[13px] text-left">
                  <th className="py-2.5 px-3 whitespace-nowrap">Order no.</th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Diet date</th>
                  <th className="py-2.5 px-3">Submitted by, at</th>
                  <th className="py-2.5 px-3">Approved by, at</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Total (Rs)</th>
                  <th className="py-2.5 px-3">Suppliers / vendor emailed</th>
                  <th className="py-2.5 px-3">Returned before approval</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Status now</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => {
                  const hasFailed = o.emailSummary.failedCount > 0;
                  const showReturnDetail = expandedReturnId === o.id;
                  return (
                    <tr key={o.id} className="border-t border-line align-top">
                      <td className="py-3 px-3 font-bold whitespace-nowrap tabular-nums">{o.docNo}</td>
                      <td className="py-3 px-3">
                        <span>{o.typeLabel}</span>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap tabular-nums">
                        {fmtDdMmYyyy(o.dietDate)}
                      </td>
                      <td className="py-3 px-3">
                        {o.submittedBy ? (
                          <div>
                            <div className="font-medium">{o.submittedBy.fullName}</div>
                            <div className="text-[12px] text-muted">{o.submittedBy.designation}</div>
                            <div className="text-[12px] text-muted tabular-nums">{fmtDateTime(o.submittedAt)}</div>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-3 px-3">
                        {o.approvedBy ? (
                          <div>
                            <div className="font-medium">{o.approvedBy.fullName}</div>
                            <div className="text-[12px] text-muted">{o.approvedBy.designation}</div>
                            <div className="text-[12px] text-muted tabular-nums">{fmtDateTime(o.approvedAt)}</div>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-bold whitespace-nowrap tabular-nums">
                        {fmtRs(o.totalRs)}
                      </td>
                      <td className="py-3 px-3">
                        {hasFailed ? (
                          <div className="space-y-1">
                            <span className="inline-block text-[12px] font-bold px-2 py-0.5 rounded-full bg-alert-soft text-alert">
                              Email not sent
                            </span>
                            {canResend && (
                              <div>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => onResend(o.id)}
                                  className="min-h-[32px] px-2.5 rounded-s bg-primary text-primary-ink font-bold text-[12px] disabled:opacity-50"
                                >
                                  Email not sent — Resend
                                </button>
                              </div>
                            )}
                          </div>
                        ) : o.emailSummary.sentCount > 0 ? (
                          <span className="inline-block text-[12px] font-bold px-2.5 py-0.5 rounded-full bg-ok-soft text-ok whitespace-nowrap">
                            Sent ({o.emailSummary.sentCount})
                          </span>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        {o.returnCount > 0 ? (
                          <div>
                            <button
                              type="button"
                              title={o.returnReasons.join(' | ')}
                              onClick={() => setExpandedReturnId(showReturnDetail ? null : o.id)}
                              className="inline-flex items-center gap-1 text-[12px] font-bold px-2.5 py-0.5 rounded-full bg-turmeric-soft text-[#7A5600] dark:text-turmeric underline-offset-2 hover:underline"
                            >
                              Yes ({o.returnCount})
                            </button>
                            {showReturnDetail && (
                              <div className="mt-1.5 p-2 rounded-s bg-sunken border border-line text-[12px] max-w-[240px]">
                                {o.returnReasons.map((r, i) => (
                                  <div key={i}>{r}</div>
                                ))}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className="inline-block text-[12px] font-bold px-2.5 py-0.5 rounded-full bg-sunken text-text">
                          {o.statusLabel}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={viewLoading}
                            onClick={() => openOrderView(o.id)}
                            className="min-h-[34px] px-3 rounded-s border border-line bg-surface hover:bg-sunken font-bold text-[13px]"
                          >
                            View
                          </button>
                          <a
                            href={`/api/v1/reports/order-h730a?orderId=${o.id}&format=pdf`}
                            target="_blank"
                            rel="noreferrer"
                            className="min-h-[34px] px-3 inline-flex items-center rounded-s border border-line bg-surface hover:bg-sunken font-bold text-[13px]"
                          >
                            PDF
                          </a>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Paging footer */}
          <div className="px-4 py-3 border-t border-line flex flex-wrap items-center justify-between gap-3 text-[14px]">
            <span className="text-muted">
              Showing {rows.length} of {total} approved order{total === 1 ? '' : 's'} (page {page} of {totalPages})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="min-h-[36px] px-3 rounded-s border border-line bg-surface hover:bg-sunken font-bold disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="min-h-[36px] px-3 rounded-s border border-line bg-surface hover:bg-sunken font-bold disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Read-only Order View Modal */}
      {viewOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A1411]/50"
          onClick={() => setViewOrder(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Order ${viewOrder.docNo}`}
            className="w-full max-w-[780px] max-h-[85vh] bg-surface rounded-l border border-line shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="px-6 py-4 border-b border-line flex items-center justify-between gap-4">
              <div>
                <h3 className="text-[20px] font-bold m-0">
                  {viewOrder.docNo} —{' '}
                  {viewOrder.type === 'URGENT_READY_MADE'
                    ? 'Ready-made meals (urgent)'
                    : viewOrder.type === 'EMERGENCY'
                      ? 'Emergency top-up'
                      : 'Raw provisions (Health 730 A)'}
                </h3>
                <p className="text-[14px] text-muted m-0 mt-0.5">
                  Diet date {fmtDdMmYyyy(viewOrder.dietDate)} · Window {viewOrder.window} · Status: {viewOrder.status}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewOrder(null)}
                className="min-h-[40px] px-3.5 rounded-m border border-line bg-surface hover:bg-sunken font-bold text-[14px]"
              >
                Close
              </button>
            </header>
            <div className="p-6 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[14px] bg-sunken rounded-m p-3.5">
                <div>
                  <span className="text-muted block text-[12px]">Submitted by</span>
                  <strong>
                    {viewOrder.submittedBy
                      ? `${viewOrder.submittedBy.fullName} (${viewOrder.submittedBy.designation})`
                      : '—'}
                  </strong>
                  <div className="text-[12px] text-muted">{fmtDateTime(viewOrder.submittedAt)}</div>
                </div>
                <div>
                  <span className="text-muted block text-[12px]">Approved by</span>
                  <strong>
                    {viewOrder.approvedBy
                      ? `${viewOrder.approvedBy.fullName} (${viewOrder.approvedBy.designation})`
                      : '—'}
                  </strong>
                  <div className="text-[12px] text-muted">{fmtDateTime(viewOrder.approvedAt)}</div>
                </div>
              </div>

              <div className="overflow-x-auto border border-line rounded-m">
                {viewOrder.type === 'URGENT_READY_MADE' ? (
                  <table className="w-full border-collapse text-[14px]">
                    <thead>
                      <tr className="bg-sunken text-muted text-[13px]">
                        <th className="py-2 px-3 text-left">Ward</th>
                        <th className="py-2 px-3 text-left">Meal slot</th>
                        <th className="py-2 px-3 text-left">Packet / Extra</th>
                        <th className="py-2 px-3 text-right">Qty</th>
                        <th className="py-2 px-3 text-right">Cost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {viewOrder.readyMadeLines.map((l) => (
                        <tr key={l.id} className="border-t border-line">
                          <td className="py-2 px-3">{l.ward.name}</td>
                          <td className="py-2 px-3">{l.mealSlot}</td>
                          <td className="py-2 px-3">{l.packetType.name}</td>
                          <td className="py-2 px-3 text-right font-bold tabular-nums">{l.qty}</td>
                          <td className="py-2 px-3 text-right tabular-nums">{fmtRs(l.qty * Number(l.unitPrice))}</td>
                        </tr>
                      ))}
                      {viewOrder.readyMadeExtras.map((e) => (
                        <tr key={e.id} className="border-t border-line">
                          <td className="py-2 px-3">Hospital total</td>
                          <td className="py-2 px-3">EXTRA</td>
                          <td className="py-2 px-3">{e.standbyExtraItem.name}</td>
                          <td className="py-2 px-3 text-right font-bold tabular-nums">
                            {e.qty} {e.standbyExtraItem.unit}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums">{fmtRs(e.qty * Number(e.unitPrice))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full border-collapse text-[14px]">
                    <thead>
                      <tr className="bg-sunken text-muted text-[13px]">
                        <th className="py-2 px-3 text-left">Supplier</th>
                        <th className="py-2 px-3 text-left">Item</th>
                        <th className="py-2 px-3 text-right">Order qty</th>
                        <th className="py-2 px-3 text-right">Est. cost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {viewOrder.lines.map((l) => (
                        <tr key={l.id} className="border-t border-line">
                          <td className="py-2 px-3 text-muted">{l.supplier.name}</td>
                          <td className="py-2 px-3">
                            {l.foodItem.name}
                            {l.procurementBoardRef && (
                              <span className="block text-[12px] text-muted">
                                Ref: {l.procurementBoardRef}
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right font-bold tabular-nums">
                            {l.orderUnit === 'kg' ? Number(l.orderQty).toFixed(2) : Number(l.orderQty)} {l.orderUnit}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums">
                            {fmtRs(Number(l.orderQty) * Number(l.unitPrice))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
            <footer className="px-6 py-3.5 border-t border-line flex justify-end gap-2">
              <a
                href={`/api/v1/reports/order-h730a?orderId=${viewOrder.id}&format=pdf`}
                target="_blank"
                rel="noreferrer"
                className="min-h-[40px] px-4 inline-flex items-center rounded-m bg-primary text-primary-ink font-bold text-[14px]"
              >
                Open PDF
              </a>
            </footer>
          </div>
        </div>
      )}
    </section>
  );
}
