'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useApp } from '@/components/AppShell';
import { BoardPatient, DietPanel, ExtraFoodOption } from '@/components/DietPanel';

interface NeededItem extends BoardPatient {
  wardId: string;
  wardCode: string;
  wardName: string;
  reason: string;
  raisedAt: string;
}

function formatRaisedTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Colombo',
  });
}

export default function DietNeededPage() {
  const { user, toast } = useApp();
  const [items, setItems] = useState<NeededItem[]>([]);
  const [variant, setVariant] = useState('V');
  const [extraFoodItems, setExtraFoodItems] = useState<ExtraFoodOption[]>([]);
  const [active, setActive] = useState<BoardPatient | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQ, setSearchQ] = useState('');
  const [wardFilter, setWardFilter] = useState('ALL');
  const [reasonFilter, setReasonFilter] = useState<'ALL' | 'FLAG' | 'NO_DIET' | 'REFERRED'>('ALL');
  const activeControllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    activeControllerRef.current?.abort();
    const controller = new AbortController();
    activeControllerRef.current = controller;
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 10_000);

    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/needed', {
        cache: 'no-store',
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error?.message || 'Could not load patients waiting for a diet.');
        return;
      }
      setItems(Array.isArray(data.items) ? data.items : []);
      setVariant(data.variant || 'V');
      setExtraFoodItems(Array.isArray(data.extraFoodItems) ? data.extraFoodItems : []);
    } catch (err) {
      if (timedOut) {
        setError('Loading took too long (more than 10 seconds). Tap Retry to try again.');
      } else if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      } else {
        setError('Could not reach the server. Check your connection and try again.');
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (activeControllerRef.current === controller) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    load();
    return () => {
      activeControllerRef.current?.abort();
    };
  }, [load]);

  return (
    <div>
      <h1 className="text-[28px] font-bold mb-1">Diet needed</h1>
      <p className="text-muted mb-5">Patients waiting for your diet decision.</p>

      {loading ? (
        <div
          aria-busy="true"
          aria-label="Loading patients needing a diet"
          className="bg-surface border border-line rounded-l overflow-hidden divide-y divide-line"
        >
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="px-5 py-4 flex items-center gap-4">
              <div className="flex-1 space-y-2">
                <div className="h-5 w-48 rounded-s bg-sunken animate-pulse" />
                <div className="h-4 w-72 max-w-full rounded-s bg-sunken animate-pulse" />
              </div>
              <div className="h-7 w-36 rounded-full bg-sunken animate-pulse" />
              <div className="h-10 w-24 rounded-m bg-sunken animate-pulse" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div
          role="alert"
          className="bg-alert-soft border border-alert rounded-l p-5 flex flex-wrap items-center justify-between gap-4"
        >
          <div>
            <strong className="block text-alert text-[16px]">Could not load Diet needed</strong>
            <p className="m-0 mt-1 text-[15px] text-text">{error}</p>
          </div>
          <button
            type="button"
            onClick={load}
            className="min-h-[44px] px-5 rounded-m bg-primary text-primary-ink font-bold text-[15px]"
          >
            Retry
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="bg-surface border border-line rounded-l p-6 flex items-center gap-4">
          <span className="w-10 h-10 rounded-full bg-ok-soft text-ok font-bold text-[20px] grid place-items-center shrink-0">
            ✓
          </span>
          <p className="m-0 text-[16px] font-medium text-text">
            All patients in your wards have a diet.
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3 bg-surface border border-line rounded-l p-3.5 mb-4">
            <div className="flex flex-col gap-1 flex-1 min-w-[200px]">
              <label htmlFor="needed-search" className="text-[12px] font-bold text-muted">
                Search patients
              </label>
              <input
                id="needed-search"
                type="search"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Name, BHT, bed, ward…"
                className="min-h-[38px] px-3 rounded-s border border-line bg-surface text-[14px]"
              />
            </div>
            {new Set(items.map((i) => i.wardId)).size > 1 && (
              <div className="flex flex-col gap-1">
                <label htmlFor="needed-ward" className="text-[12px] font-bold text-muted">
                  Ward
                </label>
                <select
                  id="needed-ward"
                  value={wardFilter}
                  onChange={(e) => setWardFilter(e.target.value)}
                  className="min-h-[38px] px-3 rounded-s border border-line bg-surface text-[14px]"
                >
                  <option value="ALL">All wards</option>
                  {[...new Map(items.map((i) => [i.wardId, i.wardName])).entries()].map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="flex flex-col gap-1">
              <label htmlFor="needed-reason" className="text-[12px] font-bold text-muted">
                Status
              </label>
              <select
                id="needed-reason"
                value={reasonFilter}
                onChange={(e) => setReasonFilter(e.target.value as typeof reasonFilter)}
                className="min-h-[38px] px-3 rounded-s border border-line bg-surface text-[14px]"
              >
                <option value="ALL">All ({items.length})</option>
                <option value="FLAG">Nurse requested</option>
                <option value="NO_DIET">No diet yet</option>
                <option value="REFERRED">Nutrition MO referral</option>
              </select>
            </div>
            {(searchQ.trim() !== '' || wardFilter !== 'ALL' || reasonFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQ('');
                  setWardFilter('ALL');
                  setReasonFilter('ALL');
                }}
                className="min-h-[38px] px-3 rounded-s border border-line bg-surface hover:bg-sunken font-bold text-[13px]"
              >
                Clear
              </button>
            )}
          </div>

          <div className="bg-surface border border-line rounded-l overflow-hidden divide-y divide-line">
            {items
              .filter((p) => {
                if (wardFilter !== 'ALL' && p.wardId !== wardFilter) return false;
                if (reasonFilter === 'FLAG' && !p.dietNeededFlag) return false;
                if (reasonFilter === 'NO_DIET' && p.dietCode) return false;
                if (reasonFilter === 'REFERRED' && !p.referredToNutritionMo) return false;
                if (searchQ.trim()) {
                  const hay = `${p.fullName} ${p.bhtNo} ${p.bedLabel} ${p.wardName} ${p.nutritionReferralNote || ''}`.toLowerCase();
                  if (!hay.includes(searchQ.trim().toLowerCase())) return false;
                }
                return true;
              })
              .map((p) => (
            <div
              key={p.id}
              role="button"
              tabIndex={0}
              onClick={() => setActive(p)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setActive(p);
                }
              }}
              className="flex flex-wrap items-center gap-4 px-5 py-3.5 cursor-pointer hover:bg-sunken transition-colors"
            >
              <div className="flex-1 min-w-[220px]">
                <strong className="block text-[16px]">{p.fullName}</strong>
                <span className="text-muted text-[15px]">
                  {p.wardName}, Bed {p.bedLabel} · {p.bhtNo} · {p.age} y
                </span>
                {p.nutritionReferralNote && (
                  <span className="block text-[13px] text-primary mt-0.5">
                    Note: {p.nutritionReferralNote}
                  </span>
                )}
              </div>
              <div className="flex flex-col items-start sm:items-end gap-1">
                <span
                  className={`text-[13px] font-bold px-2.5 py-0.5 rounded-full ${
                    p.dietNeededFlag
                      ? 'bg-alert-soft text-alert'
                      : 'bg-turmeric-soft text-[#7A5600] dark:text-turmeric'
                  }`}
                >
                  {p.reason}
                </span>
                <span className="text-[13px] text-muted tabular-nums">
                  Raised {formatRaisedTime(p.raisedAt)}
                </span>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActive(p);
                }}
                className="min-h-[40px] px-4 rounded-m bg-primary text-primary-ink font-bold text-[15px]"
              >
                Set diet
              </button>
            </div>
          ))}
          </div>
        </>
      )}

      <DietPanel
        patient={active}
        variant={variant}
        isMO={user.roles.includes('MO') || user.roles.includes('NUTRITION_MO')}
        canReferNutrition={user.roles.includes('MO')}
        extraFoodItems={extraFoodItems}
        onClose={() => setActive(null)}
        onSaved={load}
        onToast={toast}
      />
    </div>
  );
}
