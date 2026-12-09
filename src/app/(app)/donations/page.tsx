'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useApp } from '@/components/AppShell';
import { ChoiceWithOther } from '@/components/ChoiceWithOther';
import { getAllowedDonationUnits, getDefaultDonationUnit } from '@/domain/donations';

interface DonationRecord {
  id: string;
  date: string;
  donor: string;
  status: string;
  headApproved: boolean;
  ward: { name: string } | null;
  lines: Array<{
    id: string;
    foodItemId: string | null;
    foodItem: { name: string; serial: string } | null;
    otherItemText: string | null;
    qty: string;
    unit: string;
    receivedQty: string | null;
    appliedOrderId: string | null;
  }>;
}

export default function DonationsPage() {
  const { user, toast } = useApp();
  const isClerk = user.roles.includes('CLERK');
  const isKitchen = user.roles.includes('RECEIVING');

  const [donations, setDonations] = useState<DonationRecord[]>([]);
  const [foodItems, setFoodItems] = useState<Array<{ id: string; name: string; baseUnit: string }>>([]);
  const [wards, setWards] = useState<Array<{ id: string; name: string }>>([]);

  // Clerk form
  const [donor, setDonor] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [itemId, setItemId] = useState('');
  const [otherItem, setOtherItem] = useState('');
  const [qty, setQty] = useState('');
  const [unit, setUnit] = useState('kg');
  const [wardId, setWardId] = useState('');
  const [headApproved, setHeadApproved] = useState(false);
  const [showErr, setShowErr] = useState(false);

  // Kitchen confirm modal
  const [confirmTarget, setConfirmTarget] = useState<{ donation: DonationRecord; lineId: string } | null>(null);
  const [recvQty, setRecvQty] = useState('');
  const [recvNote, setRecvNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [donSearch, setDonSearch] = useState('');
  const [donStatusFilter, setDonStatusFilter] = useState<'ALL' | 'RECORDED' | 'RECEIVED'>('ALL');

  const load = useCallback(async () => {
    const res = await fetch('/api/v1/donations', { cache: 'no-store' });
    if (res.ok) {
      const d = await res.json();
      setDonations(d.donations || []);
      setFoodItems(d.foodItems || []);
      setWards(d.wards || []);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const selectedFoodItem = itemId && itemId !== 'OTHER' ? foodItems.find((fi) => fi.id === itemId) ?? null : null;
  const allowedUnits = selectedFoodItem
    ? getAllowedDonationUnits(selectedFoodItem.baseUnit)
    : ['kg', 'each', 'packets', 'litres'];

  const handleItemChange = (nextId: string) => {
    setItemId(nextId);
    if (nextId && nextId !== 'OTHER') {
      const fi = foodItems.find((x) => x.id === nextId);
      if (fi) {
        const nextAllowed = getAllowedDonationUnits(fi.baseUnit);
        if (!nextAllowed.includes(unit)) {
          setUnit(getDefaultDonationUnit(fi.baseUnit));
        }
      }
    }
  };

  const handleRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!donor.trim() || !itemId || !(parseFloat(qty) > 0)) {
      toast('Enter donor, item and quantity', 'error');
      return;
    }
    if (itemId === 'OTHER' && otherItem.trim().length < 3) {
      setShowErr(true);
      toast('You chose Other. Please say what it is.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/v1/donations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date,
          donor: donor.trim(),
          foodItemId: itemId === 'OTHER' ? null : itemId,
          otherItemText: itemId === 'OTHER' ? otherItem.trim() : null,
          qty: parseFloat(qty),
          unit,
          wardId: wardId || null,
          headApproved,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast(d.error?.message || 'Could not record donation', 'error');
        return;
      }
      toast('Donation recorded. Kitchen asked to confirm receipt.');
      setDonor('');
      setItemId('');
      setOtherItem('');
      setQty('');
      setShowErr(false);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = async () => {
    if (!confirmTarget) return;
    const val = parseFloat(recvQty);
    if (isNaN(val) || val < 0) {
      toast('Enter the quantity received', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/donations/${confirmTarget.donation.id}/receive`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lineId: confirmTarget.lineId,
          receivedQty: val,
          note: recvNote.trim() || null,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast(d.error?.message || 'Could not confirm receipt', 'error');
        return;
      }
      toast('Confirmed. Schedule 1 items will be deducted from the next order.');
      setConfirmTarget(null);
      setRecvQty('');
      setRecvNote('');
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <h1 className="text-[28px] font-bold mb-1">Donations</h1>
      <p className="text-muted mb-5">
        {isKitchen && !isClerk
          ? 'Donations recorded by the diet clerk. Confirm what you actually received. Only received quantities are taken off the next order.'
          : 'Record food donated by individuals or organisations. The kitchen then confirms receipt (Circular para 19).'}
      </p>

      {isClerk && (
        <form
          onSubmit={handleRecord}
          className="bg-surface border border-line rounded-l p-6 max-w-[820px] mb-7 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="don-donor" className="font-bold text-[15px]">
                Donor
              </label>
              <input
                id="don-donor"
                required
                value={donor}
                onChange={(e) => setDonor(e.target.value)}
                placeholder="Name or organisation"
                className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="don-date" className="font-bold text-[15px]">
                Date
              </label>
              <input
                id="don-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <ChoiceWithOther
              id="don-item"
              label="Item (raw or packed only)"
              value={itemId}
              otherText={otherItem}
              onChange={handleItemChange}
              onOtherChange={setOtherItem}
              showError={showErr}
              placeholder="e.g. Kurakkan flour"
              options={foodItems.map((fi) => ({ value: fi.id, label: fi.name }))}
            />
            <div className="grid grid-cols-2 gap-2.5">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="don-qty" className="font-bold text-[15px]">
                  Quantity
                </label>
                <input
                  id="don-qty"
                  type="number"
                  step="any"
                  min="0.01"
                  required
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="don-unit" className="font-bold text-[15px]">
                  Unit
                </label>
                <select
                  id="don-unit"
                  value={allowedUnits.includes(unit) ? unit : allowedUnits[0]}
                  onChange={(e) => setUnit(e.target.value)}
                  className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
                >
                  {allowedUnits.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="don-ward" className="font-bold text-[15px]">
                For ward <span className="font-normal text-muted">(optional)</span>
              </label>
              <select
                id="don-ward"
                value={wardId}
                onChange={(e) => setWardId(e.target.value)}
                className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
              >
                <option value="">All wards</option>
                {wards.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>
            <label className="flex items-center justify-between gap-3 pt-4">
              <span>
                <strong className="block text-[15px]">Packed food approved by Head of Institution</strong>
                <span className="text-[13px] text-muted">Needed for packed food (Circular para 19.2)</span>
              </span>
              <input
                type="checkbox"
                checked={headApproved}
                onChange={(e) => setHeadApproved(e.target.checked)}
                className="w-6 h-6 accent-primary"
              />
            </label>
          </div>

          <p className="text-[14px] text-muted m-0">Cooked food cannot be accepted as a donation.</p>
          <button
            type="submit"
            disabled={busy}
            className="min-h-[44px] px-5 rounded-m bg-primary text-primary-ink font-bold disabled:opacity-50"
          >
            Record donation
          </button>
        </form>
      )}

      <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
        <h2 className="text-[20px] font-bold m-0">Donation register</h2>
        <div className="flex flex-wrap items-end gap-2">
          <input
            type="search"
            aria-label="Search donations"
            value={donSearch}
            onChange={(e) => setDonSearch(e.target.value)}
            placeholder="Donor, item, ward…"
            className="min-h-[38px] px-3 rounded-s border border-line bg-surface text-[14px]"
          />
          <select
            aria-label="Filter donation status"
            value={donStatusFilter}
            onChange={(e) => setDonStatusFilter(e.target.value as typeof donStatusFilter)}
            className="min-h-[38px] px-3 rounded-s border border-line bg-surface text-[14px]"
          >
            <option value="ALL">All statuses</option>
            <option value="RECORDED">Waiting for kitchen</option>
            <option value="RECEIVED">Received</option>
          </select>
        </div>
      </div>
      <div className="overflow-x-auto border border-line rounded-l bg-surface">
        <table className="w-full border-collapse">
          <thead>
            <tr className="bg-sunken text-muted text-[14px]">
              <th className="py-2.5 px-4 text-left">Date</th>
              <th className="py-2.5 px-4 text-left">Donor</th>
              <th className="py-2.5 px-4 text-left">Item</th>
              <th className="py-2.5 px-4 text-right">Quantity</th>
              <th className="py-2.5 px-4 text-left">Ward</th>
              <th className="py-2.5 px-4 text-left">Status</th>
              <th className="py-2.5 px-4 text-right"></th>
            </tr>
          </thead>
          <tbody>
            {donations
              .filter((d) => {
                if (donStatusFilter === 'RECORDED' && d.status !== 'RECORDED') return false;
                if (donStatusFilter === 'RECEIVED' && d.status === 'RECORDED') return false;
                if (donSearch.trim()) {
                  const hay = `${d.donor} ${d.date} ${d.ward?.name || ''} ${d.lines.map((l) => l.foodItem?.name || l.otherItemText || '').join(' ')}`.toLowerCase();
                  if (!hay.includes(donSearch.trim().toLowerCase())) return false;
                }
                return true;
              })
              .flatMap((d) =>
              d.lines.map((l) => {
                const itemName = l.foodItem ? l.foodItem.name : `Other: ${l.otherItemText ?? ''}`;
                const waiting = d.status === 'RECORDED';
                return (
                  <tr key={l.id} className="border-t border-line">
                    <td className="py-2.5 px-4 tabular-nums">{d.date}</td>
                    <td className="py-2.5 px-4 font-bold">{d.donor}</td>
                    <td className="py-2.5 px-4">{itemName}</td>
                    <td className="py-2.5 px-4 text-right tabular-nums">
                      {Number(l.qty)} {l.unit}
                    </td>
                    <td className="py-2.5 px-4">{d.ward?.name ?? 'All wards'}</td>
                    <td className="py-2.5 px-4">
                      {waiting ? (
                        <span className="inline-block text-[13px] font-bold px-2.5 py-0.5 rounded-full bg-turmeric-soft text-[#7A5600] dark:text-turmeric">
                          Waiting for kitchen
                        </span>
                      ) : (
                        <span className="inline-block text-[13px] font-bold px-2.5 py-0.5 rounded-full bg-ok-soft text-ok">
                          Received {Number(l.receivedQty ?? 0)} {l.unit}
                        </span>
                      )}
                      {!l.foodItem && (
                        <span className="block text-[12px] text-muted mt-0.5">
                          Not in Schedule 1 — not deducted
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {isKitchen && waiting ? (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmTarget({ donation: d, lineId: l.id });
                            setRecvQty('');
                          }}
                          className="min-h-[36px] px-3.5 rounded-m bg-primary text-primary-ink font-bold text-[14px]"
                        >
                          Confirm received
                        </button>
                      ) : isClerk ? (
                        <a
                          href={`/api/v1/donations/${d.id}/letter`}
                          target="_blank"
                          rel="noreferrer"
                          className="min-h-[36px] px-3 inline-flex items-center rounded-m border border-line bg-surface hover:bg-sunken font-bold text-[14px]"
                        >
                          Letter (PDF)
                        </a>
                      ) : null}
                    </td>
                  </tr>
                );
              }),
            )}
          </tbody>
        </table>
      </div>

      {confirmTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A1411]/50"
          onClick={() => setConfirmTarget(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-[520px] bg-surface rounded-l border border-line shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="px-6 pt-5 pb-2">
              <h2 className="text-[20px] font-bold m-0">Confirm donation received</h2>
              <p className="text-[14px] text-muted mt-1 mb-0">{confirmTarget.donation.donor}</p>
            </header>
            <div className="px-6 py-4 space-y-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="recv-qty" className="font-bold text-[15px]">
                  Quantity received
                </label>
                <input
                  id="recv-qty"
                  type="number"
                  step="any"
                  min="0"
                  autoFocus
                  value={recvQty}
                  onChange={(e) => setRecvQty(e.target.value)}
                  className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="recv-note" className="font-bold text-[15px]">
                  Note <span className="font-normal text-muted">(optional)</span>
                </label>
                <input
                  id="recv-note"
                  value={recvNote}
                  onChange={(e) => setRecvNote(e.target.value)}
                  className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
                />
              </div>
            </div>
            <footer className="px-6 py-4 border-t border-line flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmTarget(null)}
                className="min-h-[44px] px-4 rounded-m border border-line bg-surface font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirm}
                className="min-h-[44px] px-5 rounded-m bg-primary text-primary-ink font-bold"
              >
                Confirm received
              </button>
            </footer>
          </div>
        </div>
      )}
    </div>
  );
}
