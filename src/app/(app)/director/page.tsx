'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';

interface DirectorOrderRow {
  id: string;
  docNo: string;
  dietDate: string;
  type: string;
  status: string;
  lineCount: number;
  totalRs: number;
  approvedByName: string | null;
  suppliers: string[];
}

interface DirectorVendorRow {
  supplierId: string;
  code: string;
  supplierName: string;
  orderChannel: string;
  phone: string | null;
  email: string | null;
  agreementRef: string | null;
  agreementStart: string | null;
  agreementEnd: string | null;
  agreedAmountRs: number | null;
  ordersCount: number;
  orderedRs: number;
  shortageRs: number;
  netPayableRs: number;
  billsCount: number;
  billedRs: number;
  unpaidBillsCount: number;
  avgRating: number | null;
  reviewsCount: number;
  openComplaints: number;
  resolvedComplaints: number;
  utilizationPct: number | null;
}

interface DirectorPayload {
  date: string;
  month: string;
  year: string;
  suppliers: Array<{ id: string; name: string }>;
  daily: {
    source: 'SNAPSHOT' | 'LIVE' | 'NONE';
    totalPatients: number;
    hospitalDiets: number;
    homeFood: number;
    noDiet: number;
    dietsByType: Array<{ code: string; name: string; count: number }>;
    wardBreakdown: Array<{
      wardCode: string;
      wardName: string;
      total: number;
      hospitalDiets: number;
      homeFood: number;
      noDiet: number;
    }>;
    orders: DirectorOrderRow[];
    monthDailySummary: Array<{
      dietDate: string;
      ordersCount: number;
      orderDocs: string[];
      totalRs: number;
      approvedByNames: string[];
    }>;
  };
  monthly: {
    totals: {
      uniqueOrdersCount: number;
      orderedRs: number;
      shortageRs: number;
      billedRs: number;
      unpaidBillsCount: number;
      openComplaints: number;
      resolvedComplaints: number;
    };
    vendors: DirectorVendorRow[];
  };
  yearly: {
    totals: {
      uniqueOrdersCount: number;
      orderedRs: number;
      shortageRs: number;
      agreedTotalRs: number;
      openComplaints: number;
      resolvedComplaints: number;
    };
    monthsBreakdown: Array<{
      month: string;
      ordersCount: number;
      orderedRs: number;
      shortageRs: number;
      approvedByNames: string[];
    }>;
    vendors: DirectorVendorRow[];
  };
}

function fmtRs(n: number) {
  return `Rs. ${n.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtMonthLabel(ym: string) {
  const [y, m] = ym.split('-');
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${names[(parseInt(m || '1', 10) || 1) - 1]} ${y}`;
}

