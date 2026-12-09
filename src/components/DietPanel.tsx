'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { X } from 'lucide-react';
import { generateDietCode, suggestPaediatricMeasure } from '@/domain/diet-code';
import { DietVariantCode } from '@/domain/types';
import { ChoiceWithOther } from './ChoiceWithOther';

export interface BoardPatient {
  id: string;
  bhtNo: string;
  fullName: string;
  age: number;
  sex: string;
  foodsToAvoid?: string | null;
  bedId: string;
  bedLabel: string;
  wardId?: string;
  wardCode?: string;
  wardName?: string;
  lateAdmission: boolean;
  referredToNutritionMo?: boolean;
  referredToNutritionAt?: string | null;
  nutritionReferralNote?: string | null;
  markedForDischarge?: boolean;
  markedForDischargeAt?: string | null;
  markedForDischargeByName?: string | null;
  markedForDischargeNote?: string | null;
  dietNeededFlag: boolean;
  liquidReminderDue?: boolean;
  dietCode: string | null;
  diet: {
    dietTypeCode: string;
    dietTypeName: string;
    portion: 'FULL' | 'HALF' | 'PAED';
    paedMeasure: number | null;
    lunchFromHome: boolean;
    dinnerFromHome: boolean;
    allFromHome: boolean;
    takesMilk: boolean;
    isTbPatient: boolean;
    isPregnant: boolean;
    heProteinItems?: string[] | null;
  } | null;
  extras: Array<{
    id?: string;
    foodItemId: string | null;
    label: string;
    otherItemText?: string | null;
    qty: number;
    unit: string;
    replacesRice: boolean;
  }>;
}

const DIET_TILES = [
  { c: 'NF', n: 'Normal', d: 'Schedule 2' },
  { c: 'DB', n: 'Diabetic', d: 'Schedules 10, 11' },
  { c: 'KD', n: 'Kidney', d: 'Schedule 12' },
  { c: 'HP', n: 'High protein', d: 'Schedules 8, 9' },
  { c: 'HE', n: 'High protein & energy', d: 'Schedule 13' },
  { c: 'LT', n: 'Long-term', d: 'Schedules 5–7' },
  { c: 'LQ', n: 'Liquid', d: 'Schedule 14, max 3 days' },
  { c: 'PD', n: 'Paediatric', d: 'Schedule 4, by age' },
  { c: 'SP', n: 'Special', d: 'Itemised by MO' },
  { c: 'PY', n: 'Paying ward', d: 'Within daily limit' },
];

const HE_PROTEIN_OPTIONS = [
  'Egg (1 each)',
  'Liquid milk 200 ml / 25 g powder',
  'Chicken 60 g',
  'Fish 60 g',
  'Dhal 60 g (vegan)',
  'Soya 60 g (vegan)',
];

export interface ExtraFoodOption {
  id: string;
  serial: string;
  name: string;
  baseUnit: string;
  unitPriceRs?: number;
  availability?: {
    status: 'AVAILABLE' | 'LOW' | 'BLOCKED';
    blocked: boolean;
    blockReason: string | null;
    monthlyRemainingRs: number | null;
    yearlyRemainingRs: number | null;
  };
  suggestedSubstitutes?: Array<{
    name: string;
    foodItemId: string | null;
    serial: string | null;
    unitPriceRs: number | null;
    note: string;
  }>;
}

