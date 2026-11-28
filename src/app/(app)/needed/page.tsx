'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useApp } from '@/components/AppShell';
import { BoardPatient, DietPanel } from '@/components/DietPanel';

export default function DietNeededPage() {
  const { user, toast } = useApp();
  const [items, setItems] = useState<Array<BoardPatient & { wardName: string }>>([]);
  const [extraFoodItems, setExtraFoodItems] = useState<Array<{ id: string; serial: string; name: string; baseUnit: string }>>([]);
  const [active, setActive] = useState<BoardPatient | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const wRes = await fetch('/api/v1/wards');
      const { wards } = await wRes.json();
      const collected: Array<BoardPatient & { wardName: string }> = [];
      let extras: Array<{ id: string; serial: string; name: string; baseUnit: string }> = [];

      for (const w of wards || []) {
        const bRes = await fetch(`/api/v1/wards/${w.id}/board`, { cache: 'no-store' });
        if (!bRes.ok) continue;
        const bData = await bRes.json();
        if (bData.extraFoodItems?.length) extras = bData.extraFoodItems;
        for (const p of bData.patients || []) {
          if (!p.dietCode || p.dietNeededFlag) {
            collected.push({ ...p, wardName: w.name });
          }
        }
      }
      setItems(collected);
      setExtraFoodItems(extras);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div>
      <h1 className="text-[28px] font-bold mb-1">Diet needed</h1>
      <p className="text-muted mb-5">Patients waiting for your diet decision.</p>

      <div className="bg-surface border border-line rounded-l overflow-hidden divide-y divide-line">
        {loading ? (
          <div className="p-5 text-muted">Loading…</div>
        ) : items.length === 0 ? (
          <div className="p-5 text-muted">Nothing waiting. Every patient on your wards has a diet.</div>
        ) : (
          items.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center gap-4 px-5 py-3.5">
              <div className="flex-1">
                <strong className="block">{p.fullName}</strong>
                <span className="text-muted text-[15px]">
                  {p.wardName}, bed {p.bedLabel} · {p.bhtNo} · {p.age} y
                </span>
              </div>
              {p.dietNeededFlag && (
                <span className="text-[13px] font-bold px-2.5 py-0.5 rounded-full bg-alert-soft text-alert">
                  Flagged by nurse
                </span>
              )}
              <button
                type="button"
                onClick={() => setActive(p)}
                className="min-h-[40px] px-4 rounded-m bg-primary text-primary-ink font-bold text-[15px]"
              >
                Set diet
              </button>
            </div>
          ))
        )}
      </div>

      <DietPanel
        patient={active}
        variant="V"
        isMO={user.roles.includes('MO')}
        extraFoodItems={extraFoodItems}
        onClose={() => setActive(null)}
        onSaved={load}
        onToast={toast}
      />
    </div>
  );
}