export default function HospitalDirectorPage() {
  const todayStr = new Date().toISOString().slice(0, 10);
  const [tab, setTab] = useState<'daily' | 'monthly' | 'yearly'>('daily');
  const [date, setDate] = useState(todayStr);
  const [month, setMonth] = useState(todayStr.slice(0, 7));
  const [year, setYear] = useState(todayStr.slice(0, 4));
  const [supplierId, setSupplierId] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState('ALL');
  const [data, setData] = useState<DirectorPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ date, month, year });
      if (supplierId) qs.set('supplierId', supplierId);
      const res = await fetch(`/api/v1/director?${qs.toString()}`, { cache: 'no-store' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(d.error?.message || 'Could not load Hospital Director summary.');
        return;
      }
      setData(d);
    } catch {
      setError('Could not reach the server. Try again.');
    } finally {
      setLoading(false);
    }
  }, [date, month, year, supplierId]);

  useEffect(() => {
    load();
  }, [load]);

  const filteredDayOrders = (data?.daily.orders ?? []).filter(
    (o) => orderStatusFilter === 'ALL' || o.status === orderStatusFilter,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold mb-1">Hospital Director Panel</h1>
          <p className="text-muted m-0">
            Per-day diet &amp; order approvals, monthly and yearly spending summaries, and vendor details.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 no-print">
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[42px] px-4 rounded-m border border-line bg-surface hover:bg-sunken font-bold text-[14px]"
          >
            Print summary
          </button>
          <Link
            href="/reports"
            className="min-h-[42px] px-4 inline-flex items-center rounded-m bg-primary text-primary-ink font-bold text-[14px]"
          >
            All circular reports
          </Link>
        </div>
      </div>

      {/* Filters bar */}
      <div className="flex flex-wrap items-end gap-3 bg-surface border border-line rounded-l p-4 no-print">
        <div className="flex flex-col gap-1">
          <label htmlFor="dir-date" className="text-[12px] font-bold text-muted">
            Day
          </label>
          <input
            id="dir-date"
            type="date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              if (e.target.value.length >= 7) {
                setMonth(e.target.value.slice(0, 7));
                setYear(e.target.value.slice(0, 4));
              }
            }}
            className="min-h-[40px] px-3 rounded-s border border-line bg-surface text-[14px]"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="dir-month" className="text-[12px] font-bold text-muted">
            Month
          </label>
          <input
            id="dir-month"
            type="month"
            value={month}
            onChange={(e) => {
              setMonth(e.target.value);
              if (e.target.value.length >= 4) setYear(e.target.value.slice(0, 4));
            }}
            className="min-h-[40px] px-3 rounded-s border border-line bg-surface text-[14px]"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="dir-year" className="text-[12px] font-bold text-muted">
            Year
          </label>
          <select
            id="dir-year"
            value={year}
            onChange={(e) => setYear(e.target.value)}
            className="min-h-[40px] px-3 rounded-s border border-line bg-surface text-[14px]"
          >
            {['2025', '2026', '2027'].map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1 min-w-[200px]">
          <label htmlFor="dir-vendor" className="text-[12px] font-bold text-muted">
            Vendor
          </label>
          <select
            id="dir-vendor"
            value={supplierId}
            onChange={(e) => setSupplierId(e.target.value)}
            className="min-h-[40px] px-3 rounded-s border border-line bg-surface text-[14px]"
          >
            <option value="">All vendors</option>
            {(data?.suppliers ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        {tab === 'daily' && (
          <div className="flex flex-col gap-1">
            <label htmlFor="dir-status" className="text-[12px] font-bold text-muted">
              Order status
            </label>
            <select
              id="dir-status"
              value={orderStatusFilter}
              onChange={(e) => setOrderStatusFilter(e.target.value)}
              className="min-h-[40px] px-3 rounded-s border border-line bg-surface text-[14px]"
            >
              <option value="ALL">All statuses</option>
              <option value="DRAFT">Draft</option>
              <option value="SUBMITTED">Submitted</option>
              <option value="APPROVED">Approved</option>
              <option value="SENT">Sent</option>
              <option value="RECEIVING">Receiving</option>
              <option value="CLOSED">Closed</option>
            </select>
          </div>
        )}
        {(supplierId !== '' || orderStatusFilter !== 'ALL') && (
          <button
            type="button"
            onClick={() => {
              setSupplierId('');
              setOrderStatusFilter('ALL');
            }}
            className="min-h-[40px] px-3.5 rounded-s border border-line bg-surface hover:bg-sunken font-bold text-[13px]"
          >
            Clear
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 no-print">
        {(
          [
            ['daily', `Per-day summary (${date})`],
            ['monthly', `Monthly summary & vendors (${fmtMonthLabel(month)})`],
            ['yearly', `Yearly summary & vendors (${year})`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`min-h-[42px] px-4 rounded-m font-bold text-[14px] border ${
              tab === k ? 'bg-primary text-primary-ink border-primary' : 'bg-surface border-line hover:bg-sunken'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="h-56 bg-surface border border-line rounded-l animate-pulse" />
      ) : error ? (
        <div role="alert" className="bg-alert-soft border border-alert rounded-l p-5 flex items-center justify-between gap-4">
          <span className="text-alert font-bold">{error}</span>
          <button
            type="button"
            onClick={load}
            className="min-h-[40px] px-4 rounded-m bg-primary text-primary-ink font-bold"
          >
            Retry
          </button>
        </div>
      ) : data && tab === 'daily' ? (
        <div className="space-y-6">
          {/* Daily KPI tiles */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-surface border border-line rounded-l p-4">
              <span className="text-[13px] text-muted block">Total patients ({date})</span>
              <strong className="text-[28px] tabular-nums">{data.daily.totalPatients}</strong>
              <span className="text-[12px] text-muted block mt-0.5">
                Source: {data.daily.source === 'SNAPSHOT' ? 'Frozen cut-off snapshot' : data.daily.source === 'LIVE' ? 'Current ward census' : 'No snapshot'}
              </span>
            </div>
            <div className="bg-surface border border-line rounded-l p-4">
              <span className="text-[13px] text-muted block">Hospital diets</span>
              <strong className="text-[28px] text-primary tabular-nums">{data.daily.hospitalDiets}</strong>
            </div>
            <div className="bg-surface border border-line rounded-l p-4">
              <span className="text-[13px] text-muted block">Home food (N/D)</span>
              <strong className="text-[28px] tabular-nums">{data.daily.homeFood}</strong>
            </div>
            <div className="bg-surface border border-line rounded-l p-4">
              <span className="text-[13px] text-muted block">Without diet</span>
              <strong className={`text-[28px] tabular-nums ${data.daily.noDiet > 0 ? 'text-alert' : ''}`}>
                {data.daily.noDiet}
              </strong>
            </div>
          </div>

          {/* Orders & Who Approved (selected day) */}
          <section className="space-y-3">
            <h2 className="text-[20px] font-bold m-0">Orders &amp; approvals on {date}</h2>
            <div className="overflow-x-auto border border-line rounded-l bg-surface">
              <table className="w-full border-collapse text-[14px]">
                <thead>
                  <tr className="bg-sunken text-muted text-[13px] text-left">
                    <th className="py-2.5 px-4">Order no.</th>
                    <th className="py-2.5 px-4">Type</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4">Vendors</th>
                    <th className="py-2.5 px-4 text-right">Total (Rs.)</th>
                    <th className="py-2.5 px-4">Approved by</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredDayOrders.length === 0 ? (
                    <tr className="border-t border-line">
                      <td colSpan={6} className="py-4 px-4 text-muted">
                        No orders recorded for {date}.
                      </td>
                    </tr>
                  ) : (
                    filteredDayOrders.map((o) => (
                      <tr key={o.id} className="border-t border-line">
                        <td className="py-2.5 px-4 font-bold font-mono">{o.docNo}</td>
                        <td className="py-2.5 px-4">
                          {o.type === 'URGENT_READY_MADE' ? 'Ready-made (Urgent)' : 'Raw provisions (730 A)'}
                        </td>
                        <td className="py-2.5 px-4">
                          <span className="text-[12px] font-bold px-2.5 py-0.5 rounded-full bg-sunken">
                            {o.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-muted">
                          {o.suppliers.length > 0 ? o.suppliers.join(', ') : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right tabular-nums font-bold">{fmtRs(o.totalRs)}</td>
                        <td className="py-2.5 px-4 font-bold text-primary">
                          {o.approvedByName || 'Pending approval'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Diets by type */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-3">
              <h2 className="text-[20px] font-bold m-0">Diets by type ({date})</h2>
              <div className="overflow-x-auto border border-line rounded-l bg-surface">
                <table className="w-full border-collapse text-[14px]">
                  <thead>
                    <tr className="bg-sunken text-muted text-[13px] text-left">
                      <th className="py-2.5 px-4">Code</th>
                      <th className="py-2.5 px-4">Diet type</th>
                      <th className="py-2.5 px-4 text-right">Patients</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.daily.dietsByType.length === 0 ? (
                      <tr className="border-t border-line">
                        <td colSpan={3} className="py-4 px-4 text-muted">
                          No diet counts recorded for {date}.
                        </td>
                      </tr>
                    ) : (
                      data.daily.dietsByType.map((d) => (
                        <tr key={d.code} className="border-t border-line">
                          <td className="py-2 px-4 font-bold">{d.code}</td>
                          <td className="py-2 px-4">{d.name}</td>
                          <td className="py-2 px-4 text-right font-bold tabular-nums">{d.count}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-3">
              <h2 className="text-[20px] font-bold m-0">Per-day order &amp; approval log ({fmtMonthLabel(month)})</h2>
              <div className="overflow-x-auto border border-line rounded-l bg-surface">
                <table className="w-full border-collapse text-[14px]">
                  <thead>
                    <tr className="bg-sunken text-muted text-[13px] text-left">
                      <th className="py-2.5 px-4">Date</th>
                      <th className="py-2.5 px-4">Orders</th>
                      <th className="py-2.5 px-4 text-right">Total (Rs.)</th>
                      <th className="py-2.5 px-4">Approved by</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.daily.monthDailySummary.length === 0 ? (
                      <tr className="border-t border-line">
                        <td colSpan={4} className="py-4 px-4 text-muted">
                          No orders in {fmtMonthLabel(month)}.
                        </td>
                      </tr>
                    ) : (
                      data.daily.monthDailySummary.map((row) => (
                        <tr key={row.dietDate} className="border-t border-line">
                          <td className="py-2 px-4 tabular-nums font-bold">{row.dietDate}</td>
                          <td className="py-2 px-4 text-muted text-[13px]">{row.orderDocs.join(', ')}</td>
                          <td className="py-2 px-4 text-right tabular-nums font-bold">{fmtRs(row.totalRs)}</td>
                          <td className="py-2 px-4 font-bold text-primary">
                            {row.approvedByNames.length > 0 ? row.approvedByNames.join(', ') : '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </div>
      ) : data && tab === 'monthly' ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-surface border border-line rounded-l p-4">
              <span className="text-[13px] text-muted block">Committed orders</span>
              <strong className="text-[28px] tabular-nums">{data.monthly.totals.uniqueOrdersCount}</strong>
            </div>
            <div className="bg-surface border border-line rounded-l p-4">
              <span className="text-[13px] text-muted block">Monthly spend</span>
              <strong className="text-[24px] text-primary tabular-nums">{fmtRs(data.monthly.totals.orderedRs)}</strong>
            </div>
            <div className="bg-surface border border-line rounded-l p-4">
              <span className="text-[13px] text-muted block">Shortages (Health 945)</span>
              <strong className="text-[24px] tabular-nums">{fmtRs(data.monthly.totals.shortageRs)}</strong>
            </div>
            <div className="bg-surface border border-line rounded-l p-4">
              <span className="text-[13px] text-muted block">Bills unpaid / Complaints</span>
              <strong className="text-[24px] tabular-nums">
                {data.monthly.totals.unpaidBillsCount} / {data.monthly.totals.openComplaints} open
              </strong>
            </div>
          </div>

          <section className="space-y-3">
            <h2 className="text-[20px] font-bold m-0">Monthly vendor summary ({fmtMonthLabel(month)})</h2>
            <div className="overflow-x-auto border border-line rounded-l bg-surface">
              <table className="w-full border-collapse text-[14px]">
                <thead>
                  <tr className="bg-sunken text-muted text-[13px] text-left">
                    <th className="py-2.5 px-3">Vendor &amp; agreement</th>
                    <th className="py-2.5 px-3 text-right">Orders</th>
                    <th className="py-2.5 px-3 text-right">Ordered (Rs.)</th>
                    <th className="py-2.5 px-3 text-right">Shortage deduct.</th>
                    <th className="py-2.5 px-3 text-right">Billed / Unpaid</th>
                    <th className="py-2.5 px-3">Rating &amp; complaints</th>
                  </tr>
                </thead>
                <tbody>
                  {data.monthly.vendors.map((v) => (
                    <tr key={v.supplierId} className="border-t border-line align-top">
                      <td className="py-2.5 px-3">
                        <strong className="block">{v.supplierName}</strong>
                        <span className="text-[12px] text-muted">
                          {v.agreementRef ? `${v.agreementRef} (to ${v.agreementEnd})` : 'No active agreement'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{v.ordersCount}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-bold">{fmtRs(v.orderedRs)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-alert">
                        {v.shortageRs > 0 ? `-${fmtRs(v.shortageRs)}` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {v.billsCount > 0 ? (
                          <>
                            <div>{fmtRs(v.billedRs)}</div>
                            <span className="text-[12px] text-muted">
                              {v.unpaidBillsCount > 0 ? `${v.unpaidBillsCount} unpaid` : 'Paid'}
                            </span>
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-[13px]">
                        <div>{v.avgRating !== null ? `★ ${v.avgRating} (${v.reviewsCount})` : 'No ratings'}</div>
                        <span className="text-[12px] text-muted">
                          {v.openComplaints} open · {v.resolvedComplaints} resolved
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : data ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-surface border border-line rounded-l p-4">
              <span className="text-[13px] text-muted block">Yearly committed orders ({year})</span>
              <strong className="text-[28px] tabular-nums">{data.yearly.totals.uniqueOrdersCount}</strong>
            </div>
            <div className="bg-surface border border-line rounded-l p-4">
              <span className="text-[13px] text-muted block">Yearly diet spend</span>
              <strong className="text-[24px] text-primary tabular-nums">{fmtRs(data.yearly.totals.orderedRs)}</strong>
            </div>
            <div className="bg-surface border border-line rounded-l p-4">
              <span className="text-[13px] text-muted block">Yearly shortages (Health 945)</span>
              <strong className="text-[24px] tabular-nums">{fmtRs(data.yearly.totals.shortageRs)}</strong>
            </div>
            <div className="bg-surface border border-line rounded-l p-4">
              <span className="text-[13px] text-muted block">Total contracted value</span>
              <strong className="text-[24px] tabular-nums">{fmtRs(data.yearly.totals.agreedTotalRs)}</strong>
            </div>
          </div>

          <section className="space-y-3">
            <h2 className="text-[20px] font-bold m-0">Yearly vendor summary ({year})</h2>
            <div className="overflow-x-auto border border-line rounded-l bg-surface">
              <table className="w-full border-collapse text-[14px]">
                <thead>
                  <tr className="bg-sunken text-muted text-[13px] text-left">
                    <th className="py-2.5 px-3">Vendor &amp; contract</th>
                    <th className="py-2.5 px-3 text-right">Agreed value</th>
                    <th className="py-2.5 px-3 text-right">YTD ordered</th>
                    <th className="py-2.5 px-3 text-right">Used %</th>
                    <th className="py-2.5 px-3 text-right">YTD shortages</th>
                    <th className="py-2.5 px-3">Rating &amp; complaints</th>
                  </tr>
                </thead>
                <tbody>
                  {data.yearly.vendors.map((v) => (
                    <tr key={v.supplierId} className="border-t border-line align-top">
                      <td className="py-2.5 px-3">
                        <strong className="block">{v.supplierName}</strong>
                        <span className="text-[12px] text-muted">
                          {v.agreementRef
                            ? `${v.agreementRef} · ${v.agreementStart} to ${v.agreementEnd}`
                            : 'No agreement recorded'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {v.agreedAmountRs !== null ? fmtRs(v.agreedAmountRs) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-bold">{fmtRs(v.orderedRs)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {v.utilizationPct !== null ? `${v.utilizationPct}%` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-alert">
                        {v.shortageRs > 0 ? `-${fmtRs(v.shortageRs)}` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-[13px]">
                        <div>{v.avgRating !== null ? `★ ${v.avgRating} (${v.reviewsCount})` : 'No ratings'}</div>
                        <span className="text-[12px] text-muted">
                          {v.openComplaints} open · {v.resolvedComplaints} resolved
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-[20px] font-bold m-0">Month-by-month breakdown ({year})</h2>
            <div className="overflow-x-auto border border-line rounded-l bg-surface">
              <table className="w-full border-collapse text-[14px]">
                <thead>
                  <tr className="bg-sunken text-muted text-[13px] text-left">
                    <th className="py-2.5 px-4">Month</th>
                    <th className="py-2.5 px-4 text-right">Orders</th>
                    <th className="py-2.5 px-4 text-right">Total ordered (Rs.)</th>
                    <th className="py-2.5 px-4 text-right">Shortages (Rs.)</th>
                    <th className="py-2.5 px-4">Approved by</th>
                  </tr>
                </thead>
                <tbody>
                  {data.yearly.monthsBreakdown.map((m) => (
                    <tr key={m.month} className="border-t border-line">
                      <td className="py-2 px-4 font-bold">{fmtMonthLabel(m.month)}</td>
                      <td className="py-2 px-4 text-right tabular-nums">{m.ordersCount}</td>
                      <td className="py-2 px-4 text-right tabular-nums font-bold">{fmtRs(m.orderedRs)}</td>
                      <td className="py-2 px-4 text-right tabular-nums">
                        {m.shortageRs > 0 ? fmtRs(m.shortageRs) : '—'}
                      </td>
                      <td className="py-2 px-4 text-muted">
                        {m.approvedByNames.length > 0 ? m.approvedByNames.join(', ') : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
