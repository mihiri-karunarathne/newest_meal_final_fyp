'use client';

import React, { useState } from 'react';

export function EmailReportModal({
  reportKey,
  reportName,
  date,
  wardId,
  contacts,
  contactGroups,
  onClose,
  onSent,
  onError,
}: {
  reportKey: string;
  reportName: string;
  date: string;
  wardId: string;
  contacts: Array<{ id: string; name: string; email: string }>;
  contactGroups: Array<{ id: string; name: string }>;
  onClose: () => void;
  onSent: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [selectedContacts, setSelectedContacts] = useState<string[]>(contacts.slice(0, 1).map((c) => c.id));
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const [extraEmail, setExtraEmail] = useState('');
  const [format, setFormat] = useState<'pdf' | 'xlsx' | 'both'>('pdf');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);

  const toggle = (list: string[], setList: (v: string[]) => void, id: string) => {
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const handleSend = async () => {
    setSending(true);
    try {
      const res = await fetch(`/api/v1/reports/${reportKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date,
          month: date.slice(0, 7),
          wardId,
          format,
          contactIds: selectedContacts,
          groupIds: selectedGroups,
          extraEmail: extraEmail.trim() || undefined,
          note: note.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(data.error?.message || 'Could not send email.');
        return;
      }
      onSent(`Email sent to ${data.recipientCount} recipient${data.recipientCount === 1 ? '' : 's'}.`);
      onClose();
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A1411]/50" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-[680px] bg-surface rounded-l border border-line shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="px-6 pt-5 pb-2">
          <h2 className="text-[20px] font-bold m-0">Email {reportName}</h2>
        </header>

        <div className="px-6 py-4 space-y-4 max-h-[65vh] overflow-y-auto">
          <div>
            <p className="font-bold text-[15px] mb-2">Send to</p>
            <div className="flex flex-wrap gap-2">
              {contactGroups.map((g) => {
                const pressed = selectedGroups.includes(g.id);
                return (
                  <button
                    key={g.id}
                    type="button"
                    aria-pressed={pressed}
                    onClick={() => toggle(selectedGroups, setSelectedGroups, g.id)}
                    className={`px-3 py-1.5 rounded-full text-[14px] border ${
                      pressed ? 'bg-primary-soft border-primary text-primary font-bold' : 'bg-surface border-line'
                    }`}
                  >
                    {g.name}
                  </button>
                );
              })}
              {contacts.map((c) => {
                const pressed = selectedContacts.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={pressed}
                    onClick={() => toggle(selectedContacts, setSelectedContacts, c.id)}
                    className={`px-3 py-1.5 rounded-full text-[14px] border ${
                      pressed ? 'bg-primary-soft border-primary text-primary font-bold' : 'bg-surface border-line'
                    }`}
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="em-other" className="font-bold text-[15px]">
              Other address <span className="font-normal text-muted">(optional)</span>
            </label>
            <input
              id="em-other"
              type="email"
              value={extraEmail}
              onChange={(e) => setExtraEmail(e.target.value)}
              placeholder="name@hospital.local"
              className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
            />
          </div>

          <div>
            <p className="font-bold text-[15px] mb-2">Attach as</p>
            <div className="inline-flex rounded-m border border-line overflow-hidden">
              {(['pdf', 'xlsx', 'both'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={format === f}
                  onClick={() => setFormat(f)}
                  className={`min-h-[44px] px-4 ${
                    format === f ? 'bg-primary text-primary-ink font-bold' : 'bg-surface hover:bg-sunken'
                  }`}
                >
                  {f === 'pdf' ? 'PDF' : f === 'xlsx' ? 'Excel' : 'Both'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="em-note" className="font-bold text-[15px]">
              Note <span className="font-normal text-muted">(optional)</span>
            </label>
            <textarea
              id="em-note"
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Short message for the recipients"
              className="p-3 rounded-s border border-line bg-surface"
            />
          </div>
        </div>

        <footer className="px-6 py-4 border-t border-line flex justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-m border border-line bg-surface hover:bg-sunken font-bold"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={sending}
            onClick={handleSend}
            className="min-h-[44px] px-5 rounded-m bg-primary text-primary-ink font-bold disabled:opacity-50"
          >
            {sending ? 'Sending…' : 'Send email'}
          </button>
        </footer>
      </div>
    </div>
  );
}
