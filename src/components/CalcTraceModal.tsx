'use client';

import React from 'react';
import { CalcTrace } from '@/domain/types';

export function CalcTraceModal({
  itemName,
  trace,
  onClose,
}: {
  itemName: string;
  trace: CalcTrace | null;
  onClose: () => void;
}) {
  if (!trace) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A1411]/50" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-[680px] bg-surface rounded-l border border-line shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="px-6 pt-5 pb-2">
          <h2 className="text-[20px] font-bold m-0">How {itemName} was worked out</h2>
          <p className="text-[14px] text-muted mt-1 mb-0">{trace.sourceRef}</p>
        </header>

        <div className="px-6 py-4 max-h-[65vh] overflow-y-auto space-y-3">
          {trace.groups && trace.groups.length > 0 && (
            <div className="overflow-x-auto border border-line rounded-l">
              <table className="w-full border-collapse text-[15px]">
                <thead>
                  <tr className="bg-sunken text-muted text-[14px]">
                    <th className="py-2.5 px-3.5 text-left">Diet code</th>
                    <th className="py-2.5 px-3.5 text-right">Patients</th>
                    <th className="py-2.5 px-3.5 text-right">Each</th>
                    <th className="py-2.5 px-3.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {trace.groups.map((g) => (
                    <tr key={g.dietCode} className="border-t border-line">
                      <td className="py-2 px-3.5 font-bold">{g.dietCode}</td>
                      <td className="py-2 px-3.5 text-right tabular-nums">{g.patientCount}</td>
                      <td className="py-2 px-3.5 text-right tabular-nums">
                        {g.qtyPerPatient} {trace.unit}
                      </td>
                      <td className="py-2 px-3.5 text-right tabular-nums">
                        {g.subtotal} {trace.unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="bg-sunken rounded-m p-3.5 text-[15px] tabular-nums space-y-1">
            <div>
              Diets need: <strong>{trace.dietsQty} {trace.unit}</strong> · Extras: <strong>{trace.extrasQty} {trace.unit}</strong>
            </div>
            <div>
              − donations confirmed by kitchen: <strong>{trace.donationQty} {trace.unit}</strong> · − wastage cut: <strong>{trace.cutPct}%</strong>
            </div>
            <div>
              = <strong>{trace.orderQty} {trace.orderUnit}</strong> after rounding up once to the order unit ({trace.orderStep} {trace.orderUnit})
            </div>
          </div>

          <p className="text-[14px] text-muted m-0">
            ND and patients bringing this meal from home are left out automatically. Half diets count at half.
          </p>
        </div>

        <footer className="px-6 py-4 border-t border-line flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-5 rounded-m bg-primary text-primary-ink font-bold"
          >
            Close
          </button>
        </footer>
      </div>
    </div>
  );
}
