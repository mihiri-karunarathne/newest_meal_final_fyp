'use client';

import React, { useEffect, useState } from 'react';

interface WardExtraItem {
  itemName: string;
  totalQty: number;
  unit: string;
  qtyDisplay: string;
  patientCount: number;
}

interface WardExtraRow extends WardExtraItem {
  wardId: string;
  wardCode: string;
  wardName: string;
}

interface CookedRow {
  wardId: string;
  wardCode?: string;
  wardName: string;
  eveningTea: { full: number; half: number; special: number };
  dinner: { full: number; half: number; special: number };
  morningTea: { full: number; half: number; special: number };
  lunch: { full: number; half: number; special: number };
  extras?: WardExtraItem[];
}

function fmtCell(c: { full: number; half: number; special: number }) {
  const parts = [`${c.full} full`];
  if (c.half > 0) parts.push(`${c.half} half`);
  if (c.special > 0) parts.push(`${c.special} special`);
  return parts.join(' + ');
}

export default function DistributionPage() {
  const [rows, setRows] = useState<CookedRow[]>([]);
  const [wardExtras, setWardExtras] = useState<WardExtraRow[]>([]);
  const [dietDate, setDietDate] = useState('');
  const [rmLines, setRmLines] = useState<Array<{ id: string; mealSlot: string; qty: number; ward: { name: string }; packetType: { name: string } }>>([]);
  const [wardSearch, setWardSearch] = useState('');
  const [onlyNonZero, setOnlyNonZero] = useState(false);

  useEffect(() => {
    fetch('/api/v1/distribution', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        setRows(d.cookedRows || []);
        setWardExtras(d.wardExtras || []);
        setDietDate(d.dietDate || '');
        setRmLines(d.readyMadeOrder?.readyMadeLines || []);
      });
  }, []);

  return (
    <div>
      <h1 className="text-[28px] font-bold mb-1">Distribution chart</h1>
      <p className="text-muted mb-5">
        Portions to send to each ward ({dietDate}). Ready from 12:00 noon (Circular para 13.1).
      </p>

      {rmLines.length > 0 && (
        <div className="mb-6">
          <h2 className="text-[20px] font-bold mb-3">Ready-made meal packets by ward</h2>
          <div className="overflow-x-auto border border-line rounded-l bg-surface">
            <table className="w-full border-collapse">
              <thead>
                <tr className="bg-sunken text-muted text-[14px]">
                  <th className="py-2.5 px-4 text-left">Ward</th>
                  <th className="py-2.5 px-4 text-left">Meal</th>
                  <th className="py-2.5 px-4 text-left">Packet type</th>
                  <th className="py-2.5 px-4 text-right">Packets</th>
                </tr>
              </thead>
              <tbody>
                {rmLines.map((l) => (
                  <tr key={l.id} className="border-t border-line">
                    <td className="py-2.5 px-4 font-bold">{l.ward.name}</td>
                    <td className="py-2.5 px-4">{l.mealSlot}</td>
                    <td className="py-2.5 px-4">{l.packetType.name}</td>
                    <td className="py-2.5 px-4 text-right font-bold tabular-nums">{l.qty}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {wardExtras.length > 0 && (
        <div className="mb-6">
          <h2 className="text-[20px] font-bold mb-3">Extra items requested by ward (Health 32)</h2>
          <div className="overflow-x-auto border border-line rounded-l bg-surface">
            <table className="w-full border-collapse">
              <thead>
                <tr className="bg-sunken text-muted text-[14px]">
                  <th className="py-2.5 px-4 text-left">Ward</th>
                  <th className="py-2.5 px-4 text-left">Extra item name</th>
                  <th className="py-2.5 px-4 text-right">Quantity to send</th>
                  <th className="py-2.5 px-4 text-right">Patients</th>
                </tr>
              </thead>
              <tbody>
                {wardExtras.map((ex, i) => (
                  <tr key={`${ex.wardId}-${ex.itemName}-${i}`} className="border-t border-line">
                    <td className="py-2.5 px-4 font-bold">{ex.wardName}</td>
                    <td className="py-2.5 px-4 font-medium">{ex.itemName}</td>
                    <td className="py-2.5 px-4 text-right font-bold text-primary tabular-nums">{ex.qtyDisplay}</td>
                    <td className="py-2.5 px-4 text-right text-muted tabular-nums">{ex.patientCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
        <h2 className="text-[20px] font-bold m-0">
          {rmLines.length > 0 ? 'Cooked in the kitchen' : 'Portions by ward and meal'}
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="search"
            aria-label="Filter wards"
            value={wardSearch}
            onChange={(e) => setWardSearch(e.target.value)}
            placeholder="Search ward…"
            className="min-h-[38px] px-3 rounded-s border border-line bg-surface text-[14px]"
          />
          <label className="inline-flex items-center gap-2 text-[14px] cursor-pointer">
            <input
              type="checkbox"
              checked={onlyNonZero}
              onChange={(e) => setOnlyNonZero(e.target.checked)}
              className="w-4 h-4 accent-primary"
            />
            <span>Active wards only</span>
          </label>
        </div>
      </div>
      <div className="overflow-x-auto border border-line rounded-l bg-surface">
        <table className="w-full border-collapse">
          <thead>
            <tr className="bg-sunken text-muted text-[14px]">
              <th className="py-2.5 px-4 text-left">Ward</th>
              <th className="py-2.5 px-4 text-right">Evening tea 2:30</th>
              <th className="py-2.5 px-4 text-right">Dinner 5:30</th>
              <th className="py-2.5 px-4 text-right">Morning tea 6:30</th>
              <th className="py-2.5 px-4 text-right">Lunch 11:30</th>
              <th className="py-2.5 px-4 text-left">Extra items (Health 32)</th>
            </tr>
          </thead>
          <tbody>
            {rows
              .filter((r) => {
                if (onlyNonZero) {
                  const total =
                    r.eveningTea.full +
                    r.eveningTea.half +
                    r.eveningTea.special +
                    r.dinner.full +
                    r.dinner.half +
                    r.dinner.special +
                    r.morningTea.full +
                    r.morningTea.half +
                    r.morningTea.special +
                    r.lunch.full +
                    r.lunch.half +
                    r.lunch.special +
                    (r.extras?.length ?? 0);
                  if (total === 0) return false;
                }
                if (wardSearch.trim()) {
                  if (!r.wardName.toLowerCase().includes(wardSearch.trim().toLowerCase())) return false;
                }
                return true;
              })
              .map((r) => (
              <tr key={r.wardId} className="border-t border-line">
                <td className="py-2.5 px-4 font-bold">{r.wardName}</td>
                <td className="py-2.5 px-4 text-right tabular-nums">{fmtCell(r.eveningTea)}</td>
                <td className="py-2.5 px-4 text-right tabular-nums">{fmtCell(r.dinner)}</td>
                <td className="py-2.5 px-4 text-right tabular-nums">{fmtCell(r.morningTea)}</td>
                <td className="py-2.5 px-4 text-right tabular-nums">{fmtCell(r.lunch)}</td>
                <td className="py-2.5 px-4 text-left text-[13px]">
                  {r.extras && r.extras.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {r.extras.map((ex, i) => (
                        <span
                          key={i}
                          className="inline-block font-bold px-2.5 py-0.5 rounded-full bg-primary-soft text-primary tabular-nums"
                        >
                          {ex.itemName}: {ex.qtyDisplay}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap gap-3 mt-5 no-print">
        <button
          type="button"
          onClick={() => window.print()}
          className="min-h-[44px] px-4 rounded-m border border-line bg-surface hover:bg-sunken font-bold"
        >
          Print
        </button>
        <a
          href="/api/v1/reports/distribution?format=pdf"
          target="_blank"
          rel="noreferrer"
          className="min-h-[44px] px-4 inline-flex items-center rounded-m border border-line bg-surface hover:bg-sunken font-bold"
        >
          Download PDF
        </a>
        <a
          href="/api/v1/reports/distribution?format=xlsx"
          className="min-h-[44px] px-4 inline-flex items-center rounded-m border border-line bg-surface hover:bg-sunken font-bold"
        >
          Download Excel
        </a>
      </div>
    </div>
  );
}
