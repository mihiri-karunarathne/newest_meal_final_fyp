import React from 'react';
import { OutcomeVerdict } from '../calc/outcomes';
import { Defect, TestStatus } from '../types';

export const TestStatusBadge: React.FC<{ status: TestStatus }> = ({ status }) => {
  const cls =
    status === 'Passed'
      ? 'bg-ok-light text-ok border-ok/30 dark:bg-ok/20 dark:text-[#7ee0a3]'
      : status === 'Failed'
        ? 'bg-alert-light text-alert border-alert/30 dark:bg-alert/20 dark:text-[#ff9c96]'
        : status === 'Blocked'
          ? 'bg-turmeric-light text-[#7d5700] border-turmeric/40 dark:bg-turmeric/20 dark:text-[#f6cb5a]'
          : 'bg-surface border-surface-border panel-muted';

  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-sm font-bold border ${cls}`}>
      {status}
    </span>
  );
};

export const VerdictBadge: React.FC<{ verdict: OutcomeVerdict }> = ({ verdict }) => {
  const cls =
    verdict === 'Improvement'
      ? 'bg-ok-light text-ok border-ok/30 dark:bg-ok/20 dark:text-[#7ee0a3]'
      : verdict === 'Downgrade'
        ? 'bg-alert-light text-alert border-alert/30 dark:bg-alert/20 dark:text-[#ff9c96]'
        : 'bg-surface border-surface-border panel-muted';

  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-sm font-bold border ${cls}`}>
      {verdict}
    </span>
  );
};

export const SeverityBadge: React.FC<{ severity: Defect['severity'] }> = ({ severity }) => {
  const cls =
    severity === 'Critical'
      ? 'bg-alert text-white border-alert'
      : severity === 'High'
        ? 'bg-alert-light text-alert border-alert/40 dark:bg-alert/25 dark:text-[#ff9c96]'
        : severity === 'Medium'
          ? 'bg-turmeric-light text-[#7d5700] border-turmeric/40 dark:bg-turmeric/25 dark:text-[#f6cb5a]'
          : 'bg-ward-light text-ward border-ward/30 dark:bg-ward/20 dark:text-[#7ad6be]';

  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-sm font-bold border ${cls}`}>
      {severity}
    </span>
  );
};

export const SourceChip: React.FC<{ label: string }> = ({ label }) => {
  const isHospital = label === 'Hospital record';
  const isMixed = label.startsWith('Mixed');
  const cls = isHospital
    ? 'bg-ok-light text-ok border-ok/30 dark:bg-ok/20 dark:text-[#7ee0a3]'
    : isMixed
      ? 'bg-turmeric-light text-[#7d5700] border-turmeric/40 dark:bg-turmeric/20 dark:text-[#f6cb5a]'
      : 'bg-ward-light text-ward border-ward/30 dark:bg-ward/20 dark:text-[#7ad6be]';

  return (
    <span className={`inline-flex items-center px-3 py-1 rounded-full text-sm font-bold border ${cls}`}>
      Data: {label}
    </span>
  );
};
