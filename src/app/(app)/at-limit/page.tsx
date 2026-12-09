'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useApp } from '@/components/AppShell';

interface SuggestedSubstitute {
  name: string;
  foodItemId: string | null;
  serial: string | null;
  unitPriceRs: number | null;
  note: string;
}

interface AtLimitRow {
  foodItemId: string;
  serial: string;
  name: string;
  groupNo: string;
  groupName: string;
  orderUnit: string;
  unitPriceRs: number;
  monthlyBudgetRs: number | null;
  yearlyBudgetRs: number | null;
  minRemainingRs: number | null;
  mtdQtyUsed: number;
  mtdSpentRs: number;
  ytdQtyUsed: number;
  ytdSpentRs: number;
  activeAgreement?: {
    id: string;
    supplierName: string;
    reference: string;
    endDate: string;
  } | null;
  noAgreementBlocked?: boolean;
  availability: {
    status: 'AVAILABLE' | 'LOW' | 'BLOCKED';
    blocked: boolean;
    blockReason: string | null;
    monthlyRemainingRs: number | null;
    yearlyRemainingRs: number | null;
  };
  suggestedSubstitutes: SuggestedSubstitute[];
}

function fmtRs(n: number | null | undefined) {
  if (n === null || n === undefined) return '—';
  return `Rs. ${n.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function ItemsAtLimitPage() {
  const { user } = useApp();
  const canEditLimits = user.roles.includes('CLERK') || user.roles.includes('ADMIN');

  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [filterMode, setFilterMode] = useState<'BLOCKED' | 'LOW' | 'BOTH'>('BLOCKED');
  const [searchQ, setSearchQ] = useState('');
  const [items, setItems] = useState<AtLimitRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ month, onlyConfigured: 'false' });
      const res = await fetch(`/api/v1/limits?${qs.toString()}`, { cache: 'no-store' });
      if (res.ok) {
        const d = await res.json();
        setItems(d.items || []);
      }
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    load();
  }, [load]);

  const blockedItems = useMemo(() => items.filter((i) => i.availability.blocked), [items]);
  const lowItems = useMemo(() => items.filter((i) => !i.availability.blocked && i.availability.status === 'LOW'), [items]);

  const visibleItems = useMemo(() => {
    const base =
      filterMode === 'BLOCKED'
        ? blockedItems
        : filterMode === 'LOW'
          ? lowItems
          : [...blockedItems, ...lowItems];
    const q = searchQ.trim().toLowerCase();
    if (!q) return base;
    return base.filter((i) => {
      const hay = `${i.name} ${i.serial} ${i.groupName} ${i.activeAgreement?.supplierName || ''} ${i.availability.blockReason || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [blockedItems, lowItems, filterMode, searchQ]);

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-3 mb-1">
        <h1 className="text-[28px] font-bold m-0">Items at limit</h1>
        {canEditLimits && (
          <Link
            href="/limits"
            className="min-h-[40px] px-4 inline-flex items-center rounded-m border border-line bg-surface hover:bg-sunken font-bold text-[14px]"
          >
            Manage budget &amp; limits
          </Link>
        )}
      </div>
      <p className="text-muted mb-5">
        Items that have reached their allocated monthly or yearly budget limit are automatically removed from ordering and Medical Officer extra selection. Once an item hits its limit, it cannot be ordered above that limit.
      </p>

      {blockedItems.length > 0 ? (
        <div className="flex flex-wrap items-center gap-5 bg-alert-soft border border-alert/40 rounded-l p-5 mb-6">
          <div className="text-[48px] font-bold leading-none text-alert tabular-nums">{blockedItems.length}</div>
          <div className="flex-1 min-w-[240px]">
            <strong className="text-[17px] block text-alert">
              item{blockedItems.length > 1 ? 's are' : ' is'} at the limit and excluded from ordering.
            </strong>
            <p className="m-0 text-[15px] mt-0.5">
              These items cannot be selected by Medical Officers or included in provisions orders. Use the available Schedule 1 substitutes listed below instead.
              {lowItems.length > 0 ? ` (${lowItems.length} more item(s) are nearing their limit at ≥ 90%.)` : ''}
            </p>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-5 bg-ok-soft rounded-l p-5 mb-6">
          <div className="text-[44px] font-bold leading-none text-ok">✓</div>
          <p className="m-0 text-[17px]">
            <strong>No items have hit their limit for {month}.</strong>
            <br />
            {lowItems.length > 0
              ? `${lowItems.length} item(s) are currently at ≥ 90% of allocation.`
              : 'All configured items have budget remaining and are available for selection and ordering.'}
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3 bg-surface border border-line rounded-l p-3.5 mb-5">
        <div className="flex flex-col gap-1">
          <label htmlFor="atlim-month" className="text-[12px] font-bold text-muted">
            Month
          </label>
          <input
            id="atlim-month"
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="min-h-[40px] px-3 rounded-s border border-line bg-surface text-[14px]"
          />
        </div>

        <div className="flex flex-col gap-1 flex-1 min-w-[200px]">
          <label htmlFor="atlim-search" className="text-[12px] font-bold text-muted">
            Search items
          </label>
          <input
            id="atlim-search"
            type="search"
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            placeholder="Item name, serial, group, supplier, reason…"
            className="min-h-[40px] px-3 rounded-s border border-line bg-surface text-[14px]"
          />
        </div>

        <div className="inline-flex rounded-m border border-line overflow-hidden" role="group" aria-label="Filter limit status">
          <button
            type="button"
            aria-pressed={filterMode === 'BLOCKED'}
            onClick={() => setFilterMode('BLOCKED')}
            className={`min-h-[40px] px-3.5 text-[14px] ${
              filterMode === 'BLOCKED' ? 'bg-primary text-primary-ink font-bold' : 'bg-surface hover:bg-sunken'
            }`}
          >
            At limit ({blockedItems.length})
          </button>
          <button
            type="button"
            aria-pressed={filterMode === 'LOW'}
            onClick={() => setFilterMode('LOW')}
            className={`min-h-[40px] px-3.5 text-[14px] ${
              filterMode === 'LOW' ? 'bg-primary text-primary-ink font-bold' : 'bg-surface hover:bg-sunken'
            }`}
          >
            Low ≥ 90% ({lowItems.length})
          </button>
          <button
            type="button"
            aria-pressed={filterMode === 'BOTH'}
            onClick={() => setFilterMode('BOTH')}
            className={`min-h-[40px] px-3.5 text-[14px] ${
              filterMode === 'BOTH' ? 'bg-primary text-primary-ink font-bold' : 'bg-surface hover:bg-sunken'
            }`}
          >
            All flagged ({blockedItems.length + lowItems.length})
          </button>
        </div>
      </div>

      {loading ? (
        <div className="h-56 bg-surface border border-line rounded-l animate-pulse" />
      ) : visibleItems.length === 0 ? (
        <div className="bg-surface border border-line rounded-l p-6 text-muted text-[15px]">
          No items match this filter for {month}.
        </div>
      ) : (
        <div className="overflow-x-auto border border-line rounded-l bg-surface">
          <table className="w-full border-collapse text-[14px]">
            <thead>
              <tr className="bg-sunken text-muted text-[13px] text-left">
                <th className="py-2.5 px-4">Item</th>
                <th className="py-2.5 px-3">Why not available</th>
                <th className="py-2.5 px-3 text-right">Delivered / Spent</th>
                <th className="py-2.5 px-3 text-right">Allocated budget</th>
                <th className="py-2.5 px-3">Supplier</th>
                <th className="py-2.5 px-4">Available Schedule 1 substitutes</th>
              </tr>
            </thead>
            <tbody>
              {visibleItems.map((it) => {
                const isBlocked = it.availability.blocked;
                return (
                  <tr
                    key={it.foodItemId}
                    className={`border-t border-line align-top ${isBlocked ? 'bg-alert-soft/50' : 'bg-turmeric-soft/40'}`}
                  >
                    <td className="py-3 px-4 min-w-[180px]">
                      <strong className="block text-[15px]">{it.name}</strong>
                      <span className="text-[12px] text-muted">
                        {it.serial} · {it.groupName}
                        {it.unitPriceRs > 0 ? ` · ${fmtRs(it.unitPriceRs)}/${it.orderUnit}` : ''}
                      </span>
                    </td>
                    <td className="py-3 px-3 min-w-[230px]">
                      <span
                        className={`inline-block text-[12px] font-bold px-2.5 py-0.5 rounded-full mb-1 ${
                          isBlocked ? 'bg-alert text-white' : 'bg-turmeric text-white'
                        }`}
                      >
                        {isBlocked
                          ? it.noAgreementBlocked
                            ? 'No supplier agreement'
                            : 'Limit reached — excluded'
                          : 'Low budget (≥ 90%)'}
                      </span>
                      <div className={`text-[13px] ${isBlocked ? 'text-alert font-medium' : 'text-muted'}`}>
                        {it.availability.blockReason ||
                          (it.availability.monthlyRemainingRs !== null
                            ? `Remaining monthly budget: ${fmtRs(it.availability.monthlyRemainingRs)}`
                            : 'Nearing allocated budget limit')}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap text-[13px]">
                      <div>
                        <strong>MTD:</strong> {it.mtdQtyUsed} {it.orderUnit} → {fmtRs(it.mtdSpentRs)}
                      </div>
                      <div className="text-muted">
                        <strong>YTD:</strong> {it.ytdQtyUsed} {it.orderUnit} → {fmtRs(it.ytdSpentRs)}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap text-[13px]">
                      <div>
                        <strong>Monthly:</strong> {fmtRs(it.monthlyBudgetRs)}
                      </div>
                      <div className="text-muted">
                        <strong>Yearly:</strong> {fmtRs(it.yearlyBudgetRs)}
                      </div>
                      {it.availability.monthlyRemainingRs !== null && (
                        <div className={isBlocked ? 'text-alert font-bold' : 'text-muted'}>
                          Rem: {fmtRs(it.availability.monthlyRemainingRs)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-[13px] min-w-[140px]">
                      {it.activeAgreement ? (
                        <div>
                          <div className="font-medium">{it.activeAgreement.supplierName}</div>
                          <div className="text-[12px] text-muted">{it.activeAgreement.reference}</div>
                        </div>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 min-w-[180px]">
                      {it.suggestedSubstitutes.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {it.suggestedSubstitutes.map((s) => (
                            <span
                              key={s.name}
                              className="inline-block text-[12px] font-bold px-2.5 py-0.5 rounded-full bg-ok-soft text-ok"
                            >
                              {s.name}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-muted text-[13px]">No nominated substitute</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
