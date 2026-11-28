'use client';

import React, { useEffect, useState } from 'react';

interface StandbyArrangement {
  id: string;
  contractRef: string;
  validFrom: string;
  validTo: string;
  leadTimeHours: number;
  deliveryPlace: string;
  vendorSupplier: { name: string; email: string | null; phone: string };
  packetTypes: Array<{
    id: string;
    name: string;
    mealSlots: string[];
    price: string;
    diets: Array<{ dietType: { name: string } }>;
  }>;
  extraItems: Array<{ id: string; name: string; unit: string; price: string }>;
}

function fmtRs(n: number) {
  return `Rs. ${n.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function StandbyPage() {
  const [arr, setArr] = useState<StandbyArrangement | null>(null);

  useEffect(() => {
    fetch('/api/v1/admin', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (d.standbyArrangements?.length) setArr(d.standbyArrangements[0]);
      });
  }, []);

  if (!arr) return <div className="h-48 bg-surface border border-line rounded-l animate-pulse" />;

  return (
    <div>
      <h1 className="text-[28px] font-bold mb-1">Standby meals</h1>
      <p className="text-muted mb-5">
        Arrangements made in advance for ready-made meals during shutdowns, pandemics or staff shortages (Circular para 3.iv).
      </p>

      <div className="bg-surface border border-line rounded-l p-6 mb-6">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-5">
          <div>
            <span className="block text-muted text-[14px]">Vendor</span>
            <strong className="text-[20px] block">{arr.vendorSupplier.name}</strong>
            <span className="text-[13px] text-muted">
              {arr.vendorSupplier.email} · {arr.vendorSupplier.phone}
            </span>
          </div>
          <div>
            <span className="block text-muted text-[14px]">Contract</span>
            <strong className="text-[20px] block">{arr.contractRef}</strong>
            <span className="text-[13px] text-muted">
              Valid to {new Date(arr.validTo).toLocaleDateString('en-GB')}
            </span>
          </div>
          <div>
            <span className="block text-muted text-[14px]">Notice needed</span>
            <strong className="text-[20px] block">{arr.leadTimeHours} hours</strong>
          </div>
          <div>
            <span className="block text-muted text-[14px]">Delivery place</span>
            <strong className="text-[20px] block">{arr.deliveryPlace}</strong>
          </div>
        </div>
      </div>

      <h2 className="text-[20px] font-bold mb-3">Packet types</h2>
      <div className="overflow-x-auto border border-line rounded-l bg-surface mb-6">
        <table className="w-full border-collapse">
          <thead>
            <tr className="bg-sunken text-muted text-[14px]">
              <th className="py-2.5 px-4 text-left">Packet</th>
              <th className="py-2.5 px-4 text-left">For diets</th>
              <th className="py-2.5 px-4 text-left">Meals</th>
              <th className="py-2.5 px-4 text-right">Price</th>
            </tr>
          </thead>
          <tbody>
            {arr.packetTypes.map((p) => (
              <tr key={p.id} className="border-t border-line">
                <td className="py-2.5 px-4 font-bold">{p.name}</td>
                <td className="py-2.5 px-4 text-[15px]">
                  {p.diets.map((d) => d.dietType.name.split(' ')[0]).join(', ')}
                </td>
                <td className="py-2.5 px-4 text-[15px]">{p.mealSlots.join(', ')}</td>
                <td className="py-2.5 px-4 text-right tabular-nums">{fmtRs(Number(p.price))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="text-[20px] font-bold mb-3">Extra items</h2>
      <div className="bg-surface border border-line rounded-l overflow-hidden divide-y divide-line">
        {arr.extraItems.map((e) => (
          <div key={e.id} className="flex items-center justify-between px-5 py-3.5">
            <div>
              <strong className="block">{e.name}</strong>
              <span className="text-[14px] text-muted">Not inside packets · {e.unit}</span>
            </div>
            <span className="tabular-nums font-bold">{fmtRs(Number(e.price))}</span>
          </div>
        ))}
      </div>
      <p className="text-[14px] text-muted mt-3">
        Liquid diet has no packet type, so those patients are listed under &quot;Arrange separately&quot; for the clerk to decide.
      </p>
    </div>
  );
}
