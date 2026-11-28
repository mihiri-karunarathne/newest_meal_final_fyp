'use client';

import React from 'react';

export interface ChoiceOption {
  value: string;
  label: string;
}

/**
 * Shared ChoiceWithOther component enforcing BR-14 across EVERY screen in DietDesk.
 * Picking "OTHER" immediately reveals a required "Please specify" text field (3–200 chars).
 */
export function ChoiceWithOther({
  id,
  label,
  options,
  value,
  otherText,
  onChange,
  onOtherChange,
  placeholder = 'Say what it is',
  showError = false,
}: {
  id: string;
  label: string;
  options: ChoiceOption[];
  value: string;
  otherText: string;
  onChange: (val: string) => void;
  onOtherChange: (txt: string) => void;
  placeholder?: string;
  showError?: boolean;
}) {
  const isOther = value === 'OTHER';
  const invalidOther = isOther && otherText.trim().length < 3;

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id} className="font-bold text-[15px]">
          {label}
        </label>
        <select
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="min-h-[44px] px-3 py-2 rounded-s border border-line bg-surface text-text"
        >
          <option value="">Choose…</option>
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
          <option value="OTHER">Other</option>
        </select>
      </div>

      {isOther && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}_other`} className="font-bold text-[15px] flex items-center gap-2">
            <span>Please specify</span>
            <span className="inline-block text-[12px] font-bold px-2 py-0.5 rounded-full bg-alert-soft text-alert">
              Required
            </span>
          </label>
          <input
            id={`${id}_other`}
            type="text"
            autoFocus
            value={otherText}
            onChange={(e) => onOtherChange(e.target.value)}
            placeholder={placeholder}
            className="min-h-[44px] px-3 py-2 rounded-s border border-line bg-surface text-text"
          />
          {showError && invalidOther && (
            <span className="text-[14px] text-alert font-bold">
              You chose Other. Please say what it is.
            </span>
          )}
        </div>
      )}
    </div>
  );
}
