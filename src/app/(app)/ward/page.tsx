'use client';

import React, { Suspense, useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useApp } from '@/components/AppShell';
import { BoardPatient, DietPanel, ExtraFoodOption } from '@/components/DietPanel';

interface WardOption {
  id: string;
  code: string;
  name: string;
}

function WardBoardPageInner() {
  const { user, toast } = useApp();
  const searchParams = useSearchParams();
  const requestedWardId = searchParams.get('ward');
  const isMO = user.roles.includes('MO') || user.roles.includes('NUTRITION_MO');
  const canReferNutrition = user.roles.includes('MO');
  const isNutritionMoOnly = user.roles.includes('NUTRITION_MO') && !user.roles.includes('MO');
  const [wards, setWards] = useState<WardOption[]>([]);
  const [selectedWardId, setSelectedWardId] = useState<string>('');
  const [wardAccessDenied, setWardAccessDenied] = useState(false);
  const [patients, setPatients] = useState<BoardPatient[]>([]);
  const [variant, setVariant] = useState('V');
  const [extraFoodItems, setExtraFoodItems] = useState<ExtraFoodOption[]>([]);
  const [activePatient, setActivePatient] = useState<BoardPatient | null>(null);
  const [loading, setLoading] = useState(true);
  const skipNextBoardFetchRef = React.useRef(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const qs = requestedWardId ? `withBoard=true&ward=${encodeURIComponent(requestedWardId)}` : 'withBoard=true';
    fetch(`/api/v1/wards?${qs}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        const list: WardOption[] = d.wards || [];
        setWards(list);
        if (d.wardAccessDenied) {
          setWardAccessDenied(true);
          setSelectedWardId('');
          setPatients([]);
        } else {
          setWardAccessDenied(false);
          const nextId = d.selectedWardId || list[0]?.id || '';
          if (d.board) {
            skipNextBoardFetchRef.current = true;
            setSelectedWardId(nextId);
            setPatients(d.board.patients || []);
            setVariant(d.board.variant || 'V');
            setExtraFoodItems(d.board.extraFoodItems || []);
          } else {
            setSelectedWardId(nextId);
          }
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [requestedWardId]);

  const loadBoard = useCallback(async () => {
    if (!selectedWardId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/wards/${selectedWardId}/board`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setPatients(data.patients || []);
        setVariant(data.variant || 'V');
        setExtraFoodItems(data.extraFoodItems || []);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedWardId]);

  useEffect(() => {
    if (!selectedWardId) return;
    if (skipNextBoardFetchRef.current) {
      skipNextBoardFetchRef.current = false;
      return;
    }
    loadBoard();
  }, [selectedWardId, loadBoard]);

  const handleNoChange = async () => {
    if (!selectedWardId) return;
    const res = await fetch(`/api/v1/wards/${selectedWardId}/board`, { method: 'POST' });
    if (res.ok) toast('Remaining beds confirmed as unchanged for today');
  };

  const currentWard = wards.find((w) => w.id === selectedWardId);
  const needCount = patients.filter((p) => !p.diet && !p.lateAdmission).length;

  const counts: Record<string, number> = {};
  for (const p of patients) {
    const c = p.dietCode || 'No diet';
    counts[c] = (counts[c] || 0) + 1;
  }

  return (
    <div>
      {wardAccessDenied && (
        <div role="alert" className="bg-alert-soft border border-alert rounded-l p-5 mb-5">
          <strong className="text-alert block text-[17px] mb-1">No access to this ward</strong>
          <p className="m-0 text-[15px]">
            You are not assigned to the requested ward. Choose one of your assigned wards below.
          </p>
        </div>
      )}

      <h1 className="text-[28px] font-bold leading-tight mb-1">{currentWard?.name || 'Ward beds'}</h1>

      {isMO && needCount > 0 && (
        <div className="flex flex-wrap items-center gap-3 bg-alert-soft rounded-m px-4 py-3 mb-4">
          <p className="m-0 flex-1 text-[16px]">
            <strong>
              {needCount} bed{needCount > 1 ? 's need' : ' needs'} a diet before cut-off.
            </strong>{' '}
            Missing diets are not ordered and the patient gets no hospital meal from this order.
          </p>
        </div>
      )}

      <p className="text-muted mb-4">
        {isNutritionMoOnly
          ? 'Showing patients in your assigned wards referred for special diet attention. Tap a bed to allocate or update the diet.'
          : isMO
            ? 'Tap a bed to set or change the diet. Changes count until cut-off.'
            : 'Diets are set by the Medical Officer. Tap a bed to see details, ask for a diet, or discharge.'}
      </p>

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <div className="inline-flex rounded-m border border-line overflow-hidden" role="group" aria-label="Ward">
          {wards.map((w) => (
            <button
              key={w.id}
              type="button"
              aria-pressed={w.id === selectedWardId}
              onClick={() => {
                setWardAccessDenied(false);
                setSelectedWardId(w.id);
              }}
              className={`min-h-[44px] px-4 ${
                w.id === selectedWardId ? 'bg-primary text-primary-ink font-bold' : 'bg-surface hover:bg-sunken'
              }`}
            >
              {w.code}
            </button>
          ))}
        </div>

        {isMO ? (
          <button
            type="button"
            onClick={handleNoChange}
            className="min-h-[44px] px-4 rounded-m border border-line bg-surface hover:bg-sunken font-bold"
          >
            No change for remaining beds
          </button>
        ) : (
          <Link
            href="/admit"
            className="min-h-[44px] px-4 inline-flex items-center rounded-m bg-primary text-primary-ink font-bold"
          >
            Admit patient
          </Link>
        )}
      </div>

      <p className="text-[14px] text-muted tabular-nums mb-4">
        {Object.entries(counts)
          .map(([k, v]) => `${k}: ${v}`)
          .join('   ·   ')}
      </p>

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-28 bg-surface border border-line rounded-m animate-pulse" />
          ))}
        </div>
      ) : patients.length === 0 && isNutritionMoOnly ? (
        <div className="bg-surface border border-line rounded-l p-6 text-muted text-[15px]">
          No patients in {currentWard?.name || 'this ward'} have been referred to the Nutrition Clinical Officer yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {patients.map((p) => {
            const needsDiet = !p.dietCode;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setActivePatient(p)}
                className={`text-left rounded-m p-3.5 min-h-[112px] flex flex-col gap-1 transition-colors ${
                  needsDiet
                    ? 'border-2 border-alert bg-alert-soft'
                    : 'border border-line bg-surface hover:border-primary'
                }`}
              >
                <span className="text-[13px] text-muted tabular-nums">
                  {p.wardName ? `${p.wardName} · ` : ''}Bed {p.bedLabel} · {p.bhtNo}
                </span>
                <span className="font-bold text-[16px] leading-snug">{p.fullName}</span>
                <span className="text-[13px] text-muted">
                  {p.age} y{p.extras.length > 0 ? ' · extras' : ''}
                  {p.diet && !p.diet.takesMilk ? ' · no milk' : ''}
                  {p.liquidReminderDue ? ' · LQ > 3 days' : ''}
                  {p.referredToNutritionMo ? ' · Nutrition MO' : ''}
                </span>
                <span
                  className={`mt-auto font-bold ${
                    needsDiet ? 'text-alert text-[16px]' : 'text-primary text-[22px] leading-none tabular-nums'
                  }`}
                >
                  {p.dietCode ? (
                    <>
                      {p.dietCode}
                      <small className="text-[13px] font-normal text-muted ml-2">
                        {p.diet?.dietTypeName?.split(' ')[0]}
                      </small>
                    </>
                  ) : p.lateAdmission ? (
                    'Admitted after count'
                  ) : (
                    'Diet needed'
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <DietPanel
        patient={activePatient}
        variant={variant}
        isMO={isMO}
        canReferNutrition={canReferNutrition}
        extraFoodItems={extraFoodItems}
        onClose={() => setActivePatient(null)}
        onSaved={loadBoard}
        onToast={toast}
      />
    </div>
  );
}

export default function WardBoardPage() {
  return (
    <Suspense fallback={<div className="h-48 bg-surface border border-line rounded-l animate-pulse" />}>
      <WardBoardPageInner />
    </Suspense>
  );
}
