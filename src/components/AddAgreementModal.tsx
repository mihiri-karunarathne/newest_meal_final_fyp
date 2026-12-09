'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { X, ChevronDown, ChevronRight, Upload, Download } from 'lucide-react';
import {
  buildQuotationCsvTemplate,
  computeAutoYearlyFromMonthly,
  parseQuotationCsv,
} from '@/lib/quotation-csv';

export interface SupplierOption {
  id: string;
  code: string;
  name: string;
  email: string | null;
  phone: string;
  address: string | null;
  groupNos: string[];
}

export interface FoodGroupOption {
  no: string;
  name: string;
  friendlyName: string;
  items: Array<{
    id: string;
    serial: string;
    name: string;
    groupNo: string;
    orderUnit: string;
    baseUnit: string;
    unitPriceRs: number;
  }>;
}

export interface StandbyOption {
  id: string;
  contractRef: string;
  vendorSupplierId: string;
  vendorName: string;
  validFrom: string;
  validTo: string;
}

interface AllowanceDraft {
  unitPriceRs: string;
  budgetRs: string;
  yearlyBudgetRs: string;
  yearlyManual: boolean;
  minRemainingRs: string;
}

export function AddAgreementModal({
  open,
  suppliers,
  foodGroups,
  standbyArrangements,
  onClose,
  onSaved,
  onToast,
}: {
  open: boolean;
  suppliers: SupplierOption[];
  foodGroups: FoodGroupOption[];
  standbyArrangements: StandbyOption[];
  onClose: () => void;
  onSaved: () => void;
  onToast: (msg: string, tone?: 'default' | 'error') => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [supplierMode, setSupplierMode] = useState<'existing' | 'new'>('existing');
  const [supplierId, setSupplierId] = useState('');
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newAddress, setNewAddress] = useState('');

  // Step 2
  const [type, setType] = useState<'TENDER' | 'GOVERNMENT' | 'STANDBY'>('TENDER');
  const [standbyArrangementId, setStandbyArrangementId] = useState('');
  const [reference, setReference] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [agreedAmount, setAgreedAmount] = useState('');
  const [notes, setNotes] = useState('');

  // Step 3
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const [excludedItemIds, setExcludedItemIds] = useState<string[]>([]);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  // Step 4
  const [allowances, setAllowances] = useState<Record<string, AllowanceDraft>>({});
  const [existingMonths, setExistingMonths] = useState<string[]>([]);
  const [overwriteExisting, setOverwriteExisting] = useState(false); // default: keep existing (C-7.1)
  const [lastAgreementInfo, setLastAgreementInfo] = useState<{
    reference: string;
    supplierName: string;
    allowances: Array<{
      foodItemId: string;
      qty: number;
      budgetRs: number | null;
      yearlyQty: number | null;
      yearlyBudgetRs: number | null;
      minRemainingRs: number | null;
    }>;
  } | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [csvSummary, setCsvSummary] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setSupplierMode('existing');
    setSupplierId('');
    setNewName('');
    setNewEmail('');
    setNewPhone('');
    setNewAddress('');
    setType('TENDER');
    setStandbyArrangementId(standbyArrangements[0]?.id ?? '');
    setReference('');
    setStartDate('');
    setEndDate('');
    setAgreedAmount('');
    setNotes('');
    setSelectedGroups([]);
    setExcludedItemIds([]);
    setExpandedGroups({});
    setAllowances({});
    setExistingMonths([]);
    setOverwriteExisting(false);
    setLastAgreementInfo(null);
    setCsvSummary(null);
    setErrorMsg(null);
  }, [open, standbyArrangements]);

  const tickedItems = useMemo(() => {
    const excl = new Set(excludedItemIds);
    const list: FoodGroupOption['items'] = [];
    for (const g of foodGroups) {
      if (!selectedGroups.includes(g.no)) continue;
      for (const it of g.items) {
        if (!excl.has(it.id)) list.push(it);
      }
    }
    return list;
  }, [foodGroups, selectedGroups, excludedItemIds]);

  // Check existing MonthlyLimit rows & previous agreement when entering Step 4
  useEffect(() => {
    if (!open || step !== 4 || !startDate || !endDate || tickedItems.length === 0) return;
    fetch('/api/v1/vendors/check-limits', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        startDate,
        endDate,
        foodItemIds: tickedItems.map((i) => i.id),
        groupNos: selectedGroups,
      }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setExistingMonths(d.existingMonths || []);
        if (d.lastAgreement && Array.isArray(d.lastAgreementAllowances)) {
          setLastAgreementInfo({
            reference: d.lastAgreement.reference,
            supplierName: d.lastAgreement.supplierName,
            allowances: d.lastAgreementAllowances,
          });
        } else {
          setLastAgreementInfo(null);
        }
      })
      .catch(() => {});
  }, [open, step, startDate, endDate, tickedItems, selectedGroups]);

  if (!open) return null;

  const toggleGroup = (gNo: string) => {
    setSelectedGroups((prev) =>
      prev.includes(gNo) ? prev.filter((x) => x !== gNo) : [...prev, gNo],
    );
  };

  const toggleItem = (itemId: string) => {
    setExcludedItemIds((prev) =>
      prev.includes(itemId) ? prev.filter((x) => x !== itemId) : [...prev, itemId],
    );
  };

  const setAllowanceField = (
    item: FoodGroupOption['items'][number],
    field: 'unitPriceRs' | 'budgetRs' | 'yearlyBudgetRs' | 'minRemainingRs',
    value: string,
  ) => {
    setAllowances((prev) => {
      const existing = prev[item.id] ?? {
        unitPriceRs: item.unitPriceRs > 0 ? String(item.unitPriceRs) : '',
        budgetRs: '',
        yearlyBudgetRs: '',
        yearlyManual: false,
        minRemainingRs: '',
      };
      const next: AllowanceDraft = { ...existing, [field]: value };
      if (field === 'budgetRs' && !existing.yearlyManual) {
        next.yearlyBudgetRs = computeAutoYearlyFromMonthly(value);
      }
      if (field === 'yearlyBudgetRs') {
        next.yearlyManual = value.trim() !== '';
      }
      return { ...prev, [item.id]: next };
    });
  };

  const handleDownloadCsvTemplate = () => {
    const csv = buildQuotationCsvTemplate(
      tickedItems.map((it) => {
        const d = allowances[it.id];
        return {
          id: it.id,
          serial: it.serial,
          name: it.name,
          orderUnit: it.orderUnit,
          unitPriceRs: d?.unitPriceRs ? parseFloat(d.unitPriceRs) : it.unitPriceRs,
          monthlyBudgetRs: d?.budgetRs ? parseFloat(d.budgetRs) : null,
          yearlyBudgetRs: d?.yearlyBudgetRs ? parseFloat(d.yearlyBudgetRs) : null,
          minRemainingRs: d?.minRemainingRs ? parseFloat(d.minRemainingRs) : null,
        };
      }),
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `supplier_quotation_template_${(reference || 'agreement').replace(/[^a-zA-Z0-9_-]/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleQuotationCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    const parsed = parseQuotationCsv(
      text,
      tickedItems.map((it) => ({
        id: it.id,
        serial: it.serial,
        name: it.name,
        orderUnit: it.orderUnit,
        unitPriceRs: it.unitPriceRs,
      })),
    );
    if (parsed.error) {
      setErrorMsg(parsed.error);
      return;
    }
    setErrorMsg(null);
    setAllowances((prev) => {
      const next = { ...prev };
      for (const row of parsed.matched) {
        const cur = next[row.foodItemId];
        const monthlyStr =
          row.monthlyBudgetRs !== null ? String(row.monthlyBudgetRs) : cur?.budgetRs ?? '';
        const yearlyStr =
          row.yearlyBudgetRs !== null
            ? String(row.yearlyBudgetRs)
            : monthlyStr
              ? computeAutoYearlyFromMonthly(monthlyStr)
              : cur?.yearlyBudgetRs ?? '';
        next[row.foodItemId] = {
          unitPriceRs: row.unitPriceRs !== null ? String(row.unitPriceRs) : cur?.unitPriceRs ?? '',
          budgetRs: monthlyStr,
          yearlyBudgetRs: yearlyStr,
          yearlyManual:
            row.yearlyBudgetRs !== null &&
            row.monthlyBudgetRs !== null &&
            Math.abs(row.yearlyBudgetRs - row.monthlyBudgetRs * 12) > 0.01,
          minRemainingRs:
            row.minRemainingRs !== null ? String(row.minRemainingRs) : cur?.minRemainingRs ?? '',
        };
      }
      return next;
    });
    const summary = `Loaded ${parsed.matched.length} item(s) from ${file.name}${
      parsed.unmatched.length > 0 ? ` (${parsed.unmatched.length} row(s) not in selected groups skipped)` : ''
    }.`;
    setCsvSummary(summary);
    onToast(summary);
  };

  const fillFromLastAgreement = () => {
    if (!lastAgreementInfo) return;
    const next: Record<string, AllowanceDraft> = { ...allowances };
    const itemById = new Map(tickedItems.map((it) => [it.id, it]));
    for (const a of lastAgreementInfo.allowances) {
      const it = itemById.get(a.foodItemId);
      const monthlyStr = a.budgetRs !== null ? String(a.budgetRs) : '';
      const yearlyStr =
        a.yearlyBudgetRs !== null
          ? String(a.yearlyBudgetRs)
          : monthlyStr
            ? computeAutoYearlyFromMonthly(monthlyStr)
            : '';
      next[a.foodItemId] = {
        unitPriceRs: next[a.foodItemId]?.unitPriceRs || (it && it.unitPriceRs > 0 ? String(it.unitPriceRs) : ''),
        budgetRs: monthlyStr,
        yearlyBudgetRs: yearlyStr,
        yearlyManual:
          a.yearlyBudgetRs !== null &&
          a.budgetRs !== null &&
          Math.abs(a.yearlyBudgetRs - a.budgetRs * 12) > 0.01,
        minRemainingRs: a.minRemainingRs !== null ? String(a.minRemainingRs) : '',
      };
    }
    setAllowances(next);
    onToast(`Filled allowances from ${lastAgreementInfo.reference}`);
  };

  const totalYearlyAllocated = tickedItems.reduce((sum, it) => {
    const v = parseFloat(allowances[it.id]?.yearlyBudgetRs || '');
    return sum + (Number.isFinite(v) && v > 0 ? v : 0);
  }, 0);
  const agreedAmountNum = parseFloat(agreedAmount || '');
  const exceedsAgreed = Number.isFinite(agreedAmountNum) && agreedAmountNum > 0 && totalYearlyAllocated > agreedAmountNum;

  const validateStepAndNext = () => {
    setErrorMsg(null);
    if (step === 1) {
      if (supplierMode === 'existing' && !supplierId) {
        setErrorMsg('Choose an existing supplier or switch to New supplier.');
        return;
      }
      if (supplierMode === 'new' && (!newName.trim() || newPhone.trim().length < 5)) {
        setErrorMsg('Enter supplier name and phone number.');
        return;
      }
      setStep(2);
      return;
    }
    if (step === 2) {
      if (!reference.trim() || !startDate || !endDate) {
        setErrorMsg('Enter agreement reference, start date, and end date.');
        return;
      }
      if (endDate <= startDate) {
        setErrorMsg('End date must be after start date.');
        return;
      }
      if (type === 'STANDBY') {
        setStep(4);
      } else {
        setStep(3);
      }
      return;
    }
    if (step === 3) {
      if (selectedGroups.length === 0) {
        setErrorMsg('Tick at least one food group.');
        return;
      }
      setStep(4);
    }
  };

  const handleSave = async () => {
    setErrorMsg(null);
    setSaving(true);
    try {
      const priceListPayload: Array<{ foodItemId: string; unitPriceRs: number }> = [];
      const allowanceList = tickedItems
        .map((it) => {
          const d = allowances[it.id];
          const unitPriceNum = d?.unitPriceRs?.trim()
            ? parseFloat(d.unitPriceRs)
            : it.unitPriceRs > 0
              ? it.unitPriceRs
              : null;
          if (unitPriceNum !== null && Number.isFinite(unitPriceNum) && unitPriceNum > 0 && d?.unitPriceRs?.trim()) {
            priceListPayload.push({ foodItemId: it.id, unitPriceRs: unitPriceNum });
          }
          if (!d) return null;
          const budgetRs = d.budgetRs.trim() ? parseFloat(d.budgetRs) : null;
          const yearlyBudgetRs = d.yearlyBudgetRs.trim()
            ? parseFloat(d.yearlyBudgetRs)
            : budgetRs !== null && budgetRs > 0
              ? Math.round(budgetRs * 12 * 100) / 100
              : null;
          const minRemainingRs = d.minRemainingRs.trim() ? parseFloat(d.minRemainingRs) : null;
          if (!budgetRs && !yearlyBudgetRs && !minRemainingRs) return null;
          return {
            foodItemId: it.id,
            qty: 0,
            budgetRs,
            yearlyBudgetRs,
            yearlyQty: null,
            minRemainingRs,
            unitPriceRs: unitPriceNum && unitPriceNum > 0 ? unitPriceNum : null,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      const res = await fetch('/api/v1/vendors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(supplierMode === 'existing'
            ? { supplierId }
            : {
                newSupplier: {
                  name: newName.trim(),
                  email: newEmail.trim(),
                  phone: newPhone.trim(),
                  address: newAddress.trim(),
                },
              }),
          type,
          standbyArrangementId: type === 'STANDBY' ? standbyArrangementId || null : null,
          reference: reference.trim(),
          startDate,
          endDate,
          agreedAmount: agreedAmount.trim() ? parseFloat(agreedAmount) : null,
          notes: notes.trim() || null,
          groupNos: type === 'STANDBY' ? [] : selectedGroups,
          excludedItemIds: type === 'STANDBY' ? [] : excludedItemIds,
          overwriteExistingLimits: overwriteExisting,
          allowances: allowanceList,
          prices: priceListPayload,
        }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(out?.error?.message || 'Could not save agreement.');
        return;
      }
      onToast(out.message || 'Supplier agreement saved.');
      onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" role="dialog" aria-modal="true" aria-label="Add supplier agreement">
      <div className="w-full max-w-[780px] bg-bg h-full flex flex-col border-l border-line shadow-xl">
        <header className="px-6 py-4 bg-surface border-b border-line flex items-center justify-between gap-3">
          <div>
            <h2 className="text-[22px] font-bold m-0">Add supplier agreement</h2>
            <p className="text-[14px] text-muted m-0">
              Step {step} of 4:{' '}
              {step === 1
                ? 'Supplier'
                : step === 2
                  ? 'Agreement details'
                  : step === 3
                    ? 'What they agreed to supply'
                    : 'Monthly allowance for these items'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-m border border-line bg-surface hover:bg-sunken"
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        <div className="flex border-b border-line bg-surface px-6 py-2 gap-2 text-[13px] overflow-x-auto">
          {[
            [1, '1. Supplier'],
            [2, '2. Agreement'],
            [3, '3. Supply scope'],
            [4, '4. Monthly allowance'],
          ].map(([n, label]) => (
            <span
              key={n}
              className={`px-3 py-1 rounded-full font-bold whitespace-nowrap ${
                step === n ? 'bg-primary text-primary-ink' : step > (n as number) ? 'bg-ok-soft text-ok' : 'bg-sunken text-muted'
              }`}
            >
              {label}
            </span>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {errorMsg && (
            <div role="alert" className="p-3.5 rounded-m bg-alert-soft border border-alert text-alert font-bold text-[15px]">
              {errorMsg}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div className="inline-flex rounded-m border border-line overflow-hidden">
                <button
                  type="button"
                  aria-pressed={supplierMode === 'existing'}
                  onClick={() => setSupplierMode('existing')}
                  className={`min-h-[44px] px-4 text-[15px] ${
                    supplierMode === 'existing' ? 'bg-primary text-primary-ink font-bold' : 'bg-surface hover:bg-sunken'
                  }`}
                >
                  Existing supplier
                </button>
                <button
                  type="button"
                  aria-pressed={supplierMode === 'new'}
                  onClick={() => setSupplierMode('new')}
                  className={`min-h-[44px] px-4 text-[15px] ${
                    supplierMode === 'new' ? 'bg-primary text-primary-ink font-bold' : 'bg-surface hover:bg-sunken'
                  }`}
                >
                  New supplier
                </button>
              </div>

              {supplierMode === 'existing' ? (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="ag-sup" className="font-bold text-[15px]">
                    Choose supplier
                  </label>
                  <select
                    id="ag-sup"
                    value={supplierId}
                    onChange={(e) => setSupplierId(e.target.value)}
                    className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
                  >
                    <option value="">Select supplier…</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.phone})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1 sm:col-span-2">
                    <label htmlFor="new-sup-name" className="font-bold text-[15px]">
                      Supplier name (required)
                    </label>
                    <input
                      id="new-sup-name"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="e.g. ABC Traders"
                      className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="new-sup-email" className="font-bold text-[15px]">
                      Email
                    </label>
                    <input
                      id="new-sup-email"
                      type="email"
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      placeholder="orders@supplier.lk"
                      className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="new-sup-phone" className="font-bold text-[15px]">
                      Phone (required)
                    </label>
                    <input
                      id="new-sup-phone"
                      value={newPhone}
                      onChange={(e) => setNewPhone(e.target.value)}
                      placeholder="025 222 1099"
                      className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
                    />
                  </div>
                  <div className="flex flex-col gap-1 sm:col-span-2">
                    <label htmlFor="new-sup-addr" className="font-bold text-[15px]">
                      Address
                    </label>
                    <input
                      id="new-sup-addr"
                      value={newAddress}
                      onChange={(e) => setNewAddress(e.target.value)}
                      placeholder="No. 14, Main Street, Anuradhapura"
                      className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="ag-type" className="font-bold text-[15px]">
                  Agreement type
                </label>
                <select
                  id="ag-type"
                  value={type}
                  onChange={(e) => setType(e.target.value as 'TENDER' | 'GOVERNMENT' | 'STANDBY')}
                  className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
                >
                  <option value="TENDER">Tender (Provisions suppliers — Schedule 1 groups 01–06)</option>
                  <option value="GOVERNMENT">Government supplier (no tender) — Ceylon Fisheries Corporation</option>
                  <option value="STANDBY">Standby meal vendor (Ready-made meals — Para 3(iv))</option>
                </select>
              </div>

              {type === 'STANDBY' && standbyArrangements.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="ag-standby" className="font-bold text-[15px]">
                    Link to Standby arrangement
                  </label>
                  <select
                    id="ag-standby"
                    value={standbyArrangementId}
                    onChange={(e) => setStandbyArrangementId(e.target.value)}
                    className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
                  >
                    <option value="">None</option>
                    {standbyArrangements.map((sa) => (
                      <option key={sa.id} value={sa.id}>
                        {sa.vendorName} — {sa.contractRef} ({sa.validFrom} to {sa.validTo})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <label htmlFor="ag-ref" className="font-bold text-[15px]">
                  Reference (tender number or approval letter)
                </label>
                <input
                  id="ag-ref"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="e.g. TND/2027/04"
                  className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="ag-start" className="font-bold text-[15px]">
                    Start date
                  </label>
                  <input
                    id="ag-start"
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="ag-end" className="font-bold text-[15px]">
                    End date
                  </label>
                  <input
                    id="ag-end"
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="ag-amount" className="font-bold text-[15px]">
                  Agreed amount (Rs.), optional
                </label>
                <input
                  id="ag-amount"
                  type="number"
                  min="0"
                  step="0.01"
                  value={agreedAmount}
                  onChange={(e) => setAgreedAmount(e.target.value)}
                  placeholder="e.g. 5000000"
                  className="min-h-[44px] px-3 rounded-s border border-line bg-surface tabular-nums"
                />
                <span className="text-[13px] text-muted">
                  Total value in the tender papers, if there is one. Leave empty if there is none.
                </span>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="ag-notes" className="font-bold text-[15px]">
                  Notes (optional)
                </label>
                <textarea
                  id="ag-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="px-3 py-2 rounded-s border border-line bg-surface"
                />
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3">
              <p className="text-[15px] text-muted m-0">
                Tick whole food groups. Optionally open a group and untick single items they will not supply.
              </p>
              {foodGroups.map((g) => {
                const checked = selectedGroups.includes(g.no);
                const isExpanded = Boolean(expandedGroups[g.no]);
                const excludedCount = g.items.filter((it) => excludedItemIds.includes(it.id)).length;
                return (
                  <div key={g.no} className="bg-surface border border-line rounded-m overflow-hidden">
                    <div className="flex items-center gap-3 px-4 py-3">
                      <input
                        id={`grp-${g.no}`}
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleGroup(g.no)}
                        className="w-5 h-5 accent-primary"
                      />
                      <label htmlFor={`grp-${g.no}`} className="flex-1 font-bold cursor-pointer">
                        Group {g.no} — {g.friendlyName}
                        <span className="font-normal text-[13px] text-muted ml-2">
                          ({g.items.length} items{excludedCount > 0 ? `, ${excludedCount} excluded` : ''})
                        </span>
                      </label>
                      {checked && g.items.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setExpandedGroups((p) => ({ ...p, [g.no]: !p[g.no] }))}
                          className="min-h-[34px] px-2.5 inline-flex items-center gap-1 rounded-s border border-line text-[13px] font-bold hover:bg-sunken"
                        >
                          {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                          Items
                        </button>
                      )}
                    </div>
                    {checked && isExpanded && (
                      <div className="border-t border-line bg-bg px-4 py-3 grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto">
                        {g.items.map((it) => {
                          const itemIncluded = !excludedItemIds.includes(it.id);
                          return (
                            <label key={it.id} className="flex items-center gap-2 text-[14px] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={itemIncluded}
                                onChange={() => toggleItem(it.id)}
                                className="w-4 h-4 accent-primary"
                              />
                              <span className={itemIncluded ? '' : 'line-through text-muted'}>
                                {it.serial} · {it.name}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              {type === 'STANDBY' ? (
                <div className="p-4 rounded-m bg-surface border border-line text-[15px]">
                  Standby ready-made meal agreements do not require monthly raw-item allowances. Click{' '}
                  <strong>Save agreement</strong> to finish.
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <p className="text-[14px] text-muted m-0 flex-1 min-w-[240px]">
                      Set each item&apos;s <strong>agreed quotation unit price (Rs.)</strong> and optional monthly / yearly budget allocations from {startDate.slice(0, 7)} to {endDate.slice(0, 7)}. Yearly Rs auto-calculates as Monthly × 12 (editable).
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={csvInputRef}
                        type="file"
                        accept=".csv,text/csv"
                        onChange={handleQuotationCsvUpload}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => csvInputRef.current?.click()}
                        className="min-h-[38px] px-3.5 rounded-m bg-primary text-primary-ink font-bold text-[13px] inline-flex items-center gap-1.5"
                      >
                        <Upload className="w-4 h-4" />
                        Upload quotation CSV
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadCsvTemplate}
                        className="min-h-[38px] px-3 rounded-m border border-line bg-surface hover:bg-sunken font-bold text-[13px] inline-flex items-center gap-1.5"
                      >
                        <Download className="w-4 h-4" />
                        CSV template
                      </button>
                      {lastAgreementInfo && lastAgreementInfo.allowances.length > 0 && (
                        <button
                          type="button"
                          onClick={fillFromLastAgreement}
                          className="min-h-[38px] px-3 rounded-m border border-primary text-primary font-bold text-[13px] hover:bg-primary-soft"
                        >
                          Fill from last ({lastAgreementInfo.reference})
                        </button>
                      )}
                    </div>
                  </div>

                  {csvSummary && (
                    <div className="p-3 rounded-m bg-ok-soft border border-ok/40 text-ok font-bold text-[13px]">
                      {csvSummary}
                    </div>
                  )}

                  {exceedsAgreed && (
                    <div role="status" className="p-3.5 rounded-m bg-turmeric-soft border border-turmeric text-[14px] font-bold">
                      Item allowances add up to more than the agreed amount (Rs.{' '}
                      {totalYearlyAllocated.toLocaleString('en-LK')} vs Rs. {agreedAmountNum.toLocaleString('en-LK')}). You can still save.
                    </div>
                  )}

                  {existingMonths.length > 0 && (
                    <div className="p-4 rounded-m bg-turmeric-soft border border-turmeric space-y-2 text-[14px]">
                      <strong className="block">
                        Already set for {existingMonths.join(', ')}. Overwrite?
                      </strong>
                      <div className="flex flex-wrap gap-4">
                        <label className="flex items-center gap-2 cursor-pointer font-medium">
                          <input
                            type="radio"
                            name="overwriteLimits"
                            checked={!overwriteExisting}
                            onChange={() => setOverwriteExisting(false)}
                          />
                          Keep existing rows (recommended)
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer font-medium">
                          <input
                            type="radio"
                            name="overwriteLimits"
                            checked={overwriteExisting}
                            onChange={() => setOverwriteExisting(true)}
                          />
                          Overwrite existing months
                        </label>
                      </div>
                    </div>
                  )}

                  <div className="overflow-x-auto border border-line rounded-m bg-surface max-h-[380px]">
                    <table className="w-full border-collapse text-[13px]">
                      <thead className="sticky top-0 bg-sunken text-muted">
                        <tr>
                          <th className="py-2 px-2.5 text-left">Item</th>
                          <th className="py-2 px-2 text-left">Unit</th>
                          <th className="py-2 px-2 text-right">Agreed unit price (Rs)</th>
                          <th className="py-2 px-2 text-right">Monthly Rs</th>
                          <th className="py-2 px-2 text-right">
                            Yearly Rs
                            <span className="block text-[10px] font-normal">Auto ×12 (editable)</span>
                          </th>
                          <th className="py-2 px-2 text-right">Block under Rs</th>
                        </tr>
                      </thead>
                      <tbody>
                        {tickedItems.map((it) => {
                          const d = allowances[it.id] ?? {
                            unitPriceRs: it.unitPriceRs > 0 ? String(it.unitPriceRs) : '',
                            budgetRs: '',
                            yearlyBudgetRs: '',
                            yearlyManual: false,
                            minRemainingRs: '',
                          };
                          return (
                            <tr key={it.id} className="border-t border-line">
                              <td className="py-2 px-2.5 font-medium min-w-[150px]">
                                {it.name}
                                <span className="block text-[11px] text-muted">{it.serial}</span>
                              </td>
                              <td className="py-2 px-2 text-muted">{it.orderUnit}</td>
                              <td className="py-2 px-1.5 text-right">
                                <input
                                  type="number"
                                  min="0"
                                  step="0.5"
                                  value={d.unitPriceRs}
                                  onChange={(e) => setAllowanceField(it, 'unitPriceRs', e.target.value)}
                                  placeholder="0.00"
                                  aria-label={`Agreed unit price for ${it.name}`}
                                  className="w-24 min-h-[34px] px-2 rounded-s border border-line bg-bg text-right tabular-nums"
                                />
                              </td>
                              <td className="py-2 px-1.5 text-right">
                                <input
                                  type="number"
                                  min="0"
                                  step="10"
                                  value={d.budgetRs}
                                  onChange={(e) => setAllowanceField(it, 'budgetRs', e.target.value)}
                                  aria-label={`Monthly Rs for ${it.name}`}
                                  className="w-24 min-h-[34px] px-2 rounded-s border border-line bg-bg text-right tabular-nums"
                                />
                              </td>
                              <td className="py-2 px-1.5 text-right">
                                <input
                                  type="number"
                                  min="0"
                                  step="100"
                                  value={d.yearlyBudgetRs}
                                  onChange={(e) => setAllowanceField(it, 'yearlyBudgetRs', e.target.value)}
                                  placeholder="Auto ×12"
                                  aria-label={`Yearly Rs for ${it.name}`}
                                  className="w-28 min-h-[34px] px-2 rounded-s border border-line bg-bg text-right tabular-nums"
                                />
                              </td>
                              <td className="py-2 px-1.5 text-right">
                                <input
                                  type="number"
                                  min="0"
                                  step="50"
                                  placeholder="None"
                                  value={d.minRemainingRs}
                                  onChange={(e) => setAllowanceField(it, 'minRemainingRs', e.target.value)}
                                  aria-label={`Block under Rs for ${it.name}`}
                                  className="w-24 min-h-[34px] px-2 rounded-s border border-line bg-bg text-right tabular-nums"
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        <footer className="px-6 py-4 bg-surface border-t border-line flex items-center justify-between gap-3">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s === 4 && type === 'STANDBY' ? 2 : ((s - 1) as 1 | 2 | 3)))}
              className="min-h-[44px] px-4 rounded-m border border-line bg-surface hover:bg-sunken font-bold"
            >
              Back
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-m border border-line bg-surface hover:bg-sunken font-bold"
            >
              Cancel
            </button>
          )}

          {step < 4 ? (
            <button
              type="button"
              onClick={validateStepAndNext}
              className="min-h-[44px] px-6 rounded-m bg-primary text-primary-ink font-bold"
            >
              Next
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="min-h-[44px] px-6 rounded-m bg-primary text-primary-ink font-bold disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save agreement'}
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
