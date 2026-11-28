'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useApp } from '@/components/AppShell';
import { EmailReportModal } from '@/components/EmailReportModal';

interface ReportsPayload {
  catalog: Array<{ key: string; name: string; formNo: string; description: string }>;
  wards: Array<{ id: string; name: string }>;
  schedules: Array<{ id: string; label: string; frequency: string; time: string; format: string; active: boolean }>;
  emailLog: Array<{ id: string; refNo: string; emailCode: string; to: string[]; subject: string; status: string; createdAt: string; error: string | null }>;
  contacts: Array<{ id: string; name: string; email: string }>;
  contactGroups: Array<{ id: string; name: string }>;
}

export default function ReportsPage() {
  const { toast } = useApp();
  const [data, setData] = useState<ReportsPayload | null>(null);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [wardId, setWardId] = useState('ALL');
  const [emailTarget, setEmailTarget] = useState<{ key: string; name: string } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/v1/reports', { cache: 'no-store' });
    if (res.ok) setData(await res.json());
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (!data) return <div className="h-48 bg-surface border border-line rounded-l animate-pulse" />;

  const month = date.slice(0, 7);

  return (
    <div>
      <h1 className="text-[28px] font-bold mb-1">Reports</h1>
      <p className="text-muted mb-5">Every circular report can be viewed, printed, downloaded (PDF / Excel / CSV), or emailed.</p>

      <div className="flex flex-wrap gap-4 mb-5">
        <div className="flex flex-col gap-1">
          <label htmlFor="rep-date" className="font-bold text-[14px]">
            Date
          </label>
          <input
            id="rep-date"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="rep-ward" className="font-bold text-[14px]">
            Ward
          </label>
          <select
            id="rep-ward"
            value={wardId}
            onChange={(e) => setWardId(e.target.value)}
            className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
          >
            <option value="ALL">All wards</option>
            {data.wards.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="bg-surface border border-line rounded-l overflow-hidden divide-y divide-line">
        {data.catalog.map((r) => {
          const qs = `date=${date}&month=${month}&wardId=${wardId}`;
          return (
            <div key={r.key} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
              <div className="flex-1 min-w-[220px]">
                <strong className="block">{r.name}</strong>
                <span className="text-[14px] text-muted">
                  {r.formNo} · {r.description}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <a
                  href={`/api/v1/reports/${r.key}?${qs}&format=pdf`}
                  target="_blank"
                  rel="noreferrer"
                  className="min-h-[36px] px-3 inline-flex items-center rounded-m border border-line bg-surface hover:bg-sunken font-bold text-[14px]"
                >
                  PDF
                </a>
                <a
                  href={`/api/v1/reports/${r.key}?${qs}&format=xlsx`}
                  className="min-h-[36px] px-3 inline-flex items-center rounded-m border border-line bg-surface hover:bg-sunken font-bold text-[14px]"
                >
                  Excel
                </a>
                <a
                  href={`/api/v1/reports/${r.key}?${qs}&format=csv`}
                  className="min-h-[36px] px-3 inline-flex items-center rounded-m border border-line bg-surface hover:bg-sunken font-bold text-[14px]"
                >
                  CSV
                </a>
                <button
                  type="button"
                  onClick={() => setEmailTarget({ key: r.key, name: r.name })}
                  className="min-h-[36px] px-3.5 rounded-m bg-primary text-primary-ink font-bold text-[14px]"
                >
                  Email
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <h2 className="text-[20px] font-bold mt-8 mb-3">Scheduled emails</h2>
      <div className="bg-surface border border-line rounded-l overflow-hidden divide-y divide-line">
        {data.schedules.map((s) => (
          <div key={s.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
            <div>
              <strong className="block">{s.label}</strong>
              <span className="text-[14px] text-muted">
                {s.frequency} at {s.time} · {s.format.toUpperCase()}
              </span>
            </div>
            <span className="text-[13px] font-bold px-2.5 py-0.5 rounded-full bg-ok-soft text-ok">
              {s.active ? 'On' : 'Paused'}
            </span>
          </div>
        ))}
      </div>

      <h2 className="text-[20px] font-bold mt-8 mb-3">Email log</h2>
      <div className="bg-surface border border-line rounded-l overflow-hidden divide-y divide-line">
        {data.emailLog.length === 0 ? (
          <div className="p-5 text-muted text-[15px]">No emails sent yet.</div>
        ) : (
          data.emailLog.map((e) => (
            <div key={e.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
              <div className="flex-1 min-w-[240px]">
                <strong className="block">{e.subject}</strong>
                <span className="text-[14px] text-muted">
                  {e.emailCode} · {e.refNo} · To: {e.to.join(', ')} ·{' '}
                  {new Date(e.createdAt).toLocaleString('en-LK')}
                </span>
              </div>
              <span
                className={`text-[13px] font-bold px-2.5 py-0.5 rounded-full ${
                  e.status === 'SENT'
                    ? 'bg-ok-soft text-ok'
                    : e.status === 'FAILED'
                      ? 'bg-alert-soft text-alert'
                      : 'bg-sunken text-muted'
                }`}
              >
                {e.status === 'SENT' ? 'Sent' : e.status === 'FAILED' ? 'Failed' : 'Queued'}
              </span>
            </div>
          ))
        )}
      </div>

      {emailTarget && (
        <EmailReportModal
          reportKey={emailTarget.key}
          reportName={emailTarget.name}
          date={date}
          wardId={wardId}
          contacts={data.contacts}
          contactGroups={data.contactGroups}
          onClose={() => setEmailTarget(null)}
          onSent={(m) => {
            toast(m);
            load();
          }}
          onError={(m) => toast(m, 'error')}
        />
      )}
    </div>
  );
}
