'use client';

import React from 'react';

const VARIANT_NAMES: Record<string, string> = {
  V: 'Vegetable day',
  E: 'Egg day',
  F: 'Fish day',
  MCF: 'Meat / canned fish day',
  DF: 'Dried fish day',
};

export function DayStrip({
  dateLabel,
  variant,
  nowHour = 11.8,
  nowLabel = '11:48 a.m.',
  cutoffA = '12:00',
  deliveryA = '14:00',
  cutoffB = '07:00',
  deliveryB = '08:00',
}: {
  dateLabel: string;
  variant: string;
  nowHour?: number;
  nowLabel?: string;
  cutoffA?: string;
  deliveryA?: string;
  cutoffB?: string;
  deliveryB?: string;
}) {
  const start = 6;
  const end = 18;
  const span = end - start;
  const clampedNow = Math.min(end, Math.max(start, nowHour));

  const parseH = (hhmm: string, fallback: number) => {
    const [h, m] = hhmm.split(':').map(Number);
    return isNaN(h ?? NaN) ? fallback : (h ?? 0) + (m ?? 0) / 60;
  };

  const events = [
    { h: parseH(cutoffB, 7), t: cutoffB, l: 'Lunch count', cut: true },
    { h: parseH(deliveryB, 8), t: deliveryB, l: 'Lunch delivery', cut: false },
    { h: 11, t: '11:00', l: 'Tally', cut: false },
    { h: parseH(cutoffA, 12), t: cutoffA, l: 'Order closes', cut: true },
    { h: parseH(deliveryA, 14), t: deliveryA, l: 'Delivery', cut: false },
    { h: 17.5, t: '17:30', l: 'Dinner', cut: false },
  ];

  const pos = (h: number) => `${(((h - start) / span) * 100).toFixed(2)}%`;

  return (
    <section
      aria-label="Today's timeline"
      className="bg-surface border border-line rounded-l p-5 mb-6"
    >
      <div className="flex justify-between items-baseline gap-3 flex-wrap">
        <strong className="text-[17px]">{dateLabel}</strong>
        <span className="text-muted text-[15px]">
          Diet day starts 12 noon · {VARIANT_NAMES[variant] ?? variant} ({variant})
        </span>
      </div>

      {/* Desktop & tablet timeline track */}
      <div className="hidden sm:block relative h-24 mt-3">
        <div className="absolute left-0 right-0 top-[30px] h-2 rounded bg-sunken" />
        <div
          className="absolute left-0 top-[30px] h-2 rounded bg-primary"
          style={{ width: pos(clampedNow) }}
        />
        {events.map((ev) => {
          const past = ev.h < clampedNow;
          return (
            <div
              key={ev.l}
              className="absolute top-0 -translate-x-1/2 text-center text-[13px] leading-tight text-muted w-20"
              style={{ left: pos(ev.h) }}
            >
              <div className="font-bold text-text tabular-nums">{ev.t}</div>
              <div
                className={`mx-auto rounded-full border-[3px] ${
                  ev.cut
                    ? 'w-[18px] h-[18px] mt-[5px] mb-[4px] border-turmeric'
                    : 'w-[14px] h-[14px] mt-[7px] mb-[6px] border-primary'
                } ${past ? 'bg-primary' : 'bg-surface'}`}
              />
              <span>{ev.l}</span>
            </div>
          );
        })}
        <div
          className="absolute top-[22px] w-[2px] h-[26px] bg-alert"
          style={{ left: pos(clampedNow) }}
        >
          <span className="absolute top-[58px] left-1/2 -translate-x-1/2 text-[12px] font-bold text-alert whitespace-nowrap">
            Now, {nowLabel}
          </span>
        </div>
      </div>

      {/* Mobile chip strip (< 600px) */}
      <div className="flex sm:hidden flex-wrap gap-2 mt-3">
        {events.map((ev) => (
          <span
            key={ev.l}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[13px] bg-sunken ${
              ev.h < clampedNow ? 'opacity-65' : ''
            }`}
          >
            <span
              className={`w-2.5 h-2.5 rounded-full border-2 ${
                ev.cut ? 'border-turmeric' : 'border-primary'
              } ${ev.h < clampedNow ? 'bg-primary' : 'bg-surface'}`}
            />
            <strong className="tabular-nums">{ev.t}</strong> {ev.l}
          </span>
        ))}
      </div>
    </section>
  );
}
