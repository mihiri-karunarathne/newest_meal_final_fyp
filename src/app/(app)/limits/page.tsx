'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useApp } from '@/components/AppShell';
import { computeAutoYearlyFromMonthly } from '@/lib/quotation-csv';

interface SuggestedSubstitute {
  name: string;
  foodItemId: string | null;
  serial: string | null;
  unitPriceRs: number | null;
  note: string;
}

interface LimitItemRow {
  foodItemId: string;
  serial: string;
  name: string;
  groupNo: string;
  groupName: string;
  orderUnit: string;
  unitPriceRs: number;
  monthlyQtyLimit: number | null;
  monthlyBudgetRs: number | null;
  yearlyQtyLimit: number | null;
  yearlyBudgetRs: number | null;
  minRemainingRs: number | null;
  mtdQtyUsed: number;
  mtdSpentRs: number;
  ytdQtyUsed: number;
  ytdSpentRs: number;
  activeAgreement?: {
    id: string;
    supplierId: string;
    supplierName: string;
    reference: string;
    startDate: string;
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

interface EditDraft {
  unitPriceRs: string;
  budgetRs: string;
  yearlyBudgetRs: string;
  yearlyManual: boolean;
  minRemainingRs: string;
}

function fmtRs(n: number | null) {
  if (n === null) return '—';
  return `Rs. ${n.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function BudgetLimitsPage() {
  const { user, toast } = useApp();
  const canEdit = user.roles.includes('CLERK') || user.roles.includes('ADMIN');

  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [query, setQuery] = useState('');
  const [onlyConfigured, setOnlyConfigured] = useState(true);
  const [items, setItems] = useState<LimitItemRow[]>([]);
  const [blockedCount, setBlockedCount] = useState(0);
  const [lowCount, setLowCount] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, EditDraft>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        month,
        onlyConfigured: String(onlyConfigured && !query.trim()),
        ...(query.trim() ? { q: query.trim() } : {}),
      });
      const res = await fetch(`/api/v1/limits?${qs.toString()}`, { cache: 'no-store' });
      if (res.ok) {
        const d = await res.json();
        setItems(d.items || []);
        setBlockedCount(d.blockedCount || 0);
        setLowCount(d.lowCount || 0);
      }
    } finally {
      setLoading(false);
    }
  }, [month, onlyConfigured, query]);

  useEffect(() => {
    load();
  }, [load]);

  const getDraft = (item: LimitItemRow): EditDraft =>
    drafts[item.foodItemId] ?? {
      unitPriceRs: item.unitPriceRs > 0 ? String(item.unitPriceRs) : '',
      budgetRs: item.monthlyBudgetRs !== null ? String(item.monthlyBudgetRs) : '',
      yearlyBudgetRs:
        item.yearlyBudgetRs !== null
          ? String(item.yearlyBudgetRs)
          : item.monthlyBudgetRs !== null
            ? computeAutoYearlyFromMonthly(String(item.monthlyBudgetRs))
            : '',
      yearlyManual:
        item.yearlyBudgetRs !== null &&
        item.monthlyBudgetRs !== null &&
        Math.abs(item.yearlyBudgetRs - item.monthlyBudgetRs * 12) > 0.01,
      minRemainingRs: item.minRemainingRs !== null ? String(item.minRemainingRs) : '500',
    };

  const setField = (item: LimitItemRow, field: 'unitPriceRs' | 'budgetRs' | 'yearlyBudgetRs' | 'minRemainingRs', value: string) => {
    const cur = getDraft(item);
    const next: EditDraft = { ...cur, [field]: value };
    if (field === 'budgetRs' && !cur.yearlyManual) {
      next.yearlyBudgetRs = computeAutoYearlyFromMonthly(value);
    }
    if (field === 'yearlyBudgetRs') {
      next.yearlyManual = value.trim() !== '';
    }
    setDrafts((prev) => ({ ...prev, [item.foodItemId]: next }));
  };

  const saveRow = async (item: LimitItemRow) => {
    const d = getDraft(item);
    setSavingId(item.foodItemId);
    try {
      const budgetVal = d.budgetRs.trim() ? parseFloat(d.budgetRs) : null;
      const yearlyVal = d.yearlyBudgetRs.trim()
        ? parseFloat(d.yearlyBudgetRs)
        : budgetVal !== null && budgetVal > 0
          ? Math.round(budgetVal * 12 * 100) / 100
          : null;
      const res = await fetch('/api/v1/limits', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          month,
          foodItemId: item.foodItemId,
          qty: 0,
          budgetRs: budgetVal,
          yearlyBudgetRs: yearlyVal,
          minRemainingRs: d.minRemainingRs.trim() ? parseFloat(d.minRemainingRs) : null,
          unitPriceRs: d.unitPriceRs.trim() ? parseFloat(d.unitPriceRs) : null,
        }),
      });
      const out = await res.json();
      if (!res.ok) {
        toast(out.error?.message || 'Could not save budget limit', 'error');
        return;
      }
      const blocked = out.item?.availability?.blocked;
      toast(
        blocked
          ? `Saved ${item.name} — now hard-blocked for doctors (no funds remaining above threshold)`
          : `Saved budget limits for ${item.name}`,
      );
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[item.foodItemId];
        return next;
      });
      await load();
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div>
      <h1 className="text-[28px] font-bold mb-1">Budget & item limits</h1>
      <p className="text-muted mb-5">
        Set agreed unit prices and monthly / yearly money allocations (Rs.) per item. Yearly budget auto-calculates as Monthly × 12 (editable). Budget usage is calculated from delivered quantities × agreed unit price; once remaining funds hit or drop under the threshold, the item is blocked on Medical Officers&apos; screens and Schedule 1 substitutes are suggested automatically.
      </p>

      {blockedCount > 0 ? (
        <div className="flex flex-wrap items-center gap-5 bg-alert-soft rounded-l p-5 mb-6">
          <div className="text-[48px] font-bold leading-none text-alert tabular-nums">{blockedCount}</div>
          <p className="m-0 text-[17px] flex-1 min-w-[240px]">
            <strong>
              item{blockedCount > 1 ? 's are' : ' is'} currently hard-blocked for doctors.
            </strong>
            <br />
            Remaining allocation is exhausted or under the minimum Rs. threshold. Doctors are shown available Schedule 1 substitutes instead.
            {lowCount > 0 ? ` (${lowCount} more item(s) are ≥ 90% used.)` : ''}
          </p>
        </div>
      ) : (
        <div className="flex items-center gap-5 bg-ok-soft rounded-l p-5 mb-6">
          <div className="text-[44px] font-bold leading-none text-ok">✓</div>
          <p className="m-0 text-[17px]">
            <strong>All configured items are within budget.</strong>
            <br />
            {lowCount > 0 ? `${lowCount} item(s) are at ≥ 90% of allocation.` : 'No items are blocked.'}
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3 mb-5">
        <div className="flex flex-col gap-1">
          <label htmlFor="lim-month" className="font-bold text-[14px]">
            Month
          </label>
          <input
            id="lim-month"
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
          />
        </div>

        <div className="flex flex-col gap-1 flex-1 min-w-[220px]">
          <label htmlFor="lim-q" className="font-bold text-[14px]">
            Search item (name, serial, or group)
          </label>
          <input
            id="lim-q"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. Apple, 2010, Rice, Papaw…"
            className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
          />
        </div>

        <div className="inline-flex rounded-m border border-line overflow-hidden">
          <button
            type="button"
            aria-pressed={onlyConfigured}
            onClick={() => setOnlyConfigured(true)}
            className={`min-h-[44px] px-4 text-[15px] ${
              onlyConfigured ? 'bg-primary text-primary-ink font-bold' : 'bg-surface hover:bg-sunken'
            }`}
          >
            With limits
          </button>
          <button
            type="button"
            aria-pressed={!onlyConfigured}
            onClick={() => setOnlyConfigured(false)}
            className={`min-h-[44px] px-4 text-[15px] ${
              !onlyConfigured ? 'bg-primary text-primary-ink font-bold' : 'bg-surface hover:bg-sunken'
            }`}
          >
            All Schedule 1 items
          </button>
        </div>
      </div>

      {loading ? (
        <div className="h-56 bg-surface border border-line rounded-l animate-pulse" />
      ) : (
        <div className="overflow-x-auto border border-line rounded-l bg-surface">
          <table className="w-full border-collapse text-[15px]">
            <thead>
              <tr className="bg-sunken text-muted text-[13px]">
                <th className="py-2.5 px-3.5 text-left">Item</th>
                <th className="py-2.5 px-3 text-left">Supplier</th>
                <th className="py-2.5 px-3 text-left">Agreement</th>
                <th className="py-2.5 px-3 text-left">Status &amp; Delivered / Remaining</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Agreed Price (Rs.)</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Monthly Rs.</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  Yearly Rs.
                  <span className="block text-[11px] font-normal">Auto ×12 (editable)</span>
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Block under Rs.</th>
                {canEdit && <th className="py-2.5 px-3 text-right"></th>}
              </tr>
            </thead>
            <tbody>
              {items.length === 0 ? (
                <tr>
                  <td colSpan={canEdit ? 9 : 8} className="p-5 text-muted">
                    No matching food items found. Switch to &quot;All Schedule 1 items&quot; to add a limit for any item.
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const d = getDraft(item);
                  const isDirty = Boolean(drafts[item.foodItemId]);
                  const rowTone =
                    item.availability.status === 'BLOCKED'
                      ? 'bg-alert-soft'
                      : item.availability.status === 'LOW'
                        ? 'bg-turmeric-soft'
                        : '';

                  return (
                    <tr key={item.foodItemId} className={`border-t border-line align-top ${rowTone}`}>
                      <td className="py-3 px-3.5 min-w-[200px]">
                        <strong className="block">{item.name}</strong>
                        <span className="text-[13px] text-muted">
                          {item.serial} · {item.groupName}
                          {item.unitPriceRs > 0 ? ` · ${fmtRs(item.unitPriceRs)}/${item.orderUnit}` : ''}
                        </span>
                        {item.suggestedSubstitutes.length > 0 && (
                          <span className="block text-[13px] text-primary mt-1">
                            Sch. 1 substitutes: {item.suggestedSubstitutes.map((s) => s.name).join(', ')}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3 min-w-[150px] text-[14px]">
                        {item.activeAgreement ? (
                          <span className="font-medium text-text">{item.activeAgreement.supplierName}</span>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>

                      <td className="py-3 px-3 min-w-[170px] text-[14px]">
                        {item.activeAgreement ? (
                          <Link
                            href={`/vendors?agreementId=${item.activeAgreement.id}`}
                            className="text-primary underline font-medium block"
                          >
                            {item.activeAgreement.reference}
                          </Link>
                        ) : (
                          <span className="text-muted">No active agreement</span>
                        )}
                        {item.activeAgreement && (
                          <span className="block text-[12px] text-muted tabular-nums">
                            Ends {item.activeAgreement.endDate.split('-').reverse().join('/')}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3 min-w-[210px]">
                        <span
                          className={`inline-block text-[12px] font-bold px-2.5 py-0.5 rounded-full ${
                            item.availability.status === 'BLOCKED'
                              ? 'bg-alert text-white'
                              : item.availability.status === 'LOW'
                                ? 'bg-turmeric text-white'
                                : 'bg-ok-soft text-ok'
                          }`}
                        >
                          {item.availability.status === 'BLOCKED'
                            ? item.noAgreementBlocked
                              ? 'Blocked — no supplier agreement'
                              : 'Blocked — unavailable to MO'
                            : item.availability.status === 'LOW'
                              ? 'Low (≥ 90%)'
                              : 'Available'}
                        </span>
                        <div className="text-[13px] text-muted mt-1 tabular-nums space-y-0.5">
                          <div>
                            MTD: {item.mtdQtyUsed} {item.orderUnit} → {fmtRs(item.mtdSpentRs)}
                            {item.availability.monthlyRemainingRs !== null &&
                              ` · Rem: ${fmtRs(item.availability.monthlyRemainingRs)}`}
                          </div>
                          <div>
                            YTD: {item.ytdQtyUsed} {item.orderUnit} → {fmtRs(item.ytdSpentRs)}
                            {item.availability.yearlyRemainingRs !== null &&
                              ` · Rem: ${fmtRs(item.availability.yearlyRemainingRs)}`}
                          </div>
                          {item.availability.blockReason && (
                            <div className="text-alert font-bold">{item.availability.blockReason}</div>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        {canEdit ? (
                          <div className="inline-flex items-center gap-1">
                            <input
                              type="number"
                              min="0"
                              step="0.5"
                              value={d.unitPriceRs}
                              onChange={(e) => setField(item, 'unitPriceRs', e.target.value)}
                              placeholder="0.00"
                              aria-label={`Agreed unit price for ${item.name}`}
                              className="w-24 min-h-[40px] px-2 rounded-s border border-line bg-surface text-right tabular-nums"
                            />
                            <span className="text-[12px] text-muted">/{item.orderUnit}</span>
                          </div>
                        ) : (
                          <span className="tabular-nums">
                            {item.unitPriceRs > 0 ? `${fmtRs(item.unitPriceRs)} / ${item.orderUnit}` : '—'}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right">
                        {canEdit ? (
                          <input
                            type="number"
                            min="0"
                            step="10"
                            value={d.budgetRs}
                            onChange={(e) => setField(item, 'budgetRs', e.target.value)}
                            placeholder="None"
                            aria-label={`Monthly Rs limit for ${item.name}`}
                            className="w-28 min-h-[40px] px-2 rounded-s border border-line bg-surface text-right tabular-nums"
                          />
                        ) : (
                          <span className="tabular-nums">{fmtRs(item.monthlyBudgetRs)}</span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right">
                        {canEdit ? (
                          <input
                            type="number"
                            min="0"
                            step="100"
                            value={d.yearlyBudgetRs}
                            onChange={(e) => setField(item, 'yearlyBudgetRs', e.target.value)}
                            placeholder="Auto ×12"
                            aria-label={`Yearly Rs limit for ${item.name}`}
                            className="w-28 min-h-[40px] px-2 rounded-s border border-line bg-surface text-right tabular-nums"
                          />
                        ) : (
                          <span className="tabular-nums">{fmtRs(item.yearlyBudgetRs)}</span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right">
                        {canEdit ? (
                          <input
                            type="number"
                            min="0"
                            step="50"
                            value={d.minRemainingRs}
                            onChange={(e) => setField(item, 'minRemainingRs', e.target.value)}
                            placeholder="500"
                            aria-label={`Block under Rs threshold for ${item.name}`}
                            className="w-24 min-h-[40px] px-2 rounded-s border border-line bg-surface text-right tabular-nums"
                          />
                        ) : (
                          <span className="tabular-nums">{fmtRs(item.minRemainingRs)}</span>
                        )}
                      </td>

                      {canEdit && (
                        <td className="py-3 px-3 text-right">
                          <button
                            type="button"
                            disabled={savingId === item.foodItemId}
                            onClick={() => saveRow(item)}
                            className={`min-h-[40px] px-3.5 rounded-m font-bold text-[14px] ${
                              isDirty
                                ? 'bg-primary text-primary-ink'
                                : 'border border-line bg-surface hover:bg-sunken'
                            }`}
                          >
                            {savingId === item.foodItemId ? 'Saving…' : 'Save'}
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
