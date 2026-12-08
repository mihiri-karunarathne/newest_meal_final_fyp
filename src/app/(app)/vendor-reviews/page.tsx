'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { Star } from 'lucide-react';
import { useApp } from '@/components/AppShell';

interface ActiveSupplierOption {
  agreementId: string;
  supplierId: string;
  supplierName: string;
  reference: string;
  typeLabel: string;
}

interface OrderOption {
  id: string;
  docNo: string;
  dietDate: string;
  status: string;
}

interface ReceiptOption {
  id: string;
  label: string;
}

interface MyReviewRow {
  id: string;
  supplierName: string;
  agreementReference: string;
  type: 'REVIEW' | 'COMPLAINT';
  rating: number | null;
  reason: string | null;
  reasonLabel: string | null;
  reasonOther: string | null;
  relatedDate: string | null;
  orderDocNo: string | null;
  comment: string | null;
  status: 'OPEN' | 'RESOLVED' | null;
  resolvedByName: string | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
  createdAt: string;
}

const COMPLAINT_CHIPS = [
  { value: 'LATE_DELIVERY', label: 'Late delivery' },
  { value: 'SHORT_QUANTITY', label: 'Short quantity' },
  { value: 'POOR_QUALITY', label: 'Poor quality' },
  { value: 'WRONG_ITEM', label: 'Wrong item' },
  { value: 'HYGIENE', label: 'Hygiene' },
  { value: 'OTHER', label: 'Other' },
];

