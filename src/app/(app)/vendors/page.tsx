'use client';

import React, { useEffect, useState, useCallback, useRef, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { X, Plus, Download, Upload } from 'lucide-react';
import { useApp } from '@/components/AppShell';
import { ChoiceWithOther } from '@/components/ChoiceWithOther';
import {
  AddAgreementModal,
  FoodGroupOption,
  StandbyOption,
  SupplierOption,
} from '@/components/AddAgreementModal';
import { buildQuotationCsvTemplate, parseQuotationCsv } from '@/lib/quotation-csv';

interface AgreementListRow {
  id: string;
  supplierId: string;
  supplierName: string;
  supplierEmail: string | null;
  supplierPhone: string;
  supplierAddress: string | null;
  type: 'TENDER' | 'GOVERNMENT' | 'STANDBY';
  typeLabel: string;
  reference: string;
  startDate: string;
  endDate: string;
  agreedAmount: number | null;
  status: 'ACTIVE' | 'ENDING_SOON' | 'ENDED' | 'UPCOMING';
  daysLeft: number;
  isEnded: boolean;
  groupSummary: string;
  addedBy: { id: string; fullName: string; designation: string };
  addedAt: string;
  avgRating: number | null;
  reviewCount: number;
  openComplaints: number;
  paidSoFarRs: number;
}

interface AgreementDetailPayload {
  agreement: {
    id: string;
    supplierId: string;
    supplier: {
      id: string;
      code: string;
      name: string;
      email: string | null;
      phone: string;
      address: string | null;
      orderChannel: string;
    };
    type: 'TENDER' | 'GOVERNMENT' | 'STANDBY';
    typeLabel: string;
    reference: string;
    startDate: string;
    endDate: string;
    agreedAmount: number | null;
    notes: string | null;
    endedEarlyAt: string | null;
    endedReasonLabel: string | null;
    endedReasonOther: string | null;
    status: 'ACTIVE' | 'ENDING_SOON' | 'ENDED' | 'UPCOMING';
    daysLeft: number;
    isEnded: boolean;
    addedBy: { fullName: string; designation: string };
    addedAt: string;
    includedGroups: Array<{ groupNo: string; label: string }>;
    excludedItems: Array<{ id: string; serial: string; name: string; groupLabel: string }>;
  };
  itemAllowances: Array<{
    foodItemId: string;
    serial: string;
    name: string;
    groupLabel: string;
    orderUnit: string;
    unitPriceRs: number;
    currentMonth: string | null;
    monthlyQty: number | null;
    monthlyBudgetRs: number | null;
    yearlyBudgetRs: number | null;
    minRemainingRs: number | null;
    spentInAgreementPeriodRs: number;
  }>;
  moneySummary: {
    agreedAmount: number | null;
    allocatedRs: number;
    allocatedExceedsAgreed: boolean;
    orderedSoFarRs: number;
    paidSoFarRs: number;
    remainingRs: number | null;
    pctUsed: number | null;
    usageTone: 'ok' | 'amber' | 'red' | null;
  };
  bills: Array<{
    id: string;
    billMonth: string;
    receivedDate: string | null;
    billAmount: number;
    orderedThisMonthRs: number;
    autoShortageDeductionRs: number;
    shortageDeduction: number;
    deductionOverrideReason: string | null;
    amountPayable: number;
    amountPaid: number | null;
    paidDate: string | null;
    voucherNo: string | null;
    status: 'BILL_RECEIVED' | 'PAID';
    statusLabel: string;
    badges: Array<{ code: string; label: string }>;
  }>;
  supplierHistory: Array<{
    id: string;
    reference: string;
    typeLabel: string;
    startDate: string;
    endDate: string;
    status: string;
    addedByName: string;
    groups: string[];
  }>;
  reviews: Array<{
    id: string;
    type: 'REVIEW' | 'COMPLAINT';
    rating: number | null;
    reasonLabel: string | null;
    reasonOther: string | null;
    relatedDate: string | null;
    orderDocNo: string | null;
    comment: string | null;
    status: 'OPEN' | 'RESOLVED' | null;
    resolvedByName: string | null;
    resolvedAt: string | null;
    resolutionNote: string | null;
    createdBy: { fullName: string; roleLabel: string };
    createdAt: string;
  }>;
}

const END_REASON_OPTIONS = [
  { value: 'POOR_PERFORMANCE', label: 'Poor performance / repeated shortages' },
  { value: 'MUTUAL_TERMINATION', label: 'Mutual termination' },
  { value: 'NEW_TENDER_AWARDED', label: 'New tender awarded early' },
  { value: 'SUPPLIER_WITHDREW', label: 'Supplier withdrew' },
];

function fmtRs(n: number | null | undefined) {
  if (n === null || n === undefined) return '—';
  return `Rs. ${n.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtDate(d: string) {
  if (!d || !d.includes('-')) return d || '—';
  const [y, m, day] = d.split('-');
  return `${day}/${m}/${y}`;
}

function VendorsPageInner() {
  const { user, toast } = useApp();
  const searchParams = useSearchParams();
  const canView =
    user.roles.includes('ADMIN') ||
    user.roles.includes('MGMT') ||
    user.roles.includes('APPROVER');
  const canManage = user.roles.includes('ADMIN');

  const [tab, setTab] = useState<'TENDER' | 'GOVERNMENT' | 'STANDBY'>('TENDER');
  const [agreements, setAgreements] = useState<AgreementListRow[]>([]);
  const [endingSoon, setEndingSoon] = useState<AgreementListRow[]>([]);
  const [uncoveredGroups, setUncoveredGroups] = useState<Array<{ groupNo: string; name: string }>>([]);
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [foodGroups, setFoodGroups] = useState<FoodGroupOption[]>([]);
  const [standbyArrangements, setStandbyArrangements] = useState<StandbyOption[]>([]);
  const [loading, setLoading] = useState(true);
  const detailCsvRef = useRef<HTMLInputElement | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [showAdd, setShowAdd] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AgreementDetailPayload | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [reviewFilter, setReviewFilter] = useState<'ALL' | 'REVIEW' | 'COMPLAINT' | 'OPEN'>('ALL');

  // Action sub-modals inside side panel
  const [panelAction, setPanelAction] = useState<'NONE' | 'EXTEND' | 'END_EARLY' | 'CONTACT' | 'DATES' | 'ADD_BILL'>('NONE');
  const [busy, setBusy] = useState(false);

  // Extend form
  const [extDate, setExtDate] = useState('');
  const [extCopyLimits, setExtCopyLimits] = useState(true);

  // End early form
  const [endDate, setEndDate] = useState('');
  const [endReason, setEndReason] = useState('');
  const [endReasonOther, setEndReasonOther] = useState('');
  const [endShowErr, setEndShowErr] = useState(false);

  // Contact form
  const [cEmail, setCEmail] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cAddr, setCAddr] = useState('');

  // Edit dates form
  const [edStart, setEdStart] = useState('');
  const [edEnd, setEdEnd] = useState('');

  // Add bill form
  const todayIso = new Date().toISOString().slice(0, 10);
  const [billMonth, setBillMonth] = useState(todayIso.slice(0, 7));
  const [billReceivedDate, setBillReceivedDate] = useState(todayIso);
  const [billAmount, setBillAmount] = useState('');
  const [billOrderedPreview, setBillOrderedPreview] = useState<number>(0);
  const [billAutoShortage, setBillAutoShortage] = useState<number>(0);
  const [billShortage, setBillShortage] = useState('0');
  const [billOverrideReason, setBillOverrideReason] = useState('');

  // Record payment inline state
  const [payingBillId, setPayingBillId] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payVoucher, setPayVoucher] = useState('');

  // Resolve complaint state
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [resolveNote, setResolveNote] = useState('');

  const loadList = useCallback(async () => {
    if (!canView) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/vendors', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error?.message || 'Could not load supplier agreements.');
        return;
      }
      setAgreements(data.agreements || []);
      setEndingSoon(data.endingSoon || []);
      setUncoveredGroups(data.uncoveredGroups || []);
      setSuppliers(data.suppliers || []);
      setFoodGroups(data.foodGroups || []);
      setStandbyArrangements(data.standbyArrangements || []);
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, [canView]);

  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    try {
      const res = await fetch(`/api/v1/vendors/${id}`, { cache: 'no-store' });
      if (res.ok) {
        const d = await res.json();
        setDetail(d);
      }
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    loadList();
  }, [loadList]);

  useEffect(() => {
    const qId = searchParams.get('agreementId');
    if (qId) setSelectedId(qId);
  }, [searchParams]);

  useEffect(() => {
    if (selectedId) {
      setPanelAction('NONE');
      loadDetail(selectedId);
    } else {
      setDetail(null);
    }
  }, [selectedId, loadDetail]);

  // Preview Ordered this month & Health 945 shortage deduction when Add Bill month changes
  useEffect(() => {
    if (panelAction !== 'ADD_BILL' || !selectedId || !billMonth) return;
    fetch(`/api/v1/vendors/${selectedId}/bills?month=${billMonth}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setBillOrderedPreview(d.orderedThisMonthRs ?? 0);
        setBillAutoShortage(d.autoShortageDeductionRs ?? 0);
        setBillShortage(String(d.autoShortageDeductionRs ?? 0));
      })
      .catch(() => {});
  }, [panelAction, selectedId, billMonth]);

  if (!canView) {
    return (
      <div className="bg-alert-soft border border-alert rounded-l p-6 space-y-2">
        <h1 className="text-[24px] font-bold text-alert m-0">Access denied</h1>
        <p className="m-0 text-[16px]">
          Vendors &amp; supplier agreements are only available to the Hospital Administrator, Management, and Approving Officer.
        </p>
      </div>
    );
  }

  const tabAgreements = agreements.filter((a) => a.type === tab);
  const currentAgreements = tabAgreements.filter((a) => !a.isEnded);
  const pastAgreements = tabAgreements.filter((a) => a.isEnded);

  // Group past agreements by year, newest first
  const pastByYear = new Map<string, AgreementListRow[]>();
  for (const ag of pastAgreements) {
    const yr = ag.endDate.slice(0, 4);
    const list = pastByYear.get(yr) ?? [];
    list.push(ag);
    pastByYear.set(yr, list);
  }
  const pastYears = [...pastByYear.keys()].sort((a, b) => b.localeCompare(a));

  const handleExtend = async () => {
    if (!detail || !extDate) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/vendors/${detail.agreement.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'extend', newEndDate: extDate, copyLastMonthLimits: extCopyLimits }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(out?.error?.message || 'Could not extend agreement', 'error');
        return;
      }
      toast(`Agreement extended to ${fmtDate(extDate)}.`);
      setPanelAction('NONE');
      await Promise.all([loadList(), loadDetail(detail.agreement.id)]);
    } finally {
      setBusy(false);
    }
  };

  const isEndOtherInvalid = endReason === 'OTHER' && endReasonOther.trim().length < 3;
  const handleEndEarly = async () => {
    if (!detail) return;
    if (!endDate || !endReason) {
      toast('Enter early end date and reason.', 'error');
      return;
    }
    if (isEndOtherInvalid) {
      setEndShowErr(true);
      toast('You chose Other. Please say what it is.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/vendors/${detail.agreement.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'end_early',
          endDate,
          reason: endReason,
          reasonOther: endReason === 'OTHER' ? endReasonOther.trim() : null,
        }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(out?.error?.message || 'Could not end agreement early', 'error');
        return;
      }
      toast('Agreement ended early. Existing monthly limits were kept.');
      setPanelAction('NONE');
      await Promise.all([loadList(), loadDetail(detail.agreement.id)]);
    } finally {
      setBusy(false);
    }
  };

  const handleEditContact = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/vendors/${detail.agreement.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'edit_contact', email: cEmail, phone: cPhone, address: cAddr }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(out?.error?.message || 'Could not update contact details', 'error');
        return;
      }
      toast('Supplier contact details updated.');
      setPanelAction('NONE');
      await Promise.all([loadList(), loadDetail(detail.agreement.id)]);
    } finally {
      setBusy(false);
    }
  };

  const handleEditDates = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/vendors/${detail.agreement.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'edit_dates', startDate: edStart, endDate: edEnd }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(out?.error?.message || 'Could not update dates', 'error');
        return;
      }
      toast('Agreement dates updated.');
      setPanelAction('NONE');
      await Promise.all([loadList(), loadDetail(detail.agreement.id)]);
    } finally {
      setBusy(false);
    }
  };

  const handleAddBill = async () => {
    if (!detail) return;
    const amt = parseFloat(billAmount);
    const ded = parseFloat(billShortage || '0');
    if (!amt || amt <= 0) {
      toast('Enter the bill amount (Rs.)', 'error');
      return;
    }
    if (!billReceivedDate) {
      toast('Enter the bill received date.', 'error');
      return;
    }
    if (billReceivedDate > todayIso) {
      toast('Bill received date cannot be in the future.', 'error');
      return;
    }
    const overridden = Math.abs(ded - billAutoShortage) > 0.009;
    if (overridden && billOverrideReason.trim().length < 3) {
      toast('Enter a reason for changing the automatic Health 945 shortage deduction.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/vendors/${detail.agreement.id}/bills`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          billMonth,
          receivedDate: billReceivedDate,
          billAmount: amt,
          shortageDeduction: ded,
          deductionOverrideReason: overridden ? billOverrideReason.trim() : null,
        }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(out?.error?.message || 'Could not save bill', 'error');
        return;
      }
      toast(`Bill for ${billMonth} saved.`);
      setPanelAction('NONE');
      setBillAmount('');
      setBillOverrideReason('');
      await Promise.all([loadList(), loadDetail(detail.agreement.id)]);
    } finally {
      setBusy(false);
    }
  };

  const handleRecordPayment = async (billId: string) => {
    if (!detail) return;
    const amt = parseFloat(payAmount);
    if (!amt || amt <= 0 || !payDate || !payVoucher.trim()) {
      toast('Enter amount paid, paid date, and voucher number.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/vendors/${detail.agreement.id}/bills`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          billId,
          amountPaid: amt,
          paidDate: payDate,
          voucherNo: payVoucher.trim(),
        }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(out?.error?.message || 'Could not record payment', 'error');
        return;
      }
      toast('Payment recorded.');
      setPayingBillId(null);
      setPayAmount('');
      setPayVoucher('');
      await Promise.all([loadList(), loadDetail(detail.agreement.id)]);
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadDetailCsv = () => {
    if (!detail) return;
    const csv = buildQuotationCsvTemplate(
      detail.itemAllowances.map((it) => ({
        id: it.foodItemId,
        serial: it.serial,
        name: it.name,
        orderUnit: it.orderUnit,
        unitPriceRs: it.unitPriceRs,
        monthlyBudgetRs: it.monthlyBudgetRs,
        yearlyBudgetRs: it.yearlyBudgetRs,
        minRemainingRs: it.minRemainingRs,
      })),
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `quotation_${detail.agreement.reference.replace(/[^a-zA-Z0-9_-]/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleUploadDetailCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !detail) return;
    const text = await file.text();
    const parsed = parseQuotationCsv(
      text,
      detail.itemAllowances.map((it) => ({
        id: it.foodItemId,
        serial: it.serial,
        name: it.name,
        orderUnit: it.orderUnit,
        unitPriceRs: it.unitPriceRs,
      })),
    );
    if (parsed.error) {
      toast(parsed.error, 'error');
      return;
    }
    if (parsed.matched.length === 0) {
      toast('No matching items from this agreement were found in the CSV file.', 'error');
      return;
    }
    const prices = parsed.matched
      .filter((r) => r.unitPriceRs !== null && r.unitPriceRs > 0)
      .map((r) => ({ foodItemId: r.foodItemId, unitPriceRs: r.unitPriceRs! }));
    const allowances = parsed.matched
      .filter((r) => r.monthlyBudgetRs !== null || r.yearlyBudgetRs !== null || r.minRemainingRs !== null)
      .map((r) => ({
        foodItemId: r.foodItemId,
        budgetRs: r.monthlyBudgetRs,
        yearlyBudgetRs: r.yearlyBudgetRs,
        minRemainingRs: r.minRemainingRs,
      }));
    if (prices.length === 0 && allowances.length === 0) {
      toast('CSV matched items, but no valid unit prices or budgets were found.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/vendors/${detail.agreement.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update_prices', prices, allowances }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(out?.error?.message || 'Could not apply quotation CSV.', 'error');
        return;
      }
      toast(out.message || `Updated ${prices.length} agreed unit price(s) from ${file.name}.`);
      await Promise.all([loadList(), loadDetail(detail.agreement.id)]);
    } finally {
      setBusy(false);
    }
  };

  const handleResolveComplaint = async (reviewId: string) => {
    if (!detail) return;
    if (resolveNote.trim().length < 3) {
      toast('Enter a resolution note (at least 3 characters).', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/vendor-reviews/${reviewId}/resolve`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resolutionNote: resolveNote.trim() }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(out?.error?.message || 'Could not resolve complaint', 'error');
        return;
      }
      toast('Complaint marked resolved.');
      setResolvingId(null);
      setResolveNote('');
      await Promise.all([loadList(), loadDetail(detail.agreement.id)]);
    } finally {
      setBusy(false);
    }
  };

  const renderTable = (rows: AgreementListRow[], emptyMsg: string) => (
    <div className="overflow-x-auto border border-line rounded-l bg-surface">
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr className="bg-sunken text-muted text-[12px]">
            <th className="py-2.5 px-2 text-left">Supplier</th>
            <th className="py-2.5 px-2 text-left">Food groups</th>
            <th className="py-2.5 px-2 text-left">Reference</th>
            <th className="py-2.5 px-2 text-left">Dates</th>
            <th className="py-2.5 px-2 text-right">Days left</th>
            <th className="py-2.5 px-2 text-left">Status</th>
            <th className="py-2.5 px-2 text-left">Added by</th>
            <th className="py-2.5 px-2 text-left">Added on</th>
            <th className="py-2.5 px-2 text-right">Avg rating</th>
            <th className="py-2.5 px-2 text-right">Complaints</th>
            <th className="py-2.5 px-2 text-right">Paid so far</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={11} className="p-5 text-muted">
                {emptyMsg}
              </td>
            </tr>
          ) : (
            rows.map((ag) => (
              <tr
                key={ag.id}
                onClick={() => setSelectedId(ag.id)}
                className="border-t border-line cursor-pointer hover:bg-sunken transition-colors"
              >
                <td className="py-2.5 px-2 font-bold text-primary">{ag.supplierName}</td>
                <td className="py-2.5 px-2">{ag.groupSummary}</td>
                <td className="py-2.5 px-2 tabular-nums">{ag.reference}</td>
                <td className="py-2.5 px-2 tabular-nums whitespace-nowrap">
                  {fmtDate(ag.startDate)}–{fmtDate(ag.endDate)}
                </td>
                <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap">
                  {ag.isEnded ? '—' : `${ag.daysLeft} d`}
                </td>
                <td className="py-2.5 px-2">
                  <span
                    className={`inline-block text-[12px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${
                      ag.status === 'ENDED'
                        ? 'bg-sunken text-muted'
                        : ag.status === 'ENDING_SOON'
                          ? 'bg-turmeric-soft text-[#7A5600] dark:text-turmeric'
                          : 'bg-ok-soft text-ok'
                    }`}
                  >
                    {ag.status === 'ENDING_SOON'
                      ? 'Ending soon'
                      : ag.status === 'ENDED'
                        ? 'Ended'
                        : ag.status === 'UPCOMING'
                          ? 'Upcoming'
                          : 'Active'}
                  </span>
                </td>
                <td className="py-2.5 px-2">
                  <span className="block font-medium">{ag.addedBy.fullName}</span>
                  <span className="text-[11px] text-muted">{ag.addedBy.designation}</span>
                </td>
                <td className="py-2.5 px-2 tabular-nums whitespace-nowrap">
                  {new Date(ag.addedAt).toLocaleDateString('en-GB', { timeZone: 'Asia/Colombo' })}
                </td>
                <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap">
                  {ag.avgRating !== null ? `${ag.avgRating} ★ (${ag.reviewCount})` : '—'}
                </td>
                <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap">
                  {ag.openComplaints > 0 ? (
                    <span className="inline-block text-[12px] font-bold px-2 py-0.5 rounded-full bg-alert-soft text-alert">
                      {ag.openComplaints} open
                    </span>
                  ) : (
                    '0'
                  )}
                </td>
                <td className="py-2.5 px-2 text-right tabular-nums font-medium whitespace-nowrap">{fmtRs(ag.paidSoFarRs)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );

  const filteredReviews = (detail?.reviews || []).filter((r) => {
    if (reviewFilter === 'REVIEW') return r.type === 'REVIEW';
    if (reviewFilter === 'COMPLAINT') return r.type === 'COMPLAINT';
    if (reviewFilter === 'OPEN') return r.type === 'COMPLAINT' && r.status === 'OPEN';
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold mb-1">Vendors &amp; supplier agreements</h1>
          <p className="text-muted m-0">
            Record supplier agreements, monthly allowances, bills &amp; payments, and vendor reviews.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href="/api/v1/vendors?export=pdf"
            target="_blank"
            rel="noreferrer"
            className="min-h-[42px] px-3.5 inline-flex items-center gap-1.5 rounded-m border border-line bg-surface hover:bg-sunken font-bold text-[14px]"
          >
            <Download className="w-4 h-4" />
            Export PDF
          </a>
          <a
            href="/api/v1/vendors?export=xlsx"
            className="min-h-[42px] px-3.5 inline-flex items-center gap-1.5 rounded-m border border-line bg-surface hover:bg-sunken font-bold text-[14px]"
          >
            <Download className="w-4 h-4" />
            Export Excel
          </a>
          {canManage && (
            <button
              type="button"
              onClick={() => setShowAdd(true)}
              className="min-h-[42px] px-4 inline-flex items-center gap-1.5 rounded-m bg-primary text-primary-ink font-bold text-[14px]"
            >
              <Plus className="w-4 h-4" />
              Add agreement
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="space-y-4">
          <div className="h-24 bg-surface border border-line rounded-l animate-pulse" />
          <div className="h-64 bg-surface border border-line rounded-l animate-pulse" />
        </div>
      ) : error ? (
        <div role="alert" className="bg-alert-soft border border-alert rounded-l p-5 flex items-center justify-between gap-4">
          <span className="font-bold text-alert">{error}</span>
          <button type="button" onClick={loadList} className="min-h-[40px] px-4 rounded-m bg-primary text-primary-ink font-bold">
            Retry
          </button>
        </div>
      ) : (
        <>
          {/* Lead Panel */}
          <div className="space-y-3">
            {uncoveredGroups.length > 0 && (
              <div role="alert" className="p-4 rounded-l bg-alert-soft border border-alert space-y-1">
                <strong className="text-alert block text-[15px]">
                  Food group{uncoveredGroups.length > 1 ? 's' : ''} without an active supplier
                </strong>
                <p className="m-0 text-[15px]">
                  No active agreement today for:{' '}
                  <strong>{uncoveredGroups.map((g) => `${g.name} (Group ${g.groupNo})`).join(', ')}</strong>. Items in
                  these groups are blocked for Medical Officers until a new agreement starts.
                </p>
              </div>
            )}

            {endingSoon.length > 0 ? (
              <div className="p-4 rounded-l bg-turmeric-soft border border-turmeric space-y-1.5">
                <strong className="block text-[15px]">Agreements ending in the next 60 days</strong>
                <ul className="m-0 pl-5 space-y-1 text-[15px]">
                  {endingSoon.map((ag) => (
                    <li key={ag.id}>
                      {ag.groupSummary} agreement with <strong>{ag.supplierName}</strong> ends on{' '}
                      <strong>{fmtDate(ag.endDate)}</strong> ({ag.daysLeft} days left). Add the next agreement.
                    </li>
                  ))}
                </ul>
              </div>
            ) : uncoveredGroups.length === 0 ? (
              <div className="p-4 rounded-l bg-ok-soft border border-ok/30 flex items-center gap-3">
                <span className="w-8 h-8 rounded-full bg-ok text-white font-bold grid place-items-center shrink-0">✓</span>
                <strong className="text-[16px]">All current agreements are valid.</strong>
              </div>
            ) : null}
          </div>

          {/* Tabs */}
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['TENDER', 'Provisions suppliers'],
                ['GOVERNMENT', 'Government supplier'],
                ['STANDBY', 'Standby meal vendor'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                aria-pressed={tab === k}
                onClick={() => setTab(k)}
                className={`min-h-[44px] px-4 rounded-m font-bold text-[15px] border ${
                  tab === k ? 'bg-primary text-primary-ink border-primary' : 'bg-surface border-line hover:bg-sunken'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Current Agreements */}
          <section className="space-y-2.5">
            <h2 className="text-[20px] font-bold m-0">Current agreements</h2>
            {renderTable(currentAgreements, 'No current agreements in this category.')}
          </section>

          {/* Past Agreements grouped by year */}
          <section className="space-y-3 pt-2">
            <h2 className="text-[20px] font-bold m-0">Past agreements (read-only history)</h2>
            {pastYears.length === 0 ? (
              <div className="bg-surface border border-line rounded-l p-5 text-muted">
                No past agreements recorded in this category.
              </div>
            ) : (
              pastYears.map((yr) => (
                <div key={yr} className="space-y-2">
                  <h3 className="text-[16px] font-bold text-muted m-0">{yr}</h3>
                  {renderTable(pastByYear.get(yr) || [], '')}
                </div>
              ))
            )}
          </section>
        </>
      )}

      {/* Agreement Side Panel */}
      {selectedId && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/40" role="dialog" aria-modal="true" aria-label="Agreement details">
          <div className="w-full max-w-[820px] bg-bg h-full flex flex-col border-l border-line shadow-xl">
            <header className="px-6 py-4 bg-surface border-b border-line flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[22px] font-bold m-0">
                  {detail?.agreement.supplier.name || 'Loading agreement…'}
                </h2>
                {detail && (
                  <p className="text-[14px] text-muted m-0 mt-0.5">
                    {detail.agreement.typeLabel} · Ref <strong>{detail.agreement.reference}</strong> ·{' '}
                    {fmtDate(detail.agreement.startDate)}–{fmtDate(detail.agreement.endDate)}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                aria-label="Close panel"
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-m border border-line bg-surface hover:bg-sunken"
              >
                <X className="w-5 h-5" />
              </button>
            </header>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {detailLoading || !detail ? (
                <div className="h-56 bg-surface border border-line rounded-l animate-pulse" />
              ) : (
                <>
                  {/* Status & Action Buttons (Ended agreements are strictly read-only!) */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`text-[13px] font-bold px-3 py-1 rounded-full ${
                        detail.agreement.isEnded
                          ? 'bg-sunken text-muted'
                          : detail.agreement.status === 'ENDING_SOON'
                            ? 'bg-turmeric-soft text-[#7A5600]'
                            : 'bg-ok-soft text-ok'
                      }`}
                    >
                      {detail.agreement.isEnded
                        ? 'Ended (Read-only)'
                        : detail.agreement.status === 'ENDING_SOON'
                          ? `Ending soon (${detail.agreement.daysLeft} days left)`
                          : 'Active'}
                    </span>
                    <span className="text-[13px] text-muted">
                      Added by <strong>{detail.agreement.addedBy.fullName}</strong> ({detail.agreement.addedBy.designation}) on{' '}
                      {new Date(detail.agreement.addedAt).toLocaleDateString('en-GB', { timeZone: 'Asia/Colombo' })}
                    </span>
                  </div>

                  {detail.agreement.endedReasonLabel && (
                    <div className="p-3.5 rounded-m bg-sunken border border-line text-[14px]">
                      <strong>Ended early reason:</strong>{' '}
                      {detail.agreement.endedReasonOther
                        ? `Other: ${detail.agreement.endedReasonOther}`
                        : detail.agreement.endedReasonLabel}
                    </div>
                  )}

                  {canManage && !detail.agreement.isEnded && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setExtDate('');
                          setExtCopyLimits(true);
                          setPanelAction(panelAction === 'EXTEND' ? 'NONE' : 'EXTEND');
                        }}
                        className="min-h-[38px] px-3.5 rounded-m border border-line bg-surface hover:bg-sunken font-bold text-[14px]"
                      >
                        Extend
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEdStart(detail.agreement.startDate);
                          setEdEnd(detail.agreement.endDate);
                          setPanelAction(panelAction === 'DATES' ? 'NONE' : 'DATES');
                        }}
                        className="min-h-[38px] px-3.5 rounded-m border border-line bg-surface hover:bg-sunken font-bold text-[14px]"
                      >
                        Edit dates
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCEmail(detail.agreement.supplier.email || '');
                          setCPhone(detail.agreement.supplier.phone || '');
                          setCAddr(detail.agreement.supplier.address || '');
                          setPanelAction(panelAction === 'CONTACT' ? 'NONE' : 'CONTACT');
                        }}
                        className="min-h-[38px] px-3.5 rounded-m border border-line bg-surface hover:bg-sunken font-bold text-[14px]"
                      >
                        Edit contact details
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEndDate(new Date().toISOString().slice(0, 10));
                          setEndReason('');
                          setEndReasonOther('');
                          setEndShowErr(false);
                          setPanelAction(panelAction === 'END_EARLY' ? 'NONE' : 'END_EARLY');
                        }}
                        className="min-h-[38px] px-3.5 rounded-m border border-alert text-alert bg-surface hover:bg-alert-soft font-bold text-[14px]"
                      >
                        End early
                      </button>
                    </div>
                  )}

                  {/* Inline Action Forms */}
                  {panelAction === 'EXTEND' && (
                    <div className="p-4 rounded-m bg-surface border border-primary space-y-3">
                      <strong className="block">Extend agreement</strong>
                      <div className="flex flex-col gap-1">
                        <label htmlFor="ext-date" className="text-[14px] font-bold">New end date</label>
                        <input
                          id="ext-date"
                          type="date"
                          value={extDate}
                          onChange={(e) => setExtDate(e.target.value)}
                          className="min-h-[42px] px-3 rounded-s border border-line bg-bg w-fit"
                        />
                      </div>
                      <label className="flex items-center gap-2 text-[14px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={extCopyLimits}
                          onChange={(e) => setExtCopyLimits(e.target.checked)}
                          className="w-4 h-4 accent-primary"
                        />
                        Copy last month&apos;s allowance to the new months
                      </label>
                      <div className="flex gap-2">
                        <button type="button" disabled={busy || !extDate} onClick={handleExtend} className="min-h-[40px] px-4 rounded-m bg-primary text-primary-ink font-bold disabled:opacity-50">
                          Save extension
                        </button>
                        <button type="button" onClick={() => setPanelAction('NONE')} className="min-h-[40px] px-4 rounded-m border border-line bg-surface font-bold">
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {panelAction === 'DATES' && (
                    <div className="p-4 rounded-m bg-surface border border-primary space-y-3">
                      <strong className="block">Edit agreement dates</strong>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="flex flex-col gap-1">
                          <label htmlFor="ed-start" className="text-[14px] font-bold">Start date</label>
                          <input id="ed-start" type="date" value={edStart} onChange={(e) => setEdStart(e.target.value)} className="min-h-[42px] px-3 rounded-s border border-line bg-bg" />
                        </div>
                        <div className="flex flex-col gap-1">
                          <label htmlFor="ed-end" className="text-[14px] font-bold">End date</label>
                          <input id="ed-end" type="date" value={edEnd} onChange={(e) => setEdEnd(e.target.value)} className="min-h-[42px] px-3 rounded-s border border-line bg-bg" />
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <button type="button" disabled={busy} onClick={handleEditDates} className="min-h-[40px] px-4 rounded-m bg-primary text-primary-ink font-bold">
                          Save dates
                        </button>
                        <button type="button" onClick={() => setPanelAction('NONE')} className="min-h-[40px] px-4 rounded-m border border-line bg-surface font-bold">
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {panelAction === 'CONTACT' && (
                    <div className="p-4 rounded-m bg-surface border border-primary space-y-3">
                      <strong className="block">Edit supplier contact details</strong>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="flex flex-col gap-1">
                          <label htmlFor="c-email" className="text-[14px] font-bold">Email</label>
                          <input id="c-email" type="email" value={cEmail} onChange={(e) => setCEmail(e.target.value)} className="min-h-[42px] px-3 rounded-s border border-line bg-bg" />
                        </div>
                        <div className="flex flex-col gap-1">
                          <label htmlFor="c-phone" className="text-[14px] font-bold">Phone</label>
                          <input id="c-phone" value={cPhone} onChange={(e) => setCPhone(e.target.value)} className="min-h-[42px] px-3 rounded-s border border-line bg-bg" />
                        </div>
                        <div className="flex flex-col gap-1 sm:col-span-2">
                          <label htmlFor="c-addr" className="text-[14px] font-bold">Address</label>
                          <input id="c-addr" value={cAddr} onChange={(e) => setCAddr(e.target.value)} className="min-h-[42px] px-3 rounded-s border border-line bg-bg" />
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <button type="button" disabled={busy} onClick={handleEditContact} className="min-h-[40px] px-4 rounded-m bg-primary text-primary-ink font-bold">
                          Save contact
                        </button>
                        <button type="button" onClick={() => setPanelAction('NONE')} className="min-h-[40px] px-4 rounded-m border border-line bg-surface font-bold">
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {panelAction === 'END_EARLY' && (
                    <div className="p-4 rounded-m bg-alert-soft border border-alert space-y-3">
                      <strong className="block text-alert">End agreement early</strong>
                      <p className="text-[14px] m-0">
                        Existing monthly limits are kept. Items without another agreement will be blocked for doctors after the end date.
                      </p>
                      <div className="flex flex-col gap-1">
                        <label htmlFor="end-date" className="text-[14px] font-bold">End date</label>
                        <input id="end-date" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="min-h-[42px] px-3 rounded-s border border-line bg-surface w-fit" />
                      </div>
                      <ChoiceWithOther
                        id="end-reason"
                        label="Reason for ending early"
                        options={END_REASON_OPTIONS}
                        value={endReason}
                        otherText={endReasonOther}
                        onChange={setEndReason}
                        onOtherChange={setEndReasonOther}
                        showError={endShowErr}
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy || !endDate || !endReason || isEndOtherInvalid}
                          onClick={handleEndEarly}
                          className="min-h-[40px] px-4 rounded-m bg-alert text-white font-bold disabled:opacity-45 disabled:cursor-not-allowed"
                        >
                          Confirm end early
                        </button>
                        <button type="button" onClick={() => setPanelAction('NONE')} className="min-h-[40px] px-4 rounded-m border border-line bg-surface font-bold">
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Contact Details */}
                  <section className="bg-surface border border-line rounded-m p-4 space-y-1 text-[14px]">
                    <h3 className="text-[16px] font-bold m-0 mb-2">Contact details</h3>
                    <div><strong>Phone:</strong> {detail.agreement.supplier.phone}</div>
                    <div><strong>Email:</strong> {detail.agreement.supplier.email || '— (Phone order supplier)'}</div>
                    <div><strong>Address:</strong> {detail.agreement.supplier.address || '—'}</div>
                    {detail.agreement.notes && <div className="pt-1 text-muted">{detail.agreement.notes}</div>}
                  </section>

                  {/* Supply Scope */}
                  <section className="bg-surface border border-line rounded-m p-4 space-y-2 text-[14px]">
                    <h3 className="text-[16px] font-bold m-0">What they agreed to supply</h3>
                    {detail.agreement.type === 'STANDBY' ? (
                      <p className="m-0">Ready-made meals for special situations (linked to Standby meals).</p>
                    ) : (
                      <>
                        <div className="flex flex-wrap gap-2">
                          {detail.agreement.includedGroups.map((g) => (
                            <span key={g.groupNo} className="px-3 py-1 rounded-full bg-primary-soft text-primary font-bold text-[13px]">
                              Group {g.groupNo} — {g.label}
                            </span>
                          ))}
                        </div>
                        {detail.agreement.excludedItems.length > 0 && (
                          <div className="pt-1 text-muted">
                            <strong>Not supplied (unticked):</strong>{' '}
                            {detail.agreement.excludedItems.map((it) => `${it.name} (${it.serial})`).join(', ')}
                          </div>
                        )}
                      </>
                    )}
                  </section>

                  {/* Money Summary (C-6.3) */}
                  <section className="bg-surface border border-line rounded-m p-4 space-y-3">
                    <h3 className="text-[16px] font-bold m-0">Money summary</h3>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[14px]">
                      {detail.moneySummary.agreedAmount !== null && (
                        <div className="p-3 rounded-s bg-bg border border-line">
                          <span className="block text-[12px] text-muted">Agreed amount</span>
                          <strong className="tabular-nums text-[16px]">{fmtRs(detail.moneySummary.agreedAmount)}</strong>
                        </div>
                      )}
                      <div className="p-3 rounded-s bg-bg border border-line">
                        <span className="block text-[12px] text-muted">Allocated (Yearly Rs)</span>
                        <strong className="tabular-nums text-[16px]">{fmtRs(detail.moneySummary.allocatedRs)}</strong>
                      </div>
                      <div className="p-3 rounded-s bg-bg border border-line">
                        <span className="block text-[12px] text-muted">Ordered so far</span>
                        <strong className="tabular-nums text-[16px]">{fmtRs(detail.moneySummary.orderedSoFarRs)}</strong>
                      </div>
                      <div className="p-3 rounded-s bg-bg border border-line">
                        <span className="block text-[12px] text-muted">Paid so far</span>
                        <strong className="tabular-nums text-[16px]">{fmtRs(detail.moneySummary.paidSoFarRs)}</strong>
                      </div>
                    </div>

                    {detail.moneySummary.allocatedExceedsAgreed && (
                      <div className="p-3 rounded-s bg-turmeric-soft text-[14px] font-bold">
                        Item allowances add up to more than the agreed amount.
                      </div>
                    )}

                    {detail.moneySummary.agreedAmount !== null && detail.moneySummary.pctUsed !== null && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[14px]">
                          <span>
                            Remaining: <strong className="tabular-nums">{fmtRs(detail.moneySummary.remainingRs)}</strong>
                          </span>
                          <span
                            className={`text-[12px] font-bold px-2.5 py-0.5 rounded-full ${
                              detail.moneySummary.usageTone === 'red'
                                ? 'bg-alert text-white'
                                : detail.moneySummary.usageTone === 'amber'
                                  ? 'bg-turmeric text-white'
                                  : 'bg-ok-soft text-ok'
                            }`}
                          >
                            {detail.moneySummary.pctUsed}% used
                          </span>
                        </div>
                        <div className="h-2.5 w-full rounded-full bg-sunken overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              detail.moneySummary.usageTone === 'red'
                                ? 'bg-alert'
                                : detail.moneySummary.usageTone === 'amber'
                                  ? 'bg-turmeric'
                                  : 'bg-primary'
                            }`}
                            style={{ width: `${Math.min(100, detail.moneySummary.pctUsed)}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </section>

                  {/* Bills & Payments (C-6.1 & C-6.2) */}
                  <section className="space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="text-[16px] font-bold m-0">Bills and payments</h3>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => setPanelAction(panelAction === 'ADD_BILL' ? 'NONE' : 'ADD_BILL')}
                          className="min-h-[36px] px-3.5 rounded-m bg-primary text-primary-ink font-bold text-[13px]"
                        >
                          + Enter monthly bill
                        </button>
                      )}
                    </div>

                    {panelAction === 'ADD_BILL' && (
                      <div className="p-4 rounded-m bg-surface border border-primary space-y-3 text-[14px]">
                        <strong className="block">Enter supplier monthly bill</strong>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <div className="flex flex-col gap-1">
                            <label htmlFor="bill-m" className="font-bold">Bill month</label>
                            <input id="bill-m" type="month" value={billMonth} onChange={(e) => setBillMonth(e.target.value)} className="min-h-[40px] px-3 rounded-s border border-line bg-bg" />
                          </div>
                          <div className="flex flex-col gap-1">
                            <label htmlFor="bill-recv" className="font-bold">Bill received date</label>
                            <input
                              id="bill-recv"
                              type="date"
                              required
                              max={todayIso}
                              value={billReceivedDate}
                              onChange={(e) => setBillReceivedDate(e.target.value)}
                              className="min-h-[40px] px-3 rounded-s border border-line bg-bg"
                            />
                          </div>
                          <div className="flex flex-col gap-1">
                            <label htmlFor="bill-amt" className="font-bold">Bill amount (Rs)</label>
                            <input id="bill-amt" type="number" min="0" step="0.01" value={billAmount} onChange={(e) => setBillAmount(e.target.value)} className="min-h-[40px] px-3 rounded-s border border-line bg-bg tabular-nums" />
                          </div>
                          <div className="flex flex-col gap-1">
                            <span className="font-bold">Ordered this month (read-only)</span>
                            <div className="min-h-[40px] px-3 rounded-s border border-line bg-sunken flex items-center tabular-nums">
                              {fmtRs(billOrderedPreview)}
                            </div>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="flex flex-col gap-1">
                            <label htmlFor="bill-short" className="font-bold">
                              Shortage deduction (Rs) — Health 945 auto: {fmtRs(billAutoShortage)}
                            </label>
                            <input id="bill-short" type="number" min="0" step="0.01" value={billShortage} onChange={(e) => setBillShortage(e.target.value)} className="min-h-[40px] px-3 rounded-s border border-line bg-bg tabular-nums" />
                          </div>
                          <div className="flex flex-col gap-1">
                            <span className="font-bold">Amount payable (calculated)</span>
                            <div className="min-h-[40px] px-3 rounded-s border border-line bg-sunken flex items-center font-bold tabular-nums">
                              {fmtRs(Math.max(0, (parseFloat(billAmount) || 0) - (parseFloat(billShortage) || 0)))}
                            </div>
                          </div>
                        </div>
                        {Math.abs((parseFloat(billShortage) || 0) - billAutoShortage) > 0.009 && (
                          <div className="flex flex-col gap-1">
                            <label htmlFor="bill-ov" className="font-bold text-alert">
                              Reason for changing shortage deduction (required)
                            </label>
                            <input id="bill-ov" value={billOverrideReason} onChange={(e) => setBillOverrideReason(e.target.value)} placeholder="Explain why deduction differs from Health 945" className="min-h-[40px] px-3 rounded-s border border-alert bg-bg" />
                          </div>
                        )}
                        <div className="flex gap-2">
                          <button type="button" disabled={busy} onClick={handleAddBill} className="min-h-[40px] px-4 rounded-m bg-primary text-primary-ink font-bold">
                            Save bill
                          </button>
                          <button type="button" onClick={() => setPanelAction('NONE')} className="min-h-[40px] px-4 rounded-m border border-line bg-surface font-bold">
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="overflow-x-auto border border-line rounded-m bg-surface">
                      <table className="w-full border-collapse text-[13px]">
                        <thead>
                          <tr className="bg-sunken text-muted">
                            <th className="py-2 px-2.5 text-left">Month</th>
                            <th className="py-2 px-2 text-right">Bill (Rs)</th>
                            <th className="py-2 px-2 text-right">Ordered</th>
                            <th className="py-2 px-2 text-right">Shortage</th>
                            <th className="py-2 px-2 text-right">Payable</th>
                            <th className="py-2 px-2 text-right">Paid / Voucher</th>
                            <th className="py-2 px-2 text-left">Status &amp; notes</th>
                            {canManage && <th className="py-2 px-2"></th>}
                          </tr>
                        </thead>
                        <tbody>
                          {detail.bills.length === 0 ? (
                            <tr>
                              <td colSpan={canManage ? 8 : 7} className="p-4 text-muted">
                                No monthly bills recorded for this agreement yet.
                              </td>
                            </tr>
                          ) : (
                            detail.bills.map((b) => (
                              <React.Fragment key={b.id}>
                                <tr className="border-t border-line align-top">
                                  <td className="py-2.5 px-2.5 font-bold tabular-nums">
                                    {b.billMonth}
                                    {b.receivedDate && (
                                      <span className="block text-[11px] font-normal text-muted">
                                        Rec. {fmtDate(b.receivedDate)}
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-2 text-right tabular-nums">{fmtRs(b.billAmount)}</td>
                                  <td className="py-2.5 px-2 text-right tabular-nums text-muted">{fmtRs(b.orderedThisMonthRs)}</td>
                                  <td className="py-2.5 px-2 text-right tabular-nums">
                                    {fmtRs(b.shortageDeduction)}
                                    {b.deductionOverrideReason && (
                                      <span className="block text-[11px] text-muted">{b.deductionOverrideReason}</span>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-2 text-right tabular-nums font-bold">{fmtRs(b.amountPayable)}</td>
                                  <td className="py-2.5 px-2 text-right tabular-nums">
                                    {b.amountPaid ? (
                                      <>
                                        <div>{fmtRs(b.amountPaid)}</div>
                                        <span className="block text-[11px] text-muted">
                                          {b.paidDate ? fmtDate(b.paidDate) : ''} {b.voucherNo ? `· ${b.voucherNo}` : ''}
                                        </span>
                                      </>
                                    ) : (
                                      '—'
                                    )}
                                  </td>
                                  <td className="py-2.5 px-2 space-y-1">
                                    <span
                                      className={`inline-block text-[11px] font-bold px-2 py-0.5 rounded-full ${
                                        b.status === 'PAID' ? 'bg-ok-soft text-ok' : 'bg-sunken text-text'
                                      }`}
                                    >
                                      {b.statusLabel}
                                    </span>
                                    {b.badges.map((bd) => (
                                      <span
                                        key={bd.code}
                                        className="block text-[11px] font-bold px-2 py-0.5 rounded-full bg-turmeric-soft text-[#7A5600] dark:text-turmeric w-fit"
                                      >
                                        {bd.label}
                                      </span>
                                    ))}
                                  </td>
                                  {canManage && (
                                    <td className="py-2.5 px-2 text-right">
                                      {b.status !== 'PAID' && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setPayingBillId(b.id);
                                            setPayAmount(String(b.amountPayable));
                                            setPayDate(new Date().toISOString().slice(0, 10));
                                            setPayVoucher('');
                                          }}
                                          className="text-primary underline font-bold text-[12px]"
                                        >
                                          Record payment
                                        </button>
                                      )}
                                    </td>
                                  )}
                                </tr>
                                {payingBillId === b.id && (
                                  <tr className="bg-bg border-t border-line">
                                    <td colSpan={8} className="p-3">
                                      <div className="flex flex-wrap items-end gap-2">
                                        <div className="flex flex-col gap-1">
                                          <label className="text-[12px] font-bold">Amount paid (Rs)</label>
                                          <input type="number" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="w-32 min-h-[36px] px-2 rounded-s border border-line bg-surface tabular-nums" />
                                        </div>
                                        <div className="flex flex-col gap-1">
                                          <label className="text-[12px] font-bold">Paid date</label>
                                          <input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="min-h-[36px] px-2 rounded-s border border-line bg-surface" />
                                        </div>
                                        <div className="flex flex-col gap-1">
                                          <label className="text-[12px] font-bold">Voucher no.</label>
                                          <input value={payVoucher} onChange={(e) => setPayVoucher(e.target.value)} placeholder="PV/2026/..." className="w-36 min-h-[36px] px-2 rounded-s border border-line bg-surface" />
                                        </div>
                                        <button type="button" disabled={busy} onClick={() => handleRecordPayment(b.id)} className="min-h-[36px] px-3 rounded-s bg-primary text-primary-ink font-bold text-[13px]">
                                          Save payment
                                        </button>
                                        <button type="button" onClick={() => setPayingBillId(null)} className="min-h-[36px] px-3 rounded-s border border-line bg-surface text-[13px]">
                                          Cancel
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                )}
                              </React.Fragment>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  {/* Agreed Prices, Monthly Allowances & Agreement-Period Spend (C-7.1 & C-7.3) */}
                  {detail.itemAllowances.length > 0 && (
                    <section className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-[16px] font-bold m-0">Agreed prices, monthly allowances &amp; spend</h3>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            ref={detailCsvRef}
                            type="file"
                            accept=".csv,text/csv"
                            onChange={handleUploadDetailCsv}
                            className="hidden"
                          />
                          {canManage && !detail.agreement.isEnded && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => detailCsvRef.current?.click()}
                              className="min-h-[34px] px-3 rounded-m bg-primary text-primary-ink font-bold text-[12px] inline-flex items-center gap-1.5 disabled:opacity-50"
                            >
                              <Upload className="w-3.5 h-3.5" />
                              Upload quotation CSV
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={handleDownloadDetailCsv}
                            className="min-h-[34px] px-2.5 rounded-m border border-line bg-surface hover:bg-sunken font-bold text-[12px] inline-flex items-center gap-1"
                          >
                            <Download className="w-3.5 h-3.5" />
                            CSV template
                          </button>
                          <Link href="/limits" className="text-[13px] text-primary underline font-bold">
                            Open Budget &amp; limits
                          </Link>
                        </div>
                      </div>
                      <div className="overflow-x-auto border border-line rounded-m bg-surface max-h-72">
                        <table className="w-full border-collapse text-[13px]">
                          <thead className="sticky top-0 bg-sunken text-muted">
                            <tr>
                              <th className="py-2 px-2.5 text-left">Item</th>
                              <th className="py-2 px-2 text-right">Agreed price</th>
                              <th className="py-2 px-2 text-right">Monthly Rs</th>
                              <th className="py-2 px-2 text-right">Yearly Rs</th>
                              <th className="py-2 px-2 text-right">Block under</th>
                              <th className="py-2 px-2 text-right">Delivered / Spent (Rs)</th>
                            </tr>
                          </thead>
                          <tbody>
                            {detail.itemAllowances.map((it) => (
                              <tr key={it.foodItemId} className="border-t border-line">
                                <td className="py-2 px-2.5 font-medium">
                                  {it.name} <span className="text-muted text-[12px]">({it.serial})</span>
                                </td>
                                <td className="py-2 px-2 text-right tabular-nums">
                                  {it.unitPriceRs > 0 ? `${fmtRs(it.unitPriceRs)} / ${it.orderUnit}` : '—'}
                                </td>
                                <td className="py-2 px-2 text-right tabular-nums">{fmtRs(it.monthlyBudgetRs)}</td>
                                <td className="py-2 px-2 text-right tabular-nums">{fmtRs(it.yearlyBudgetRs)}</td>
                                <td className="py-2 px-2 text-right tabular-nums">{fmtRs(it.minRemainingRs)}</td>
                                <td className="py-2 px-2 text-right tabular-nums font-bold">{fmtRs(it.spentInAgreementPeriodRs)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}

                  {/* Agreement History for this Supplier */}
                  <section className="space-y-2">
                    <h3 className="text-[16px] font-bold m-0">Agreement history for {detail.agreement.supplier.name}</h3>
                    <div className="bg-surface border border-line rounded-m divide-y divide-line text-[14px]">
                      {detail.supplierHistory.map((h) => (
                        <button
                          key={h.id}
                          type="button"
                          onClick={() => setSelectedId(h.id)}
                          className="w-full text-left px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-sunken"
                        >
                          <span>
                            <strong>{h.reference}</strong> · {fmtDate(h.startDate)}–{fmtDate(h.endDate)}
                          </span>
                          <span className="text-[13px] text-muted">{h.status}</span>
                        </button>
                      ))}
                    </div>
                  </section>

                  {/* Reviews & Complaints (C-4.3 & C-5) */}
                  <section className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-[16px] font-bold m-0">Reviews and complaints ({detail.reviews.length})</h3>
                      <div className="flex gap-1.5">
                        {(
                          [
                            ['ALL', 'All'],
                            ['REVIEW', 'Reviews'],
                            ['COMPLAINT', 'Complaints'],
                            ['OPEN', 'Open'],
                          ] as const
                        ).map(([k, lbl]) => (
                          <button
                            key={k}
                            type="button"
                            onClick={() => setReviewFilter(k)}
                            className={`px-2.5 py-1 rounded-full text-[12px] font-bold border ${
                              reviewFilter === k ? 'bg-primary text-primary-ink border-primary' : 'bg-surface border-line'
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="bg-surface border border-line rounded-m divide-y divide-line">
                      {filteredReviews.length === 0 ? (
                        <div className="p-4 text-[14px] text-muted">No matching reviews or complaints.</div>
                      ) : (
                        filteredReviews.map((rv) => (
                          <div key={rv.id} className="p-4 space-y-1.5 text-[14px]">
                            <div className="flex flex-wrap items-center gap-2">
                              <strong>{rv.createdBy.fullName}</strong>
                              <span className="text-[12px] text-muted">({rv.createdBy.roleLabel})</span>
                              <span
                                className={`text-[12px] font-bold px-2 py-0.5 rounded-full ${
                                  rv.type === 'COMPLAINT' ? 'bg-alert-soft text-alert' : 'bg-primary-soft text-primary'
                                }`}
                              >
                                {rv.type === 'COMPLAINT' ? 'Complaint' : 'Review'}
                              </span>
                              {rv.rating !== null && <span className="font-bold text-[#7A5600]">{rv.rating}/5 ★</span>}
                              {rv.status && (
                                <span
                                  className={`text-[12px] font-bold px-2 py-0.5 rounded-full ${
                                    rv.status === 'RESOLVED' ? 'bg-ok-soft text-ok' : 'bg-turmeric-soft text-[#7A5600]'
                                  }`}
                                >
                                  {rv.status === 'RESOLVED' ? 'Resolved' : 'Open'}
                                </span>
                              )}
                              <span className="text-[12px] text-muted ml-auto tabular-nums">
                                {new Date(rv.createdAt).toLocaleDateString('en-GB', { timeZone: 'Asia/Colombo' })}
                              </span>
                            </div>
                            {rv.reasonLabel && (
                              <div className="font-medium">
                                Reason: {rv.reasonOther ? `Other: ${rv.reasonOther}` : rv.reasonLabel}
                              </div>
                            )}
                            {rv.comment && <p className="m-0">{rv.comment}</p>}
                            {rv.status === 'RESOLVED' && rv.resolutionNote && (
                              <div className="p-2.5 rounded-s bg-ok-soft text-[13px]">
                                <strong className="text-ok">Resolved by {rv.resolvedByName}:</strong> {rv.resolutionNote}
                              </div>
                            )}
                            {canManage && rv.type === 'COMPLAINT' && rv.status === 'OPEN' && (
                              <div className="pt-1">
                                {resolvingId === rv.id ? (
                                  <div className="space-y-2 p-3 rounded-s bg-bg border border-line">
                                    <input
                                      value={resolveNote}
                                      onChange={(e) => setResolveNote(e.target.value)}
                                      placeholder="Enter resolution note (required)"
                                      className="w-full min-h-[38px] px-3 rounded-s border border-line bg-surface"
                                    />
                                    <div className="flex gap-2">
                                      <button
                                        type="button"
                                        disabled={busy || resolveNote.trim().length < 3}
                                        onClick={() => handleResolveComplaint(rv.id)}
                                        className="min-h-[36px] px-3 rounded-s bg-primary text-primary-ink font-bold text-[13px] disabled:opacity-45"
                                      >
                                        Confirm resolved
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setResolvingId(null);
                                          setResolveNote('');
                                        }}
                                        className="min-h-[36px] px-3 rounded-s border border-line bg-surface text-[13px]"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setResolvingId(rv.id);
                                      setResolveNote('');
                                    }}
                                    className="min-h-[36px] px-3 rounded-s border border-primary text-primary font-bold text-[13px] hover:bg-primary-soft"
                                  >
                                    Mark complaint resolved
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </section>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      <AddAgreementModal
        open={showAdd}
        suppliers={suppliers}
        foodGroups={foodGroups}
        standbyArrangements={standbyArrangements}
        onClose={() => setShowAdd(false)}
        onSaved={loadList}
        onToast={toast}
      />
    </div>
  );
}

export default function VendorsPage() {
  return (
    <Suspense fallback={<div className="h-56 bg-surface border border-line rounded-l animate-pulse" />}>
      <VendorsPageInner />
    </Suspense>
  );
}
