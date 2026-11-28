'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useApp } from '@/components/AppShell';

interface WardWithBeds {
  id: string;
  name: string;
  beds: Array<{ id: string; label: string; occupied: boolean }>;
}

export default function AdmitPatientPage() {
  const { toast } = useApp();
  const router = useRouter();
  const [wards, setWards] = useState<WardWithBeds[]>([]);
  const [bhtNo, setBhtNo] = useState('');
  const [fullName, setFullName] = useState('');
  const [age, setAge] = useState('');
  const [sex, setSex] = useState('FEMALE');
  const [nationality, setNationality] = useState('LOCAL');
  const [wardId, setWardId] = useState('');
  const [bedId, setBedId] = useState('');
  const [foodsToAvoid, setFoodsToAvoid] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch('/api/v1/wards')
      .then((r) => r.json())
      .then((d) => {
        const list: WardWithBeds[] = d.wards || [];
        setWards(list);
        if (list[0]) {
          setWardId(list[0].id);
          const firstFree = list[0].beds.find((b) => !b.occupied);
          if (firstFree) setBedId(firstFree.id);
        }
      });
  }, []);

  const currentWard = wards.find((w) => w.id === wardId);
  const freeBeds = currentWard?.beds.filter((b) => !b.occupied) ?? [];

  const handleWardChange = (nextWardId: string) => {
    setWardId(nextWardId);
    const w = wards.find((x) => x.id === nextWardId);
    const firstFree = w?.beds.find((b) => !b.occupied);
    setBedId(firstFree?.id ?? '');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/v1/patients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bhtNo,
          fullName,
          age: parseFloat(age),
          sex,
          nationality,
          wardId,
          bedId,
          foodsToAvoid: foodsToAvoid.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error?.message || 'Could not admit patient', 'error');
        return;
      }
      toast(`${fullName} admitted to bed ${data.patient.bed.label}. Medical Officer notified.`);
      router.push('/ward');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <h1 className="text-[28px] font-bold mb-1">Admit patient</h1>
      <p className="text-muted mb-5">
        The patient appears on the ward board straight away. The Medical Officer sets the diet.
      </p>

      <form
        onSubmit={handleSubmit}
        className="bg-surface border border-line rounded-l p-6 max-w-[740px] space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="bhtNo" className="font-bold text-[15px]">
              BHT number
            </label>
            <input
              id="bhtNo"
              required
              value={bhtNo}
              onChange={(e) => setBhtNo(e.target.value)}
              placeholder="e.g. BHT-4521"
              className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="fullName" className="font-bold text-[15px]">
              Full name
            </label>
            <input
              id="fullName"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="age" className="font-bold text-[15px]">
              Age (years)
            </label>
            <input
              id="age"
              type="number"
              step="0.1"
              min="0"
              max="130"
              required
              value={age}
              onChange={(e) => setAge(e.target.value)}
              className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="sex" className="font-bold text-[15px]">
              Sex
            </label>
            <select
              id="sex"
              value={sex}
              onChange={(e) => setSex(e.target.value)}
              className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
            >
              <option value="FEMALE">Female</option>
              <option value="MALE">Male</option>
              <option value="OTHER">Other</option>
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="wardId" className="font-bold text-[15px]">
              Ward
            </label>
            <select
              id="wardId"
              value={wardId}
              onChange={(e) => handleWardChange(e.target.value)}
              className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
            >
              {wards.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="bedId" className="font-bold text-[15px]">
              Free bed
            </label>
            <select
              id="bedId"
              required
              value={bedId}
              onChange={(e) => setBedId(e.target.value)}
              className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
            >
              {freeBeds.map((b) => (
                <option key={b.id} value={b.id}>
                  Bed {b.label} (free)
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="nationality" className="font-bold text-[15px]">
              Nationality <span className="font-normal text-muted">(paying wards)</span>
            </label>
            <select
              id="nationality"
              value={nationality}
              onChange={(e) => setNationality(e.target.value)}
              className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
            >
              <option value="LOCAL">Sri Lankan</option>
              <option value="FOREIGN">Foreign</option>
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="foodsToAvoid" className="font-bold text-[15px]">
              Foods to avoid <span className="font-normal text-muted">(optional)</span>
            </label>
            <input
              id="foodsToAvoid"
              value={foodsToAvoid}
              onChange={(e) => setFoodsToAvoid(e.target.value)}
              placeholder="e.g. Shellfish allergy"
              className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 pt-2">
          <button
            type="submit"
            disabled={saving || freeBeds.length === 0}
            className="min-h-[44px] px-5 rounded-m bg-primary text-primary-ink font-bold disabled:opacity-50"
          >
            {saving ? 'Admitting…' : 'Admit patient'}
          </button>
          <span className="text-[14px] text-muted">
            Admitted after cut-off? The patient goes into the next order or an emergency top-up.
          </span>
        </div>
      </form>
    </div>
  );
}