export function DietPanel({
  patient,
  variant,
  isMO,
  canReferNutrition = false,
  canMarkDischarge = false,
  initialShowDischarge = false,
  extraFoodItems,
  onClose,
  onSaved,
  onToast,
}: {
  patient: BoardPatient | null;
  variant: string;
  isMO: boolean;
  canReferNutrition?: boolean;
  canMarkDischarge?: boolean;
  initialShowDischarge?: boolean;
  extraFoodItems: ExtraFoodOption[];
  onClose: () => void;
  onSaved: () => void;
  onToast: (msg: string, tone?: 'default' | 'error') => void;
}) {
  const [dietTypeCode, setDietTypeCode] = useState('NF');
  const [portion, setPortion] = useState<'FULL' | 'HALF' | 'PAED'>('FULL');
  const [paedMeasure, setPaedMeasure] = useState<number>(1);
  const [lunchFromHome, setLunchFromHome] = useState(false);
  const [dinnerFromHome, setDinnerFromHome] = useState(false);
  const [allFromHome, setAllFromHome] = useState(false);
  const [takesMilk, setTakesMilk] = useState(true);
  const [isTbPatient, setIsTbPatient] = useState(false);
  const [isPregnant, setIsPregnant] = useState(false);
  const [heItems, setHeItems] = useState<string[]>([]);
  const [extras, setExtras] = useState<Array<{ foodItemId: string | null; label: string; otherItemText?: string | null; qty: number; unit: string; replacesRice: boolean }>>([]);

  // Extra picker state
  const [extraChoice, setExtraChoice] = useState('');
  const [extraOther, setExtraOther] = useState('');
  const [extraQty, setExtraQty] = useState('1');

  // NO Discharge modal state
  const [showDischarge, setShowDischarge] = useState(false);
  const [dischargeOutcome, setDischargeOutcome] = useState('');
  const [dischargeOther, setDischargeOther] = useState('');
  const [dischargeErr, setDischargeErr] = useState(false);
  const [saving, setSaving] = useState(false);

  // MO -> Nutrition Clinical Officer referral state
  const [referredNutrition, setReferredNutrition] = useState(false);
  const [nutritionNote, setNutritionNote] = useState('');
  const [referringBusy, setReferringBusy] = useState(false);

  // MO -> Mark for discharge state (Nurse completes actual discharge)
  const [markedDischarge, setMarkedDischarge] = useState(false);
  const [dischargeMarkNote, setDischargeMarkNote] = useState('');
  const [markDischargeBusy, setMarkDischargeBusy] = useState(false);

  useEffect(() => {
    if (!patient) return;
    const d = patient.diet;
    setDietTypeCode(d?.dietTypeCode ?? 'NF');
    setPortion(d?.portion ?? 'FULL');
    const suggested = suggestPaediatricMeasure(patient.age);
    setPaedMeasure(d?.paedMeasure ?? suggested.measure ?? 1);
    setLunchFromHome(d?.lunchFromHome ?? false);
    setDinnerFromHome(d?.dinnerFromHome ?? false);
    setAllFromHome(d?.allFromHome ?? false);
    setTakesMilk(d?.takesMilk ?? true);
    setIsTbPatient(d?.isTbPatient ?? false);
    setIsPregnant(d?.isPregnant ?? false);
    setHeItems(Array.isArray(d?.heProteinItems) ? d!.heProteinItems : []);
    setExtras(patient.extras ?? []);
    setShowDischarge(Boolean(initialShowDischarge));
    setDischargeOutcome('');
    setDischargeOther('');
    setDischargeErr(false);
    setReferredNutrition(Boolean(patient.referredToNutritionMo));
    setNutritionNote(patient.nutritionReferralNote || '');
    setMarkedDischarge(Boolean(patient.markedForDischarge));
    setDischargeMarkNote(patient.markedForDischargeNote || '');
  }, [patient, initialShowDischarge]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!patient) return null;

  const previewCode =
    generateDietCode({
      dietTypeCode,
      variant: (variant as DietVariantCode) || 'V',
      portion,
      paedMeasure: dietTypeCode === 'PD' ? paedMeasure : null,
      lunchFromHome,
      dinnerFromHome,
      allFromHome,
    }) ?? '—';

  const paedInfo = suggestPaediatricMeasure(patient.age);

  const availableExtraFoodItems = extraFoodItems.filter((fi) => !fi.availability?.blocked);
  const blockedExtraFoodItems = extraFoodItems.filter((fi) => Boolean(fi.availability?.blocked));
  const selectedExtraItem = availableExtraFoodItems.find((f) => f.id === extraChoice) ?? null;
  const isSelectedExtraBlocked = Boolean(selectedExtraItem?.availability?.blocked);

  const pickSubstitute = (sub: { name: string; foodItemId: string | null }) => {
    if (sub.foodItemId && extraFoodItems.some((f) => f.id === sub.foodItemId)) {
      setExtraChoice(sub.foodItemId);
      setExtraOther('');
      return;
    }
    // Schedule 1 nominated substitute not listed as its own dropdown item (e.g. Guava / Pears for Apple)
    setExtraChoice('OTHER');
    setExtraOther(`${sub.name} (Sch. 1 substitute)`);
  };

  const addExtra = () => {
    if (!extraChoice) return;
    if (isSelectedExtraBlocked) {
      onToast(
        `${selectedExtraItem!.name} is not available — ${selectedExtraItem!.availability?.blockReason || 'monthly/yearly budget limit reached'}.`,
        'error',
      );
      return;
    }
    if (extraChoice === 'OTHER') {
      if (extraOther.trim().length < 3) {
        onToast('You chose Other. Please say what it is.', 'error');
        return;
      }
      setExtras((prev) => [
        ...prev,
        {
          foodItemId: null,
          otherItemText: extraOther.trim(),
          label: `Other: ${extraOther.trim()} (${extraQty})`,
          qty: parseFloat(extraQty) || 1,
          unit: 'unit',
          replacesRice: false,
        },
      ]);
      setExtraOther('');
      setExtraChoice('');
      return;
    }
    const item = extraFoodItems.find((f) => f.id === extraChoice);
    if (!item) return;
    const qtyNum = parseFloat(extraQty) || 1;
    setExtras((prev) => [
      ...prev,
      {
        foodItemId: item.id,
        label: `${item.name} (${qtyNum} ${item.baseUnit})`,
        qty: qtyNum,
        unit: item.baseUnit,
        replacesRice: item.serial === '5001',
      },
    ]);
    setExtraChoice('');
  };

  const handleSaveDiet = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/v1/patients/${patient.id}/diet`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dietTypeCode,
          portion: dietTypeCode === 'PD' ? 'PAED' : portion,
          paedMeasure: dietTypeCode === 'PD' ? paedMeasure : null,
          lunchFromHome,
          dinnerFromHome,
          allFromHome,
          takesMilk,
          isTbPatient,
          isPregnant,
          heProteinItems: dietTypeCode === 'HE' ? heItems : undefined,
          extras: extras.map((e) => ({
            foodItemId: e.foodItemId,
            otherItemText: e.otherItemText ?? null,
            qty: e.qty,
            unit: e.unit,
            replacesRice: e.replacesRice,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error?.message || 'Could not save diet.', 'error');
        return;
      }
      onToast(`Diet saved: ${data.dietCode || previewCode}`);
      onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleNutritionReferral = async (nextReferred: boolean) => {
    setReferringBusy(true);
    try {
      const res = await fetch(`/api/v1/patients/${patient.id}/nutrition-referral`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          referred: nextReferred,
          note: nextReferred ? nutritionNote.trim() || null : null,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        onToast(d.error?.message || 'Could not update Nutrition Clinical Officer referral.', 'error');
        return;
      }
      setReferredNutrition(nextReferred);
      if (!nextReferred) setNutritionNote('');
      onToast(
        nextReferred
          ? `${patient.fullName} sent to the Nutrition Clinical Officer for special diet attention.`
          : `Removed Nutrition Clinical Officer referral for ${patient.fullName}.`,
      );
      onSaved();
    } finally {
      setReferringBusy(false);
    }
  };

  const handleMarkDischarge = async (nextMarked: boolean) => {
    setMarkDischargeBusy(true);
    try {
      const res = await fetch(`/api/v1/patients/${patient.id}/mark-discharge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          marked: nextMarked,
          note: nextMarked ? dischargeMarkNote.trim() || null : null,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        onToast(d.error?.message || 'Could not update discharge mark.', 'error');
        return;
      }
      setMarkedDischarge(nextMarked);
      if (!nextMarked) setDischargeMarkNote('');
      onToast(
        nextMarked
          ? `${patient.fullName} marked for discharge. Nursing Officer can now complete the discharge.`
          : `Removed discharge mark for ${patient.fullName}.`,
      );
      onSaved();
    } finally {
      setMarkDischargeBusy(false);
    }
  };

  const handleAskMO = async () => {
    const res = await fetch(`/api/v1/patients/${patient.id}/diet-needed`, { method: 'POST' });
    if (res.ok) {
      onToast('Medical Officer notified');
      onSaved();
      onClose();
    } else {
      const d = await res.json();
      onToast(d.error?.message || 'Failed to notify MO', 'error');
    }
  };

  const handleDischarge = async () => {
    if (!dischargeOutcome) {
      onToast('Choose the discharge outcome', 'error');
      return;
    }
    if (dischargeOutcome === 'OTHER' && dischargeOther.trim().length < 3) {
      setDischargeErr(true);
      onToast('You chose Other. Please say what it is.', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/v1/patients/${patient.id}/discharge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          outcome: dischargeOutcome,
          outcomeOtherText: dischargeOutcome === 'OTHER' ? dischargeOther.trim() : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error?.message || 'Could not discharge patient', 'error');
        return;
      }
      onToast(`${patient.fullName} discharged`);
      onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="fixed inset-0 bg-[#0A1411]/45 z-40" onClick={onClose} />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="diet-panel-title"
        className="fixed top-0 right-0 bottom-0 w-full max-w-[560px] bg-surface z-50 flex flex-col shadow-2xl border-l border-line"
      >
        <header className="px-6 pt-5 pb-3 border-b border-line flex items-start justify-between gap-3">
          <div>
            <h2 id="diet-panel-title" className="text-[20px] font-bold m-0">
              {patient.fullName}
            </h2>
            <p className="text-muted text-[15px] m-0">
              {patient.wardName ? `${patient.wardName} · ` : ''}Bed {patient.bedLabel} · {patient.bhtNo} · {patient.age} y
              {patient.foodsToAvoid ? ` · Avoid: ${patient.foodsToAvoid}` : ''}
            </p>
            {referredNutrition && (
              <div className="mt-1.5 inline-flex flex-wrap items-center gap-1.5 text-[12px] font-bold px-2.5 py-0.5 rounded-full bg-primary-soft text-primary">
                <span>Nutrition Clinical Officer referral</span>
                {nutritionNote && <span className="font-normal">· {nutritionNote}</span>}
              </div>
            )}
            {markedDischarge && (
              <div className="mt-1.5 inline-flex flex-wrap items-center gap-1.5 text-[12px] font-bold px-2.5 py-0.5 rounded-full bg-alert-soft text-alert ml-1.5">
                <span>Marked for discharge</span>
                {patient.markedForDischargeByName && (
                  <span className="font-normal">· by {patient.markedForDischargeByName}</span>
                )}
                {dischargeMarkNote && <span className="font-normal">· {dischargeMarkNote}</span>}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-m border border-line hover:bg-sunken"
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        {!isMO ? (
          <>
            <div className="p-6 overflow-y-auto flex-1 space-y-5">
              {patient.markedForDischarge && (
                <div className="p-4 rounded-m bg-alert-soft border border-alert/40 space-y-1.5">
                  <strong className="block text-[15px] text-alert">
                    Marked for discharge by Doctor{patient.markedForDischargeByName ? ` (${patient.markedForDischargeByName})` : ''}
                  </strong>
                  {patient.markedForDischargeNote && (
                    <p className="text-[14px] m-0">Note: {patient.markedForDischargeNote}</p>
                  )}
                  <p className="text-[13px] text-muted m-0">
                    Please complete the discharge process below once the patient leaves the ward.
                  </p>
                </div>
              )}

              <div>
                <p className="text-muted text-[15px] mb-1">Current diet</p>
                <div className="text-[30px] font-bold text-primary tabular-nums">
                  {patient.dietCode || 'No diet yet'}
                </div>
                <p className="text-muted text-[14px] mt-1">
                  {patient.diet
                    ? patient.diet.dietTypeName
                    : 'Only a Medical Officer can set the diet (Circular para 7.5).'}
                </p>
              </div>

              {patient.extras.length > 0 && (
                <div>
                  <p className="font-bold text-[15px] mb-1">Extras (Health 32)</p>
                  <ul className="list-disc pl-5 text-[15px]">
                    {patient.extras.map((ex, i) => (
                      <li key={i}>{ex.label}</li>
                    ))}
                  </ul>
                </div>
              )}

              {showDischarge && (
                <div className="p-4 rounded-m bg-sunken border border-line space-y-3">
                  <p className="font-bold m-0">Discharge {patient.fullName}</p>
                  <ChoiceWithOther
                    id="discharge-outcome"
                    label="Outcome"
                    value={dischargeOutcome}
                    otherText={dischargeOther}
                    onChange={setDischargeOutcome}
                    onOtherChange={setDischargeOther}
                    showError={dischargeErr}
                    placeholder="e.g. Absconded"
                    options={[
                      { value: 'DISCHARGED', label: 'Discharged home' },
                      { value: 'DIED', label: 'Died' },
                      { value: 'TRANSFERRED_OUT', label: 'Transferred to another hospital' },
                      { value: 'LAMA', label: 'Left against medical advice' },
                    ]}
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleDischarge}
                      className="min-h-[44px] px-4 rounded-m bg-primary text-primary-ink font-bold"
                    >
                      Confirm discharge
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowDischarge(false)}
                      className="min-h-[44px] px-4 rounded-m border border-line bg-surface font-bold"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>

            <footer className="px-6 py-3.5 border-t border-line flex items-center gap-2.5 flex-wrap">
              {!patient.diet && (
                <button
                  type="button"
                  onClick={handleAskMO}
                  className="min-h-[44px] px-4 rounded-m bg-primary text-primary-ink font-bold"
                >
                  Ask MO for a diet
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowDischarge(true)}
                className={`min-h-[44px] px-4 rounded-m font-bold ${
                  patient.markedForDischarge
                    ? 'bg-primary text-primary-ink hover:brightness-105'
                    : 'border border-line bg-surface hover:bg-sunken'
                }`}
              >
                {patient.markedForDischarge ? 'Complete discharge' : 'Discharge'}
              </button>
              <div className="flex-1" />
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 rounded-m border border-line bg-surface hover:bg-sunken font-bold"
              >
                Close
              </button>
            </footer>
          </>
        ) : (
          <>
            <div className="p-6 overflow-y-auto flex-1 space-y-5">
              <div>
                <p className="font-bold mb-2">Diet</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {DIET_TILES.map((d) => {
                    const selected = dietTypeCode === d.c;
                    return (
                      <button
                        key={d.c}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          setDietTypeCode(d.c);
                          if (d.c === 'PD') setPortion('PAED');
                          else if (portion === 'PAED') setPortion('FULL');
                        }}
                        className={`text-left p-3 rounded-m min-h-[64px] border transition-colors ${
                          selected
                            ? 'border-2 border-primary bg-primary-soft'
                            : 'border-line bg-surface hover:bg-sunken'
                        }`}
                      >
                        <strong className="block text-[16px]">{d.n}</strong>
                        <span className="text-[14px] text-muted">{d.d}</span>
                      </button>
                    );
                  })}
                </div>
                {patient.age < 12 && (
                  <p className="text-[14px] text-muted mt-2">
                    Under 12 — {paedInfo.suggestion} (Circular para 5.3.1).
                  </p>
                )}
              </div>

              {dietTypeCode === 'PD' ? (
                <div>
                  <p className="font-bold mb-2">Paediatric measure (Schedule 4)</p>
                  <div className="inline-flex rounded-m border border-line overflow-hidden">
                    {[1, 2, 3, 4].map((m) => (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={paedMeasure === m}
                        onClick={() => setPaedMeasure(m)}
                        className={`min-h-[44px] px-4 font-bold ${
                          paedMeasure === m ? 'bg-primary text-primary-ink' : 'bg-surface hover:bg-sunken'
                        }`}
                      >
                        M{m}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div>
                  <p className="font-bold mb-2">Portion</p>
                  <div className="inline-flex rounded-m border border-line overflow-hidden" role="group" aria-label="Portion">
                    {(['FULL', 'HALF'] as const).map((p) => (
                      <button
                        key={p}
                        type="button"
                        aria-pressed={portion === p}
                        onClick={() => setPortion(p)}
                        className={`min-h-[44px] px-5 ${
                          portion === p ? 'bg-primary text-primary-ink font-bold' : 'bg-surface hover:bg-sunken'
                        }`}
                      >
                        {p === 'FULL' ? 'Full' : 'Half'}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {dietTypeCode === 'HE' && (
                <div className="p-3.5 rounded-m bg-sunken border border-line space-y-2">
                  <p className="font-bold text-[15px] m-0">
                    High protein & energy items (Schedule 13 — choose {isPregnant ? 'at least 1' : 'at least 2'})
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {HE_PROTEIN_OPTIONS.map((opt) => {
                      const pressed = heItems.includes(opt);
                      return (
                        <button
                          key={opt}
                          type="button"
                          aria-pressed={pressed}
                          onClick={() =>
                            setHeItems((prev) =>
                              prev.includes(opt) ? prev.filter((x) => x !== opt) : [...prev, opt],
                            )
                          }
                          className={`px-3 py-1.5 rounded-full text-[14px] border ${
                            pressed ? 'bg-primary-soft border-primary text-primary font-bold' : 'bg-surface border-line'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                  <label className="flex items-center gap-2 text-[14px] pt-1">
                    <input
                      type="checkbox"
                      checked={isPregnant}
                      onChange={(e) => setIsPregnant(e.target.checked)}
                      className="w-5 h-5 accent-primary"
                    />
                    Pregnant mother (1 protein item required)
                  </label>
                </div>
              )}

              {dietTypeCode === 'LT' && (
                <label className="flex items-center justify-between gap-3 py-3 border-t border-line">
                  <span>
                    <strong className="block">TB patient</strong>
                    <span className="text-[14px] text-muted">Adds 1 egg daily; excludes tuna/herring (Circ. para 5.4.2)</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={isTbPatient}
                    onChange={(e) => setIsTbPatient(e.target.checked)}
                    className="w-6 h-6 accent-primary"
                  />
                </label>
              )}

              <div className="divide-y divide-line border-t border-b border-line">
                <label className="flex items-center justify-between gap-3 py-3">
                  <span>
                    <strong className="block">Lunch from home</strong>
                    <span className="text-[14px] text-muted">Hospital lunch is not ordered</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={lunchFromHome}
                    onChange={(e) => {
                      setLunchFromHome(e.target.checked);
                      if (e.target.checked) setAllFromHome(false);
                    }}
                    className="w-6 h-6 accent-primary"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 py-3">
                  <span>
                    <strong className="block">Dinner from home</strong>
                    <span className="text-[14px] text-muted">Hospital dinner is not ordered</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={dinnerFromHome}
                    onChange={(e) => {
                      setDinnerFromHome(e.target.checked);
                      if (e.target.checked) setAllFromHome(false);
                    }}
                    className="w-6 h-6 accent-primary"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 py-3">
                  <span>
                    <strong className="block">All food from home</strong>
                    <span className="text-[14px] text-muted">Nothing is ordered (ND)</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={allFromHome}
                    onChange={(e) => {
                      setAllFromHome(e.target.checked);
                      if (e.target.checked) {
                        setLunchFromHome(false);
                        setDinnerFromHome(false);
                      }
                    }}
                    className="w-6 h-6 accent-primary"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 py-3">
                  <span>
                    <strong className="block">Takes milk</strong>
                    <span className="text-[14px] text-muted">Turn off if the patient does not drink milk</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={takesMilk}
                    onChange={(e) => setTakesMilk(e.target.checked)}
                    className="w-6 h-6 accent-primary"
                  />
                </label>
              </div>

              <div>
                <p className="font-bold mb-2">
                  Extras <span className="font-normal text-[14px] text-muted">(Health 32)</span>
                </p>
                {extras.length === 0 ? (
                  <p className="text-[14px] text-muted mb-2">No extras.</p>
                ) : (
                  <div className="divide-y divide-line mb-3">
                    {extras.map((ex, i) => (
                      <div key={i} className="flex items-center justify-between py-2">
                        <span>{ex.label}</span>
                        <button
                          type="button"
                          onClick={() => setExtras((prev) => prev.filter((_, idx) => idx !== i))}
                          className="text-primary underline text-[15px]"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2.5">
                  <ChoiceWithOther
                    id="extra-picker"
                    label="Add extra item"
                    value={extraChoice}
                    otherText={extraOther}
                    onChange={setExtraChoice}
                    onOtherChange={setExtraOther}
                    placeholder="e.g. Soup 200 ml"
                    options={availableExtraFoodItems.map((fi) => ({
                      value: fi.id,
                      label:
                        fi.availability?.status === 'LOW'
                          ? `${fi.name} (${fi.baseUnit} · Low budget)`
                          : `${fi.name} (${fi.baseUnit})`,
                    }))}
                  />

                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="0.1"
                      step="any"
                      value={extraQty}
                      onChange={(e) => setExtraQty(e.target.value)}
                      aria-label="Extra quantity"
                      disabled={isSelectedExtraBlocked}
                      className="w-24 min-h-[44px] px-3 rounded-s border border-line bg-surface text-right tabular-nums disabled:opacity-50"
                    />
                    <button
                      type="button"
                      disabled={isSelectedExtraBlocked}
                      onClick={addExtra}
                      className="min-h-[44px] px-4 rounded-m border border-line bg-surface hover:bg-sunken font-bold text-[15px] disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      Add extra
                    </button>
                  </div>

                  {blockedExtraFoodItems.length > 0 && (
                    <div
                      role="status"
                      className="p-3.5 rounded-m bg-alert-soft/80 border border-alert/50 text-[13px] space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <strong className="text-alert text-[14px]">
                          Removed from list — limit reached ({blockedExtraFoodItems.length})
                        </strong>
                        <Link
                          href="/at-limit"
                          onClick={onClose}
                          className="text-primary underline font-bold text-[13px]"
                        >
                          View all items at limit →
                        </Link>
                      </div>
                      <p className="m-0 text-muted">
                        These items have reached their allocated budget and cannot be ordered or selected until funds are available:
                      </p>
                      <div className="space-y-2">
                        {blockedExtraFoodItems.map((fi) => (
                          <div key={fi.id} className="p-2.5 rounded-s bg-surface border border-line space-y-1.5">
                            <div className="font-bold text-text">
                              {fi.name} <span className="font-normal text-muted">({fi.serial})</span>
                            </div>
                            <div className="text-alert text-[12px]">
                              {fi.availability?.blockReason || 'Allocated budget limit reached'}
                            </div>
                            {fi.suggestedSubstitutes && fi.suggestedSubstitutes.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                <span className="text-[12px] text-muted font-bold">Substitutes:</span>
                                {fi.suggestedSubstitutes.map((sub) => (
                                  <button
                                    key={sub.name}
                                    type="button"
                                    onClick={() => pickSubstitute(sub)}
                                    className="min-h-[30px] px-2.5 rounded-full bg-surface border border-primary text-primary font-bold text-[12px] hover:bg-primary-soft"
                                  >
                                    Use {sub.name}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {canReferNutrition && (
                <div className="p-4 rounded-m border border-line bg-sunken/50 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <strong className="text-[15px]">Special diet attention — Nutrition Clinical Officer</strong>
                    {referredNutrition && (
                      <span className="text-[12px] font-bold px-2.5 py-0.5 rounded-full bg-ok-soft text-ok">
                        Sent
                      </span>
                    )}
                  </div>
                  <p className="text-[13px] text-muted m-0">
                    Send this patient&apos;s profile to the Nutrition Clinical Officer assigned to this ward so they can review and allocate a specialised diet.
                  </p>
                  <input
                    type="text"
                    value={nutritionNote}
                    onChange={(e) => setNutritionNote(e.target.value)}
                    placeholder="Optional clinical note (e.g. renal diet review, malnutrition)"
                    maxLength={300}
                    className="w-full min-h-[40px] px-3 rounded-s border border-line bg-surface text-[14px]"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={referringBusy}
                      onClick={() => handleNutritionReferral(true)}
                      className="min-h-[40px] px-4 rounded-m bg-primary text-primary-ink font-bold text-[14px] disabled:opacity-50"
                    >
                      {referringBusy
                        ? 'Sending…'
                        : referredNutrition
                          ? 'Update nutrition referral'
                          : 'Send to Nutrition Clinical Officer'}
                    </button>
                    {referredNutrition && (
                      <button
                        type="button"
                        disabled={referringBusy}
                        onClick={() => handleNutritionReferral(false)}
                        className="min-h-[40px] px-3.5 rounded-m border border-line bg-surface hover:bg-sunken font-bold text-[14px] disabled:opacity-50"
                      >
                        Cancel referral
                      </button>
                    )}
                  </div>
                </div>
              )}

              {canMarkDischarge && (
                <div className="p-4 rounded-m border border-line bg-sunken/50 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <strong className="text-[15px]">Discharge plan (Mark for discharge)</strong>
                    {markedDischarge && (
                      <span className="text-[12px] font-bold px-2.5 py-0.5 rounded-full bg-alert-soft text-alert">
                        Marked for discharge
                      </span>
                    )}
                  </div>
                  <p className="text-[13px] text-muted m-0">
                    Mark this patient for discharge so the Nursing Officer in this ward can see them in the Marked for discharge table and complete the discharge process.
                  </p>
                  <input
                    type="text"
                    value={dischargeMarkNote}
                    onChange={(e) => setDischargeMarkNote(e.target.value)}
                    placeholder="Optional discharge note (e.g. Fit for discharge after afternoon review)"
                    maxLength={300}
                    className="w-full min-h-[40px] px-3 rounded-s border border-line bg-surface text-[14px]"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={markDischargeBusy}
                      onClick={() => handleMarkDischarge(true)}
                      className="min-h-[40px] px-4 rounded-m bg-alert text-white font-bold text-[14px] disabled:opacity-50"
                    >
                      {markDischargeBusy
                        ? 'Saving…'
                        : markedDischarge
                          ? 'Update discharge mark'
                          : 'Mark for discharge'}
                    </button>
                    {markedDischarge && (
                      <button
                        type="button"
                        disabled={markDischargeBusy}
                        onClick={() => handleMarkDischarge(false)}
                        className="min-h-[40px] px-3.5 rounded-m border border-line bg-surface hover:bg-sunken font-bold text-[14px] disabled:opacity-50"
                      >
                        Cancel mark
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            <footer className="px-6 py-3.5 border-t border-line flex items-center gap-3">
              <div>
                <span className="text-[13px] text-muted block">Code on the diet sheet</span>
                <div className="text-[28px] font-bold text-primary leading-none tabular-nums">{previewCode}</div>
              </div>
              <div className="flex-1" />
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 rounded-m border border-line bg-surface hover:bg-sunken font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveDiet}
                className="min-h-[44px] px-5 rounded-m bg-primary text-primary-ink font-bold hover:brightness-105 disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save diet'}
              </button>
            </footer>
          </>
        )}
      </aside>
    </>
  );
}
