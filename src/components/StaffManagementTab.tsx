'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useApp } from '@/components/AppShell';
import { ChoiceWithOther } from '@/components/ChoiceWithOther';
import { formatRoleLabel } from '@/lib/role-labels';

interface WardOpt {
  id: string;
  code: string;
  name: string;
}

interface StaffUserRow {
  id: string;
  username: string;
  fullName: string;
  designation: string;
  rawDesignation: string;
  email: string | null;
  phone: string | null;
  active: boolean;
  mustChangePassword: boolean;
  accountEmailFailed: boolean;
  failedLoginCount: number;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  deactivatedAt: string | null;
  deactivationReason: string | null;
  status: 'ACTIVE' | 'WAITING_FIRST_LOGIN' | 'LOCKED' | 'DEACTIVATED';
  statusLabel: string;
  roles: string[];
  wards: WardOpt[];
}

const ALL_DESIGNATIONS = [
  { code: 'MO', label: 'Medical Officer' },
  { code: 'NUTRITION_MO', label: 'Nutrition Clinical Officer' },
  { code: 'NO', label: 'Nursing Officer' },
  { code: 'CLERK', label: 'Diet Clerk' },
  { code: 'APPROVER', label: 'Approving Officer' },
  { code: 'RECEIVING', label: 'Receiving Officer / Kitchen' },
  { code: 'ADMIN', label: 'Hospital Administrator' },
  { code: 'MGMT', label: 'Management' },
  { code: 'OVERSEER', label: 'Overseer' },
];

const DEACTIVATE_REASON_OPTIONS = [
  { value: 'Transferred to another hospital', label: 'Transferred to another hospital' },
  { value: 'Retired or resigned', label: 'Retired or resigned' },
  { value: 'Long leave', label: 'Long leave' },
  { value: 'Role or post changed', label: 'Role or post changed' },
];

function suggestUsername(fullName: string): string {
  const cleaned = fullName
    .toLowerCase()
    .replace(/\b(dr|mr|mrs|ms|prof|no|n\.o)\b\.?/g, ' ')
    .replace(/[^a-z0-9\s]+/g, ' ')
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0]!.slice(0, 30);
  const first = parts[0]![0] ?? '';
  const last = parts[parts.length - 1]!;
  return `${first}.${last}`.replace(/[^a-z0-9.]/g, '').slice(0, 30);
}

function fmtDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const parts = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Colombo',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`;
}

function statusPillClass(st: StaffUserRow['status']): string {
  if (st === 'ACTIVE') return 'bg-ok-soft text-ok';
  if (st === 'WAITING_FIRST_LOGIN') return 'bg-turmeric-soft text-[#7A5600] dark:text-turmeric';
  if (st === 'LOCKED') return 'bg-alert-soft text-alert';
  return 'bg-sunken text-muted';
}

