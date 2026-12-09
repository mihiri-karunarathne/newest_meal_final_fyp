'use client';

import React, { Suspense, useEffect, useState, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { LayoutGrid, Table as TableIcon } from 'lucide-react';
import { useApp } from '@/components/AppShell';
import { BoardPatient, DietPanel, ExtraFoodOption } from '@/components/DietPanel';

interface WardOption {
  id: string;
  code: string;
  name: string;
}

interface DischargedWardPatient {
  id: string;
  bhtNo: string;
  fullName: string;
  age: number;
  sex: string;
  bedLabel: string;
  wardId: string;
  wardCode: string;
  wardName: string;
  outcome: string | null;
  outcomeOtherText: string | null;
  admittedAt: string;
  dischargedAt: string | null;
  markedForDischarge: boolean;
  markedForDischargeAt: string | null;
  markedForDischargeByName: string | null;
  markedForDischargeNote: string | null;
}

function formatOutcome(outcome: string | null, otherText: string | null) {
  switch (outcome) {
    case 'DISCHARGED':
      return 'Discharged home';
    case 'DIED':
      return 'Died';
    case 'TRANSFERRED_OUT':
      return 'Transferred to another hospital';
    case 'LAMA':
      return 'Left against medical advice';
    case 'OTHER':
      return otherText ? `Other: ${otherText}` : 'Other';
    default:
      return outcome || 'Discharged';
  }
}

function formatColomboDateTime(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-GB', {
    timeZone: 'Asia/Colombo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function WardBoardPageInner() {
  const { user, toast } = useApp();
  const searchParams = useSearchParams();
  const requestedWardId = searchParams.get('ward');
  const isMO = user.roles.includes('MO') || user.roles.includes('NUTRITION_MO');
  const canReferNutrition = user.roles.includes('MO');
  const canMarkDischarge = user.roles.includes('MO');
  const isNutritionMoOnly = user.roles.includes('NUTRITION_MO') && !user.roles.includes('MO');
  const [wards, setWards] = useState<WardOption[]>([]);
  const [selectedWardId, setSelectedWardId] = useState<string>('');
  const [wardAccessDenied, setWardAccessDenied] = useState(false);
  const [patients, setPatients] = useState<BoardPatient[]>([]);
  const [dischargedPatients, setDischargedPatients] = useState<DischargedWardPatient[]>([]);
  const [variant, setVariant] = useState('V');
  const [extraFoodItems, setExtraFoodItems] = useState<ExtraFoodOption[]>([]);
  const [activePatient, setActivePatient] = useState<BoardPatient | null>(null);
  const [openInDischargeMode, setOpenInDischargeMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const skipNextBoardFetchRef = React.useRef(false);

  // Table view by default + ward discharge workflow tabs + filter controls
  const [boardTab, setBoardTab] = useState<'active' | 'marked' | 'discharged'>('active');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [searchQ, setSearchQ] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'NEEDED' | 'HAS_DIET' | 'REFERRED' | 'LATE' | 'MARKED_DISCHARGE'>('ALL');
  const [dietFilter, setDietFilter] = useState<string>('ALL');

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
          setDischargedPatients([]);
        } else {
          setWardAccessDenied(false);
          const nextId = d.selectedWardId || list[0]?.id || '';
          if (d.board) {
            skipNextBoardFetchRef.current = true;
            setSelectedWardId(nextId);
            setPatients(d.board.patients || []);
            setDischargedPatients(d.board.dischargedPatients || []);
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
        setDischargedPatients(data.dischargedPatients || []);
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

  const availableDietTypes = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of patients) {
      if (p.diet?.dietTypeCode) {
        map.set(p.diet.dietTypeCode, p.diet.dietTypeName || p.diet.dietTypeCode);
      }
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [patients]);

  const markedPatients = useMemo(() => patients.filter((p) => p.markedForDischarge), [patients]);

  const filteredPatients = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return patients.filter((p) => {
      if (statusFilter === 'NEEDED' && p.dietCode) return false;
      if (statusFilter === 'HAS_DIET' && !p.dietCode) return false;
      if (statusFilter === 'REFERRED' && !p.referredToNutritionMo) return false;
      if (statusFilter === 'LATE' && !p.lateAdmission) return false;
      if (statusFilter === 'MARKED_DISCHARGE' && !p.markedForDischarge) return false;
      if (dietFilter !== 'ALL' && p.diet?.dietTypeCode !== dietFilter) return false;
      if (q) {
        const hay = `${p.fullName} ${p.bhtNo} bed ${p.bedLabel} ${p.dietCode || ''} ${p.diet?.dietTypeName || ''} ${p.foodsToAvoid || ''} ${p.markedForDischargeNote || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [patients, searchQ, statusFilter, dietFilter]);

  const filteredMarkedPatients = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    if (!q) return markedPatients;
    return markedPatients.filter((p) => {
      const hay = `${p.fullName} ${p.bhtNo} bed ${p.bedLabel} ${p.dietCode || ''} ${p.markedForDischargeByName || ''} ${p.markedForDischargeNote || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [markedPatients, searchQ]);

  const filteredDischargedPatients = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    if (!q) return dischargedPatients;
    return dischargedPatients.filter((p) => {
      const hay = `${p.fullName} ${p.bhtNo} bed ${p.bedLabel} ${formatOutcome(p.outcome, p.outcomeOtherText)} ${p.markedForDischargeByName || ''} ${p.markedForDischargeNote || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [dischargedPatients, searchQ]);

  const openPatient = (p: BoardPatient, startDischarge = false) => {
    setOpenInDischargeMode(startDischarge);
    setActivePatient(p);
  };

  const hasActiveFilter = searchQ.trim() !== '' || statusFilter !== 'ALL' || dietFilter !== 'ALL';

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
          ? 'Showing patients in your assigned wards referred for special diet attention. Tap a patient to allocate or update the diet.'
          : isMO
            ? 'Showing patients in your assigned ward. Tap a patient to set a diet or mark them for discharge so the Nursing Officer can complete discharge.'
            : 'Showing patients in your assigned ward only. Diets are set by the Medical Officer. Complete discharges for patients marked by the Doctor, or tap any patient for details.'}
      </p>

      <div className="flex flex-wrap items-center gap-3 mb-4">
        {wards.length > 6 ? (
          <select
            aria-label="Select ward"
            value={selectedWardId}
            onChange={(e) => {
              setWardAccessDenied(false);
              setSelectedWardId(e.target.value);
            }}
            className="min-h-[44px] px-3 rounded-m border border-line bg-surface font-bold text-[15px]"
          >
            {wards.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} — {w.name}
              </option>
            ))}
          </select>
        ) : wards.length > 0 ? (
          <div className="inline-flex flex-wrap rounded-m border border-line overflow-hidden" role="group" aria-label="Ward">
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
        ) : null}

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

        <div className="flex-1" />

        {boardTab === 'active' && (
          <div className="inline-flex rounded-m border border-line overflow-hidden" role="group" aria-label="Patient view mode">
            <button
              type="button"
              aria-pressed={viewMode === 'table'}
              onClick={() => setViewMode('table')}
              className={`min-h-[44px] px-3.5 inline-flex items-center gap-1.5 text-[14px] ${
                viewMode === 'table' ? 'bg-primary text-primary-ink font-bold' : 'bg-surface hover:bg-sunken'
              }`}
            >
              <TableIcon className="w-4 h-4" />
              <span>Table</span>
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'cards'}
              onClick={() => setViewMode('cards')}
              className={`min-h-[44px] px-3.5 inline-flex items-center gap-1.5 text-[14px] ${
                viewMode === 'cards' ? 'bg-primary text-primary-ink font-bold' : 'bg-surface hover:bg-sunken'
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
              <span>Cards</span>
            </button>
          </div>
        )}
      </div>

      {/* Ward patient tables switcher: Active / Marked for discharge / Discharged */}
      <div className="flex flex-wrap gap-2 mb-4" role="tablist" aria-label="Ward patient lists">
        <button
          type="button"
          role="tab"
          aria-selected={boardTab === 'active'}
          onClick={() => setBoardTab('active')}
          className={`min-h-[42px] px-4 rounded-m border text-[14px] font-bold transition-colors ${
            boardTab === 'active'
              ? 'bg-primary text-primary-ink border-primary'
              : 'bg-surface border-line hover:bg-sunken'
          }`}
        >
          Active patients ({patients.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={boardTab === 'marked'}
          onClick={() => setBoardTab('marked')}
          className={`min-h-[42px] px-4 rounded-m border text-[14px] font-bold transition-colors inline-flex items-center gap-2 ${
            boardTab === 'marked'
              ? 'bg-primary text-primary-ink border-primary'
              : markedPatients.length > 0
                ? 'bg-alert-soft text-alert border-alert/40 hover:brightness-95'
                : 'bg-surface border-line hover:bg-sunken'
          }`}
        >
          <span>Marked for discharge ({markedPatients.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={boardTab === 'discharged'}
          onClick={() => setBoardTab('discharged')}
          className={`min-h-[42px] px-4 rounded-m border text-[14px] font-bold transition-colors ${
            boardTab === 'discharged'
              ? 'bg-primary text-primary-ink border-primary'
              : 'bg-surface border-line hover:bg-sunken'
          }`}
        >
          Discharged ({dischargedPatients.length})
        </button>
      </div>

      {/* Filter bar */}
      <div className="flex flex-wrap items-end gap-3 bg-surface border border-line rounded-l p-3.5 mb-4">
        <div className="flex flex-col gap-1 flex-1 min-w-[200px]">
          <label htmlFor="ward-patient-search" className="text-[12px] font-bold text-muted">
            Search patients
          </label>
          <input
            id="ward-patient-search"
            type="search"
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            placeholder={
              boardTab === 'discharged'
                ? 'Name, BHT number, bed, outcome, note…'
                : 'Name, BHT number, bed, diet, discharge note…'
            }
            className="min-h-[40px] px-3 rounded-s border border-line bg-surface text-[14px]"
          />
        </div>
        {boardTab === 'active' && (
          <>
            <div className="flex flex-col gap-1">
              <label htmlFor="ward-status-filter" className="text-[12px] font-bold text-muted">
                Status
              </label>
              <select
                id="ward-status-filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                className="min-h-[40px] px-3 rounded-s border border-line bg-surface text-[14px]"
              >
                <option value="ALL">All patients ({patients.length})</option>
                <option value="NEEDED">Diet needed ({patients.filter((p) => !p.dietCode).length})</option>
                <option value="HAS_DIET">Diet assigned ({patients.filter((p) => Boolean(p.dietCode)).length})</option>
                <option value="MARKED_DISCHARGE">Marked for discharge ({markedPatients.length})</option>
                <option value="REFERRED">Referred to Nutrition MO ({patients.filter((p) => p.referredToNutritionMo).length})</option>
                <option value="LATE">Admitted after count ({patients.filter((p) => p.lateAdmission).length})</option>
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="ward-diet-filter" className="text-[12px] font-bold text-muted">
                Diet type
              </label>
              <select
                id="ward-diet-filter"
                value={dietFilter}
                onChange={(e) => setDietFilter(e.target.value)}
                className="min-h-[40px] px-3 rounded-s border border-line bg-surface text-[14px]"
              >
                <option value="ALL">All diet types</option>
                {availableDietTypes.map(([code, name]) => (
                  <option key={code} value={code}>
                    {code} — {name}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
        {hasActiveFilter && (
          <button
            type="button"
            onClick={() => {
              setSearchQ('');
              setStatusFilter('ALL');
              setDietFilter('ALL');
            }}
            className="min-h-[40px] px-3.5 rounded-s border border-line bg-surface hover:bg-sunken font-bold text-[13px]"
          >
            Clear filters
          </button>
        )}
      </div>

      {boardTab === 'active' && (
        <p className="text-[14px] text-muted tabular-nums mb-4">
          Showing {filteredPatients.length} of {patients.length} patient{patients.length === 1 ? '' : 's'}
          {Object.keys(counts).length > 0 && (
            <>
              {' · '}
              {Object.entries(counts)
                .map(([k, v]) => `${k}: ${v}`)
                .join(' · ')}
            </>
          )}
        </p>
      )}

      {loading ? (
        <div className="h-56 bg-surface border border-line rounded-l animate-pulse" />
      ) : boardTab === 'marked' ? (
        filteredMarkedPatients.length === 0 ? (
          <div className="bg-surface border border-line rounded-l p-6 text-muted text-[15px]">
            {markedPatients.length === 0
              ? `No patients in ${currentWard?.name || 'this ward'} are currently marked for discharge.`
              : 'No marked patients match your search.'}
          </div>
        ) : (
          <div className="overflow-x-auto border border-line rounded-l bg-surface">
            <table className="w-full border-collapse text-[14px]">
              <thead>
                <tr className="bg-sunken text-muted text-[13px] text-left">
                  <th className="py-2.5 px-3 whitespace-nowrap">Bed</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">BHT No.</th>
                  <th className="py-2.5 px-3">Patient</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Age / Sex</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Diet</th>
                  <th className="py-2.5 px-3">Marked by &amp; note</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredMarkedPatients.map((p) => (
                  <tr
                    key={p.id}
                    onClick={() => openPatient(p, !isMO)}
                    className="border-t border-line cursor-pointer hover:bg-sunken/70 transition-colors"
                  >
                    <td className="py-3 px-3 font-bold tabular-nums whitespace-nowrap">Bed {p.bedLabel}</td>
                    <td className="py-3 px-3 font-mono text-[13px] whitespace-nowrap">{p.bhtNo}</td>
                    <td className="py-3 px-3">
                      <strong className="block text-[15px]">{p.fullName}</strong>
                      <span className="inline-block mt-0.5 text-[11px] font-bold px-2 py-0.5 rounded-full bg-alert-soft text-alert">
                        Awaiting Nursing discharge
                      </span>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap text-muted">
                      {p.age} y · {p.sex === 'FEMALE' ? 'F' : p.sex === 'MALE' ? 'M' : p.sex}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      {p.dietCode ? (
                        <strong className="text-primary tabular-nums">{p.dietCode}</strong>
                      ) : (
                        <span className="text-muted">No diet</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-[13px]">
                      <div className="font-bold">
                        {p.markedForDischargeByName || 'Medical Officer'}
                        {p.markedForDischargeAt ? (
                          <span className="font-normal text-muted ml-1.5">
                            · {formatColomboDateTime(p.markedForDischargeAt)}
                          </span>
                        ) : null}
                      </div>
                      <div className="text-muted">{p.markedForDischargeNote || '—'}</div>
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openPatient(p, !isMO);
                        }}
                        className="min-h-[36px] px-3.5 rounded-m bg-primary text-primary-ink font-bold text-[13px]"
                      >
                        {isMO ? 'Update / Cancel' : 'Complete discharge'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : boardTab === 'discharged' ? (
        filteredDischargedPatients.length === 0 ? (
          <div className="bg-surface border border-line rounded-l p-6 text-muted text-[15px]">
            {dischargedPatients.length === 0
              ? `No discharged patients recorded for ${currentWard?.name || 'this ward'} yet.`
              : 'No discharged patients match your search.'}
          </div>
        ) : (
          <div className="overflow-x-auto border border-line rounded-l bg-surface">
            <table className="w-full border-collapse text-[14px]">
              <thead>
                <tr className="bg-sunken text-muted text-[13px] text-left">
                  <th className="py-2.5 px-3 whitespace-nowrap">Bed</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">BHT No.</th>
                  <th className="py-2.5 px-3">Patient</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Age / Sex</th>
                  <th className="py-2.5 px-3">Outcome</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Discharged at</th>
                  <th className="py-2.5 px-3">Doctor discharge note</th>
                </tr>
              </thead>
              <tbody>
                {filteredDischargedPatients.map((p) => (
                  <tr key={p.id} className="border-t border-line hover:bg-sunken/40">
                    <td className="py-3 px-3 font-bold tabular-nums whitespace-nowrap">Bed {p.bedLabel}</td>
                    <td className="py-3 px-3 font-mono text-[13px] whitespace-nowrap">{p.bhtNo}</td>
                    <td className="py-3 px-3 font-bold text-[15px]">{p.fullName}</td>
                    <td className="py-3 px-3 whitespace-nowrap text-muted">
                      {p.age} y · {p.sex === 'FEMALE' ? 'F' : p.sex === 'MALE' ? 'M' : p.sex}
                    </td>
                    <td className="py-3 px-3">
                      <span className="inline-block text-[12px] font-bold px-2.5 py-0.5 rounded-full bg-sunken text-ink">
                        {formatOutcome(p.outcome, p.outcomeOtherText)}
                      </span>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap tabular-nums text-[13px]">
                      {formatColomboDateTime(p.dischargedAt)}
                    </td>
                    <td className="py-3 px-3 text-[13px] text-muted">
                      {p.markedForDischargeByName ? (
                        <div>
                          <strong className="text-ink">{p.markedForDischargeByName}</strong>
                          {p.markedForDischargeNote ? ` · ${p.markedForDischargeNote}` : ''}
                        </div>
                      ) : p.markedForDischargeNote ? (
                        p.markedForDischargeNote
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : patients.length === 0 && isNutritionMoOnly ? (
        <div className="bg-surface border border-line rounded-l p-6 text-muted text-[15px]">
          No patients in {currentWard?.name || 'this ward'} have been referred to the Nutrition Clinical Officer yet.
        </div>
      ) : filteredPatients.length === 0 ? (
        <div className="bg-surface border border-line rounded-l p-6 text-muted text-[15px]">
          No patients match your current filters.
        </div>
      ) : viewMode === 'table' ? (
        <div className="overflow-x-auto border border-line rounded-l bg-surface">
          <table className="w-full border-collapse text-[14px]">
            <thead>
              <tr className="bg-sunken text-muted text-[13px] text-left">
                <th className="py-2.5 px-3 whitespace-nowrap">Bed</th>
                <th className="py-2.5 px-3 whitespace-nowrap">BHT No.</th>
                <th className="py-2.5 px-3">Patient</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Age / Sex</th>
                <th className="py-2.5 px-3">Diet</th>
                <th className="py-2.5 px-3">Extras &amp; notes</th>
                <th className="py-2.5 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredPatients.map((p) => {
                const needsDiet = !p.dietCode;
                return (
                  <tr
                    key={p.id}
                    onClick={() => openPatient(p, false)}
                    className={`border-t border-line cursor-pointer transition-colors ${
                      needsDiet ? 'bg-alert-soft/60 hover:bg-alert-soft' : 'hover:bg-sunken/70'
                    }`}
                  >
                    <td className="py-3 px-3 font-bold tabular-nums whitespace-nowrap">Bed {p.bedLabel}</td>
                    <td className="py-3 px-3 font-mono text-[13px] whitespace-nowrap">{p.bhtNo}</td>
                    <td className="py-3 px-3">
                      <strong className="block text-[15px]">{p.fullName}</strong>
                      {p.foodsToAvoid && (
                        <span className="text-[12px] text-alert block">Avoid: {p.foodsToAvoid}</span>
                      )}
                      {p.referredToNutritionMo && (
                        <span className="inline-block mt-0.5 mr-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-primary-soft text-primary">
                          Nutrition MO{p.nutritionReferralNote ? ` · ${p.nutritionReferralNote}` : ''}
                        </span>
                      )}
                      {p.markedForDischarge && (
                        <span className="inline-block mt-0.5 text-[11px] font-bold px-2 py-0.5 rounded-full bg-alert-soft text-alert">
                          Marked for discharge{p.markedForDischargeNote ? ` · ${p.markedForDischargeNote}` : ''}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap text-muted">
                      {p.age} y · {p.sex === 'FEMALE' ? 'F' : p.sex === 'MALE' ? 'M' : p.sex}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      {p.dietCode ? (
                        <div>
                          <strong className="text-primary text-[16px] tabular-nums">{p.dietCode}</strong>
                          <span className="block text-[12px] text-muted">{p.diet?.dietTypeName}</span>
                        </div>
                      ) : p.lateAdmission ? (
                        <span className="inline-block text-[12px] font-bold px-2.5 py-0.5 rounded-full bg-sunken text-muted">
                          Admitted after count
                        </span>
                      ) : (
                        <span className="inline-block text-[12px] font-bold px-2.5 py-0.5 rounded-full bg-alert-soft text-alert">
                          Diet needed
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-[13px] text-muted">
                      {p.extras.length > 0 && (
                        <div>{p.extras.map((e) => e.label).join(', ')}</div>
                      )}
                      {p.diet && !p.diet.takesMilk && <div>No milk</div>}
                      {p.liquidReminderDue && <div className="text-alert font-bold">Liquid &gt; 3 days</div>}
                      {p.extras.length === 0 && (!p.diet || p.diet.takesMilk) && !p.liquidReminderDue && '—'}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {!isMO && p.markedForDischarge && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openPatient(p, true);
                            }}
                            className="min-h-[36px] px-3 rounded-m bg-alert text-white font-bold text-[13px]"
                          >
                            Complete discharge
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openPatient(p, false);
                          }}
                          className="min-h-[36px] px-3.5 rounded-m bg-primary text-primary-ink font-bold text-[13px]"
                        >
                          {isMO ? (needsDiet ? 'Set diet' : 'Edit diet') : 'View'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {filteredPatients.map((p) => {
            const needsDiet = !p.dietCode;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => openPatient(p, false)}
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
                  {p.markedForDischarge ? ' · Marked for discharge' : ''}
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
        canMarkDischarge={canMarkDischarge}
        initialShowDischarge={openInDischargeMode}
        extraFoodItems={extraFoodItems}
        onClose={() => {
          setActivePatient(null);
          setOpenInDischargeMode(false);
        }}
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