export default function VendorReviewsPage() {
  const { user, toast } = useApp();
  const canWrite =
    user.roles.includes('CLERK') ||
    user.roles.includes('RECEIVING') ||
    user.roles.includes('APPROVER');

  const [suppliers, setSuppliers] = useState<ActiveSupplierOption[]>([]);
  const [orders, setOrders] = useState<OrderOption[]>([]);
  const [receipts, setReceipts] = useState<ReceiptOption[]>([]);
  const [myReviews, setMyReviews] = useState<MyReviewRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Form state
  const [agreementId, setAgreementId] = useState('');
  const [type, setType] = useState<'REVIEW' | 'COMPLAINT'>('REVIEW');
  const [rating, setRating] = useState<number>(0);
  const [reason, setReason] = useState<string>('');
  const [reasonOther, setReasonOther] = useState<string>('');
  const [relatedDate, setRelatedDate] = useState<string>('');
  const [orderId, setOrderId] = useState<string>('');
  const [receiptId, setReceiptId] = useState<string>('');
  const [comment, setComment] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    if (!canWrite) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/vendor-reviews', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error?.message || 'Could not load vendor reviews.');
        return;
      }
      setSuppliers(data.activeSuppliers || []);
      setOrders(data.recentOrders || []);
      setReceipts(data.recentReceipts || []);
      setMyReviews(data.myReviews || []);
    } catch {
      setError('Could not reach the server. Try again.');
    } finally {
      setLoading(false);
    }
  }, [canWrite]);

  useEffect(() => {
    load();
  }, [load]);

  if (!canWrite) {
    return (
      <div className="bg-alert-soft border border-alert rounded-l p-6 space-y-2">
        <h1 className="text-[24px] font-bold text-alert m-0">Access denied</h1>
        <p className="m-0 text-[16px]">
          Vendor reviews are only available to the Diet Clerk, Receiving Officer / Kitchen, and Approving Officer.
        </p>
      </div>
    );
  }

  const isOtherMissing = type === 'COMPLAINT' && reason === 'OTHER' && reasonOther.trim().length < 3;
  const canSubmit =
    Boolean(agreementId) &&
    !submitting &&
    (type === 'REVIEW'
      ? rating >= 1 && rating <= 5
      : Boolean(reason) && !isOtherMissing && comment.trim().length >= 3);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/vendor-reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agreementId,
          type,
          rating: rating > 0 ? rating : null,
          reason: type === 'COMPLAINT' ? reason : null,
          reasonOther: type === 'COMPLAINT' && reason === 'OTHER' ? reasonOther.trim() : null,
          relatedDate: relatedDate || null,
          orderId: orderId || null,
          receiptId: receiptId || null,
          comment: comment.trim() || null,
        }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(out?.error?.message || 'Could not submit.', 'error');
        return;
      }
      toast(
        out.message ||
          (type === 'COMPLAINT' ? 'Complaint sent to the Hospital Administrator.' : 'Review saved.'),
      );
      setRating(0);
      setReason('');
      setReasonOther('');
      setRelatedDate('');
      setOrderId('');
      setReceiptId('');
      setComment('');
      await load();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-[28px] font-bold mb-1">Vendor reviews</h1>
        <p className="text-muted m-0">
          Review a supplier or raise a complaint at any time. Complaints go to the Hospital Administrator.
        </p>
      </div>

      {loading ? (
        <div className="h-64 bg-surface border border-line rounded-l animate-pulse" />
      ) : error ? (
        <div role="alert" className="bg-alert-soft border border-alert rounded-l p-5 flex items-center justify-between gap-4">
          <span className="font-bold text-alert">{error}</span>
          <button
            type="button"
            onClick={load}
            className="min-h-[40px] px-4 rounded-m bg-primary text-primary-ink font-bold"
          >
            Retry
          </button>
        </div>
      ) : (
        <>
          <form onSubmit={handleSubmit} className="bg-surface border border-line rounded-l p-6 space-y-5">
            <h2 className="text-[20px] font-bold m-0">Add review or complaint</h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="vr-supplier" className="font-bold text-[15px]">
                  Supplier (active agreement)
                </label>
                <select
                  id="vr-supplier"
                  value={agreementId}
                  onChange={(e) => setAgreementId(e.target.value)}
                  required
                  className="min-h-[44px] px-3 rounded-s border border-line bg-surface text-text"
                >
                  <option value="">Choose supplier…</option>
                  {suppliers.map((s) => (
                    <option key={s.agreementId} value={s.agreementId}>
                      {s.supplierName} — {s.reference} ({s.typeLabel})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="font-bold text-[15px]">Type</span>
                <div className="inline-flex rounded-m border border-line overflow-hidden w-fit" role="group" aria-label="Type">
                  <button
                    type="button"
                    aria-pressed={type === 'REVIEW'}
                    onClick={() => setType('REVIEW')}
                    className={`min-h-[44px] px-5 text-[15px] ${
                      type === 'REVIEW' ? 'bg-primary text-primary-ink font-bold' : 'bg-surface hover:bg-sunken'
                    }`}
                  >
                    Review
                  </button>
                  <button
                    type="button"
                    aria-pressed={type === 'COMPLAINT'}
                    onClick={() => setType('COMPLAINT')}
                    className={`min-h-[44px] px-5 text-[15px] ${
                      type === 'COMPLAINT' ? 'bg-alert text-white font-bold' : 'bg-surface hover:bg-sunken'
                    }`}
                  >
                    Complaint
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="font-bold text-[15px]">
                Rating {type === 'REVIEW' ? '(required, 1–5 stars)' : '(optional)'}
              </span>
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    aria-label={`${star} star${star > 1 ? 's' : ''}`}
                    aria-pressed={rating === star}
                    onClick={() => setRating(rating === star && type === 'COMPLAINT' ? 0 : star)}
                    className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-s border transition-colors ${
                      star <= rating
                        ? 'bg-turmeric-soft border-turmeric text-[#9A6B00]'
                        : 'bg-surface border-line text-muted hover:bg-sunken'
                    }`}
                  >
                    <Star className={`w-5 h-5 ${star <= rating ? 'fill-current' : ''}`} />
                  </button>
                ))}
                {rating > 0 && <span className="text-[14px] text-muted ml-2 font-bold">{rating} / 5</span>}
              </div>
            </div>

            {type === 'COMPLAINT' && (
              <div className="space-y-3">
                <span className="font-bold text-[15px] block">Complaint reason (required)</span>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Complaint reason">
                  {COMPLAINT_CHIPS.map((c) => {
                    const active = reason === c.value;
                    return (
                      <button
                        key={c.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setReason(c.value)}
                        className={`min-h-[40px] px-4 rounded-full text-[14px] border transition-colors ${
                          active
                            ? 'bg-alert-soft border-alert text-alert font-bold'
                            : 'bg-surface border-line hover:bg-sunken'
                        }`}
                      >
                        {c.label}
                      </button>
                    );
                  })}
                </div>

                {reason === 'OTHER' && (
                  <div className="flex flex-col gap-1.5 pt-1">
                    <label htmlFor="vr-reason-other" className="font-bold text-[15px] flex items-center gap-2">
                      <span>Please specify</span>
                      <span className="inline-block text-[12px] font-bold px-2 py-0.5 rounded-full bg-alert-soft text-alert">
                        Required
                      </span>
                    </label>
                    <input
                      id="vr-reason-other"
                      type="text"
                      value={reasonOther}
                      onChange={(e) => setReasonOther(e.target.value)}
                      placeholder="Describe the complaint reason (at least 3 characters)"
                      className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
                    />
                    {isOtherMissing && (
                      <span className="text-[14px] text-alert font-bold">
                        You chose Other. Please say what it is.
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="vr-date" className="font-bold text-[14px]">
                  Related date (optional)
                </label>
                <input
                  id="vr-date"
                  type="date"
                  value={relatedDate}
                  onChange={(e) => setRelatedDate(e.target.value)}
                  className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="vr-order" className="font-bold text-[14px]">
                  Related order (optional)
                </label>
                <select
                  id="vr-order"
                  value={orderId}
                  onChange={(e) => setOrderId(e.target.value)}
                  className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
                >
                  <option value="">None</option>
                  {orders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.docNo} ({o.dietDate})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="vr-receipt" className="font-bold text-[14px]">
                  Related delivery / receipt (optional)
                </label>
                <select
                  id="vr-receipt"
                  value={receiptId}
                  onChange={(e) => setReceiptId(e.target.value)}
                  className="min-h-[44px] px-3 rounded-s border border-line bg-surface"
                >
                  <option value="">None</option>
                  {receipts.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="vr-comment" className="font-bold text-[15px]">
                Comment {type === 'COMPLAINT' ? '(required)' : '(optional)'}
              </label>
              <textarea
                id="vr-comment"
                rows={3}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder={
                  type === 'COMPLAINT'
                    ? 'State what happened, quantities affected, and delivery details…'
                    : 'Optional notes on delivery timing, quality, or service…'
                }
                className="px-3 py-2.5 rounded-s border border-line bg-surface"
              />
            </div>

            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={!canSubmit}
                className={`min-h-[44px] px-6 rounded-m font-bold text-[15px] disabled:opacity-45 disabled:cursor-not-allowed ${
                  type === 'COMPLAINT' ? 'bg-alert text-white' : 'bg-primary text-primary-ink'
                }`}
              >
                {submitting
                  ? 'Saving…'
                  : type === 'COMPLAINT'
                    ? 'Submit complaint'
                    : 'Submit review'}
              </button>
            </div>
          </form>

          <section className="space-y-3">
            <h2 className="text-[20px] font-bold m-0">My reviews</h2>
            <p className="text-muted text-[14px] m-0">
              Your submitted reviews and complaints (read-only). Only the Hospital Administrator can resolve complaints.
            </p>
            <div className="bg-surface border border-line rounded-l overflow-hidden divide-y divide-line">
              {myReviews.length === 0 ? (
                <div className="p-5 text-muted">You have not submitted any reviews or complaints yet.</div>
              ) : (
                myReviews.map((rv) => (
                  <div key={rv.id} className="p-4 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong>{rv.supplierName}</strong>
                      <span className="text-[13px] text-muted">({rv.agreementReference})</span>
                      <span
                        className={`text-[12px] font-bold px-2.5 py-0.5 rounded-full ${
                          rv.type === 'COMPLAINT'
                            ? 'bg-alert-soft text-alert'
                            : 'bg-primary-soft text-primary'
                        }`}
                      >
                        {rv.type === 'COMPLAINT' ? 'Complaint' : 'Review'}
                      </span>
                      {rv.rating !== null && (
                        <span className="text-[13px] font-bold text-[#7A5600] dark:text-turmeric">
                          {'★'.repeat(rv.rating)}{'☆'.repeat(5 - rv.rating)} ({rv.rating}/5)
                        </span>
                      )}
                      {rv.status && (
                        <span
                          className={`text-[12px] font-bold px-2.5 py-0.5 rounded-full ${
                            rv.status === 'RESOLVED'
                              ? 'bg-ok-soft text-ok'
                              : 'bg-turmeric-soft text-[#7A5600] dark:text-turmeric'
                          }`}
                        >
                          {rv.status === 'RESOLVED' ? 'Resolved' : 'Open'}
                        </span>
                      )}
                      <span className="text-[13px] text-muted ml-auto tabular-nums">
                        {new Date(rv.createdAt).toLocaleString('en-GB', { timeZone: 'Asia/Colombo' })}
                      </span>
                    </div>
                    {rv.reasonLabel && (
                      <div className="text-[14px] font-medium">
                        Reason: {rv.reason === 'OTHER' ? `Other: ${rv.reasonOther}` : rv.reasonLabel}
                        {rv.relatedDate ? ` · Delivery date ${rv.relatedDate}` : ''}
                        {rv.orderDocNo ? ` · Order ${rv.orderDocNo}` : ''}
                      </div>
                    )}
                    {rv.comment && <p className="m-0 text-[15px]">{rv.comment}</p>}
                    {rv.status === 'RESOLVED' && rv.resolutionNote && (
                      <div className="mt-2 p-3 rounded-m bg-ok-soft text-[14px]">
                        <strong className="text-ok">Resolved by {rv.resolvedByName || 'Hospital Administrator'}:</strong>{' '}
                        {rv.resolutionNote}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