export function StaffManagementTab({ onChanged }: { onChanged?: () => void }) {
  const { user: currentUser, toast } = useApp();
  const isAdmin = currentUser.roles.includes('ADMIN');

  const [users, setUsers] = useState<StaffUserRow[]>([]);
  const [wards, setWards] = useState<WardOpt[]>([]);
  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [wardFilter, setWardFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Add / Edit modal state
  const [formMode, setFormMode] = useState<'add' | 'edit' | null>(null);
  const [editTarget, setEditTarget] = useState<StaffUserRow | null>(null);
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameTouched, setUsernameTouched] = useState(false);
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [roles, setRoles] = useState<string[]>([]);
  const [wardIds, setWardIds] = useState<string[]>([]);
  const [wardSearch, setWardSearch] = useState('');
  const [formErr, setFormErr] = useState<string | null>(null);

  // Deactivate modal state
  const [deactTarget, setDeactTarget] = useState<StaffUserRow | null>(null);
  const [deactReason, setDeactReason] = useState('');
  const [deactOther, setDeactOther] = useState('');
  const [deactOtherErr, setDeactOtherErr] = useState(false);

  // Reset password confirm modal state
  const [resetTarget, setResetTarget] = useState<StaffUserRow | null>(null);

  const load = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (q.trim()) qs.set('q', q.trim());
      if (roleFilter) qs.set('role', roleFilter);
      if (statusFilter) qs.set('status', statusFilter);
      const res = await fetch(`/api/v1/users?${qs.toString()}`, { cache: 'no-store' });
      if (res.ok) {
        const d = await res.json();
        setUsers(d.users || []);
        setWards(d.wards || []);
      }
    } finally {
      setLoading(false);
    }
  }, [isAdmin, q, roleFilter, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  if (!isAdmin) {
    return (
      <div className="bg-surface border border-line rounded-l p-5 text-muted">
        Only the Hospital Administrator can manage staff accounts.
      </div>
    );
  }

  const openAdd = () => {
    setFormMode('add');
    setEditTarget(null);
    setFullName('');
    setUsername('');
    setUsernameTouched(false);
    setEmail('');
    setPhone('');
    setRoles([]);
    setWardIds([]);
    setWardSearch('');
    setFormErr(null);
  };

  const openEdit = (u: StaffUserRow) => {
    setFormMode('edit');
    setEditTarget(u);
    setFullName(u.fullName);
    setUsername(u.username);
    setUsernameTouched(true);
    setEmail(u.email || '');
    setPhone(u.phone || '');
    setRoles([...u.roles]);
    setWardIds(u.wards.map((w) => w.id));
    setWardSearch('');
    setFormErr(null);
  };

  const toggleRole = (code: string) => {
    setRoles((prev) => (prev.includes(code) ? prev.filter((r) => r !== code) : [...prev, code]));
  };

  const toggleWard = (id: string) => {
    setWardIds((prev) => (prev.includes(id) ? prev.filter((w) => w !== id) : [...prev, id]));
  };

  const needsWards =
    roles.includes('MO') || roles.includes('NO') || roles.includes('NUTRITION_MO');
  const filteredWards = wardSearch.trim()
    ? wards.filter((w) =>
        `${w.code} ${w.name}`.toLowerCase().includes(wardSearch.trim().toLowerCase()),
      )
    : wards;

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(null);

    if (roles.length === 0) {
      setFormErr('Select at least one designation.');
      return;
    }
    if (needsWards && wardIds.length === 0) {
      setFormErr('Select at least one ward for a Medical Officer, Nutrition Clinical Officer, or Nursing Officer.');
      return;
    }

    setBusy(true);
    try {
      const derivedDesignation = roles.map((r) => formatRoleLabel(r)).join(', ');
      const payload = {
        fullName: fullName.trim(),
        designation: derivedDesignation,
        ...(formMode === 'add' ? { username: username.trim().toLowerCase() } : {}),
        email: email.trim().toLowerCase(),
        phone: phone.trim() || null,
        roles,
        wardIds: needsWards ? wardIds : [],
      };
      const url = formMode === 'add' ? '/api/v1/users' : `/api/v1/users/${editTarget!.id}`;
      const method = formMode === 'add' ? 'POST' : 'PATCH';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormErr(d.error?.message || 'Could not save staff account.');
        return;
      }
      if (formMode === 'add') {
        toast(d.message || `Account created. Sign-in details were emailed to ${email.trim()}.`, d.emailSent === false ? 'error' : 'default');
      } else {
        toast(`Updated ${fullName.trim()}`);
      }
      setFormMode(null);
      await load();
      onChanged?.();
    } finally {
      setBusy(false);
    }
  };

  const runAction = async (
    target: StaffUserRow,
    body: Record<string, unknown>,
    successFallback: string,
  ) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/users/${target.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(d.error?.message || 'Action failed.', 'error');
        return false;
      }
      toast(d.message || successFallback, d.emailSent === false ? 'error' : 'default');
      await load();
      onChanged?.();
      return true;
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeactivate = async () => {
    if (!deactTarget) return;
    if (!deactReason) {
      toast('Choose a reason for deactivating this account', 'error');
      return;
    }
    if (deactReason === 'OTHER' && deactOther.trim().length < 3) {
      setDeactOtherErr(true);
      toast('You chose Other. Please say what it is.', 'error');
      return;
    }
    const ok = await runAction(
      deactTarget,
      { action: 'deactivate', reason: deactReason, reasonOther: deactReason === 'OTHER' ? deactOther.trim() : null },
      'Account deactivated.',
    );
    if (ok) {
      setDeactTarget(null);
      setDeactReason('');
      setDeactOther('');
      setDeactOtherErr(false);
    }
  };

  const handleConfirmReset = async () => {
    if (!resetTarget) return;
    const ok = await runAction(resetTarget, { action: 'reset_password' }, 'Password reset.');
    if (ok) setResetTarget(null);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 bg-surface border border-line rounded-l p-4">
        <div className="flex flex-wrap items-end gap-3 flex-1">
          <div className="flex flex-col gap-1 min-w-[200px] flex-1 max-w-[300px]">
            <label htmlFor="staff-search" className="font-bold text-[13px] text-muted">
              Search staff
            </label>
            <input
              id="staff-search"
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Name, username, email…"
              className="min-h-[40px] px-3 rounded-s border border-line bg-surface text-[14px]"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="staff-role" className="font-bold text-[13px] text-muted">
              Designation
            </label>
            <select
              id="staff-role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="min-h-[40px] px-3 rounded-s border border-line bg-surface text-[14px]"
            >
              <option value="">All designations</option>
              {ALL_DESIGNATIONS.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="staff-ward" className="font-bold text-[13px] text-muted">
              Ward ({wards.length})
            </label>
            <select
              id="staff-ward"
              value={wardFilter}
              onChange={(e) => setWardFilter(e.target.value)}
              className="min-h-[40px] px-3 rounded-s border border-line bg-surface text-[14px]"
            >
              <option value="">All wards ({wards.length})</option>
              {wards.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code} — {w.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="staff-status" className="font-bold text-[13px] text-muted">
              Status
            </label>
            <select
              id="staff-status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="min-h-[40px] px-3 rounded-s border border-line bg-surface text-[14px]"
            >
              <option value="">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="WAITING_FIRST_LOGIN">Waiting for first sign-in</option>
              <option value="LOCKED">Locked</option>
              <option value="DEACTIVATED">Deactivated</option>
            </select>
          </div>
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="min-h-[42px] px-4 rounded-m bg-primary text-primary-ink font-bold text-[15px]"
        >
          + Add user
        </button>
      </div>

      {loading ? (
        <div className="h-44 bg-surface border border-line rounded-l animate-pulse" />
      ) : users.length === 0 ? (
        <div className="bg-surface border border-line rounded-l p-5 text-muted">
          No staff accounts match the current filter.
        </div>
      ) : (
        <div className="overflow-x-auto border border-line rounded-l bg-surface">
          <table className="w-full border-collapse text-[14px]">
            <thead>
              <tr className="bg-sunken text-muted text-[13px] text-left">
                <th className="py-2.5 px-3">Name</th>
                <th className="py-2.5 px-3">Username</th>
                <th className="py-2.5 px-3">Email</th>
                <th className="py-2.5 px-3">Designation, Wards</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Last sign-in</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {users
                .filter((u) => !wardFilter || u.wards.some((w) => w.id === wardFilter))
                .map((u) => {
                const showWardList =
                  u.roles.includes('MO') || u.roles.includes('NO') || u.roles.includes('NUTRITION_MO');
                const designationLabel =
                  u.roles.length > 0 ? u.roles.map((r) => formatRoleLabel(r)).join(', ') : u.designation;
                return (
                  <tr key={u.id} className="border-t border-line align-top">
                    <td className="py-3 px-3">
                      <strong className="block text-[15px]">{u.fullName}</strong>
                    </td>
                    <td className="py-3 px-3 font-mono text-[13px]">{u.username}</td>
                    <td className="py-3 px-3 text-muted">{u.email || '—'}</td>
                    <td className="py-3 px-3">
                      <div>{designationLabel}</div>
                      {showWardList && u.wards.length > 0 && (
                        <div className="text-[12px] text-muted mt-0.5">
                          Wards: {u.wards.map((w) => w.name).join(', ')}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`inline-block text-[12px] font-bold px-2.5 py-0.5 rounded-full whitespace-nowrap ${statusPillClass(u.status)}`}
                      >
                        {u.statusLabel}
                      </span>
                      {u.accountEmailFailed && (
                        <div className="mt-1">
                          <span className="inline-block text-[12px] font-bold px-2 py-0.5 rounded-full bg-alert-soft text-alert">
                            Email not sent — Resend
                          </span>
                        </div>
                      )}
                      {!u.active && u.deactivationReason && (
                        <div className="text-[12px] text-muted mt-0.5">{u.deactivationReason}</div>
                      )}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap tabular-nums text-muted">
                      {fmtDateTime(u.lastLoginAt)}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => openEdit(u)}
                          className="min-h-[34px] px-2.5 rounded-s border border-line bg-surface hover:bg-sunken font-bold text-[13px]"
                        >
                          Edit
                        </button>
                        {u.active && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setResetTarget(u)}
                            className="min-h-[34px] px-2.5 rounded-s border border-line bg-surface hover:bg-sunken font-bold text-[13px]"
                          >
                            Reset password
                          </button>
                        )}
                        {u.status === 'LOCKED' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => runAction(u, { action: 'unlock' }, `${u.fullName} unlocked.`)}
                            className="min-h-[34px] px-2.5 rounded-s bg-primary text-primary-ink font-bold text-[13px]"
                          >
                            Unlock
                          </button>
                        )}
                        {(u.status === 'WAITING_FIRST_LOGIN' || u.accountEmailFailed) && u.active && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(u, { action: 'resend_email' }, `Account email resent to ${u.email}.`)
                            }
                            className="min-h-[34px] px-2.5 rounded-s border border-primary text-primary bg-surface hover:bg-primary-soft font-bold text-[13px]"
                          >
                            Resend email
                          </button>
                        )}
                        {u.active ? (
                          <button
                            type="button"
                            disabled={busy || u.id === currentUser.id}
                            title={u.id === currentUser.id ? 'You cannot deactivate your own account' : undefined}
                            onClick={() => {
                              setDeactTarget(u);
                              setDeactReason('');
                              setDeactOther('');
                              setDeactOtherErr(false);
                            }}
                            className="min-h-[34px] px-2.5 rounded-s border border-alert text-alert bg-surface hover:bg-alert-soft font-bold text-[13px] disabled:opacity-40"
                          >
                            Deactivate
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => runAction(u, { action: 'reactivate' }, `${u.fullName} reactivated.`)}
                            className="min-h-[34px] px-2.5 rounded-s border border-ok text-ok bg-surface hover:bg-ok-soft font-bold text-[13px]"
                          >
                            Reactivate
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Add / Edit User Modal */}
      {formMode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A1411]/50"
          onClick={() => setFormMode(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={formMode === 'add' ? 'Add user' : 'Edit user'}
            className="w-full max-w-[600px] max-h-[90vh] bg-surface rounded-l border border-line shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="px-6 pt-5 pb-3 border-b border-line">
              <h2 className="text-[20px] font-bold m-0">
                {formMode === 'add' ? 'Add staff user' : `Edit ${editTarget?.fullName}`}
              </h2>
              <p className="text-[14px] text-muted m-0 mt-1">
                {formMode === 'add'
                  ? 'A temporary password will be emailed directly to the user. You will not see it.'
                  : 'Changes to designation and wards apply on the user’s next request.'}
              </p>
            </header>

            <form onSubmit={handleSaveUser} className="p-6 overflow-y-auto space-y-4">
              {formErr && (
                <div role="alert" className="p-3 rounded-m bg-alert-soft border border-alert text-alert text-[14px] font-bold">
                  {formErr}
                </div>
              )}

              <div className="flex flex-col gap-1">
                <label htmlFor="u-fullname" className="font-bold text-[14px]">
                  Full name
                </label>
                <input
                  id="u-fullname"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    if (formMode === 'add' && !usernameTouched) {
                      setUsername(suggestUsername(e.target.value));
                    }
                  }}
                  placeholder="e.g. Dr. N. Perera"
                  className="min-h-[42px] px-3 rounded-s border border-line bg-surface"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="u-username" className="font-bold text-[14px]">
                  Username
                </label>
                <input
                  id="u-username"
                  type="text"
                  required
                  readOnly={formMode === 'edit'}
                  disabled={formMode === 'edit'}
                  value={username}
                  onChange={(e) => {
                    setUsernameTouched(true);
                    setUsername(e.target.value.toLowerCase());
                  }}
                  placeholder="e.g. n.perera"
                  className="min-h-[42px] px-3 rounded-s border border-line bg-surface font-mono disabled:bg-sunken disabled:text-muted"
                />
                <span className="text-[12px] text-muted">
                  {formMode === 'edit'
                    ? 'Username cannot be changed.'
                    : 'Lowercase letters, numbers, and dots (3–30 chars). Cannot be changed after saving.'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1">
                  <label htmlFor="u-email" className="font-bold text-[14px]">
                    Email
                  </label>
                  <input
                    id="u-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="n.perera@hospital.local"
                    className="min-h-[42px] px-3 rounded-s border border-line bg-surface"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="u-phone" className="font-bold text-[14px]">
                    Phone (optional)
                  </label>
                  <input
                    id="u-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="0771234567"
                    className="min-h-[42px] px-3 rounded-s border border-line bg-surface"
                  />
                </div>
              </div>

              <div>
                <span className="block font-bold text-[14px] mb-1.5">Designation</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {ALL_DESIGNATIONS.map((r) => (
                    <label
                      key={r.code}
                      className="flex items-center gap-2 p-2.5 rounded-s border border-line bg-bg cursor-pointer text-[14px]"
                    >
                      <input
                        type="checkbox"
                        checked={roles.includes(r.code)}
                        onChange={() => toggleRole(r.code)}
                      />
                      <span>{r.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {needsWards && (
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="font-bold text-[14px]">
                      Assigned wards (required for MO / Nutrition MO / NO)
                    </span>
                    <div className="flex items-center gap-2 text-[12px]">
                      <span className="text-muted">
                        {wardIds.length} of {wards.length} selected
                      </span>
                      {wardIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setWardIds([])}
                          className="text-primary underline font-bold"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                  {wards.length > 8 && (
                    <input
                      type="search"
                      value={wardSearch}
                      onChange={(e) => setWardSearch(e.target.value)}
                      placeholder="Filter wards… e.g. Ward 12"
                      aria-label="Filter wards"
                      className="w-full min-h-[38px] px-3 mb-2 rounded-s border border-line bg-surface text-[14px]"
                    />
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[220px] overflow-y-auto p-2 rounded-s border border-line bg-sunken/30">
                    {filteredWards.map((w) => (
                      <label
                        key={w.id}
                        className="flex items-center gap-2 p-2 rounded-s border border-line bg-bg cursor-pointer text-[14px]"
                      >
                        <input
                          type="checkbox"
                          checked={wardIds.includes(w.id)}
                          onChange={() => toggleWard(w.id)}
                        />
                        <span>{w.name}</span>
                      </label>
                    ))}
                    {filteredWards.length === 0 && (
                      <div className="col-span-full text-[13px] text-muted py-2 px-1">
                        No wards match &ldquo;{wardSearch}&rdquo;.
                      </div>
                    )}
                  </div>
                </div>
              )}

              <footer className="pt-3 border-t border-line flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setFormMode(null)}
                  className="min-h-[42px] px-4 rounded-m border border-line bg-surface font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[42px] px-5 rounded-m bg-primary text-primary-ink font-bold disabled:opacity-50"
                >
                  {busy ? 'Saving…' : formMode === 'add' ? 'Create and email details' : 'Save changes'}
                </button>
              </footer>
            </form>
          </div>
        </div>
      )}

      {/* Deactivate Modal */}
      {deactTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A1411]/50"
          onClick={() => setDeactTarget(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Deactivate user"
            className="w-full max-w-[520px] bg-surface rounded-l border border-line shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="px-6 pt-5 pb-2">
              <h2 className="text-[20px] font-bold m-0">Deactivate {deactTarget.fullName}</h2>
              <p className="text-[14px] text-muted m-0 mt-1">
                Their active sessions will end immediately and they will not be able to sign in. Their name stays in history, reports, and the audit log.
              </p>
            </header>
            <div className="px-6 py-4">
              <ChoiceWithOther
                id="deact-reason"
                label="Reason for deactivation"
                value={deactReason}
                otherText={deactOther}
                onChange={setDeactReason}
                onOtherChange={setDeactOther}
                showError={deactOtherErr}
                placeholder="e.g. Contract ended on 15/07/2026"
                options={DEACTIVATE_REASON_OPTIONS}
              />
            </div>
            <footer className="px-6 py-4 border-t border-line flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeactTarget(null)}
                className="min-h-[42px] px-4 rounded-m border border-line bg-surface font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmDeactivate}
                className="min-h-[42px] px-5 rounded-m bg-alert text-white font-bold disabled:opacity-50"
              >
                Deactivate account
              </button>
            </footer>
          </div>
        </div>
      )}

      {/* Reset Password Confirm Modal */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A1411]/50"
          onClick={() => setResetTarget(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Reset password"
            className="w-full max-w-[500px] bg-surface rounded-l border border-line shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="px-6 pt-5 pb-2">
              <h2 className="text-[20px] font-bold m-0">Reset password for {resetTarget.fullName}</h2>
            </header>
            <div className="px-6 py-3 text-[15px] space-y-2">
              <p className="m-0">
                A new temporary password (valid for 24 hours) will be emailed to{' '}
                <strong>{resetTarget.email || 'their email on file'}</strong>. You will not see it.
              </p>
              <p className="m-0 text-muted text-[14px]">
                Their old password stops working immediately, all active sessions end, any account lock is cleared, and they must set a new password at next sign-in.
              </p>
            </div>
            <footer className="px-6 py-4 border-t border-line flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="min-h-[42px] px-4 rounded-m border border-line bg-surface font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmReset}
                className="min-h-[42px] px-5 rounded-m bg-primary text-primary-ink font-bold disabled:opacity-50"
              >
                Confirm and email temporary password
              </button>
            </footer>
          </div>
        </div>
      )}
    </div>
  );
}
