import Decimal from 'decimal.js';
import { AgreementType, Prisma } from '@prisma/client';
import { prisma } from '../db';
import { AppError } from '@/lib/errors';
import { todayColomboDate, formatColomboDateDisplay } from '@/lib/time';
import {
  AGREEMENT_REQUIRED_GROUPS,
  aggregateCommittedSpend,
  agreementCoversItem,
  COMMITTED_ORDER_STATUSES,
} from './item-availability.service';

export const AGREEMENT_TYPE_LABELS: Record<AgreementType, string> = {
  TENDER: 'Tender',
  GOVERNMENT: 'Government supplier (no tender)',
  STANDBY: 'Standby meal vendor',
};

export const COMPLAINT_REASON_LABELS: Record<string, string> = {
  LATE_DELIVERY: 'Late delivery',
  SHORT_QUANTITY: 'Short quantity',
  POOR_QUALITY: 'Poor quality',
  WRONG_ITEM: 'Wrong item',
  HYGIENE: 'Hygiene',
  OTHER: 'Other',
};

export const END_REASON_LABELS: Record<string, string> = {
  POOR_PERFORMANCE: 'Poor performance / repeated shortages',
  MUTUAL_TERMINATION: 'Mutual termination',
  NEW_TENDER_AWARDED: 'New tender awarded early',
  SUPPLIER_WITHDREW: 'Supplier withdrew',
  OTHER: 'Other',
};

export function diffDays(fromDate: string, toDate: string): number {
  const a = new Date(`${fromDate}T00:00:00Z`).getTime();
  const b = new Date(`${toDate}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86400000);
}

export function getAgreementStatus(
  startDate: string,
  endDate: string,
  today: string = todayColomboDate(),
): { status: 'ACTIVE' | 'ENDING_SOON' | 'ENDED' | 'UPCOMING'; daysLeft: number; isEnded: boolean } {
  const daysLeft = diffDays(today, endDate);
  if (endDate < today) {
    return { status: 'ENDED', daysLeft, isEnded: true };
  }
  if (startDate > today) {
    return { status: 'UPCOMING', daysLeft, isEnded: false };
  }
  if (daysLeft <= 60) {
    return { status: 'ENDING_SOON', daysLeft, isEnded: false };
  }
  return { status: 'ACTIVE', daysLeft, isEnded: false };
}

/**
 * Enforces C-4.2 non-overlap rule:
 * - One active supplier per food group (or item) for the same dates
 * - One active standby meal vendor for the same dates
 * Throws 422 AGREEMENT_OVERLAP with a plain-language message naming the group/item.
 */
export async function checkAgreementOverlap(
  tx: Prisma.TransactionClient | typeof prisma,
  params: {
    type: AgreementType;
    startDate: string;
    endDate: string;
    groupNos: string[];
    excludedItemIds?: string[];
    includedItemIds?: string[];
    excludeAgreementId?: string;
  },
): Promise<void> {
  if (params.endDate < params.startDate) {
    throw new AppError('VALIDATION', 'End date must be on or after the start date.', 400, 'endDate');
  }

  if (params.type === AgreementType.STANDBY) {
    const existing = await tx.supplierAgreement.findFirst({
      where: {
        type: AgreementType.STANDBY,
        ...(params.excludeAgreementId ? { id: { not: params.excludeAgreementId } } : {}),
        startDate: { lte: params.endDate },
        endDate: { gte: params.startDate },
      },
      include: { supplier: { select: { name: true } } },
    });
    if (existing) {
      throw new AppError(
        'AGREEMENT_OVERLAP',
        `Another supplier (${existing.supplier.name}) already supplies Standby meals for these dates.`,
        422,
        'startDate',
      );
    }
    return;
  }

  const overlapping = await tx.supplierAgreement.findMany({
    where: {
      type: { in: [AgreementType.TENDER, AgreementType.GOVERNMENT] },
      ...(params.excludeAgreementId ? { id: { not: params.excludeAgreementId } } : {}),
      startDate: { lte: params.endDate },
      endDate: { gte: params.startDate },
    },
    include: {
      supplier: { select: { name: true } },
      scopes: true,
    },
  });

  if (overlapping.length === 0) return;

  const [groups, allItems] = await Promise.all([
    tx.foodGroup.findMany(),
    tx.foodItem.findMany({ where: { active: true }, select: { id: true, name: true, groupNo: true } }),
  ]);
  const groupNameByNo = new Map(groups.map((g) => [g.no, g.name]));
  const excludedSet = new Set(params.excludedItemIds ?? []);
  const includedGroupSet = new Set(params.groupNos);
  const includedItemSet = new Set(params.includedItemIds ?? []);

  // Build candidate scopes
  const candidateScopes = [
    ...params.groupNos.map((g) => ({ groupNo: g, foodItemId: null, excluded: false })),
    ...(params.excludedItemIds ?? []).map((id) => ({ groupNo: null, foodItemId: id, excluded: true })),
    ...(params.includedItemIds ?? []).map((id) => ({ groupNo: null, foodItemId: id, excluded: false })),
  ];

  // Check group-level collisions first for a clean message matching C-4.2
  for (const ag of overlapping) {
    for (const g of includedGroupSet) {
      const otherCoversGroup = ag.scopes.some((s) => !s.excluded && s.groupNo === g && s.foodItemId === null);
      if (otherCoversGroup) {
        const groupLabel = friendlyGroupName(g, groupNameByNo.get(g));
        throw new AppError(
          'AGREEMENT_OVERLAP',
          `Another supplier already supplies ${groupLabel} for these dates.`,
          422,
          'groupNos',
        );
      }
    }

    // Check item-level collisions (when specific items are covered)
    for (const fi of allItems) {
      const candidateCovers =
        (!excludedSet.has(fi.id) && includedGroupSet.has(fi.groupNo)) ||
        includedItemSet.has(fi.id) ||
        agreementCoversItem({ scopes: candidateScopes }, fi);
      if (!candidateCovers) continue;

      if (agreementCoversItem(ag, fi)) {
        const groupLabel = friendlyGroupName(fi.groupNo, groupNameByNo.get(fi.groupNo));
        throw new AppError(
          'AGREEMENT_OVERLAP',
          `Another supplier already supplies ${groupLabel} (${fi.name}) for these dates.`,
          422,
          'groupNos',
        );
      }
    }
  }
}

export function friendlyGroupName(groupNo: string, rawName?: string): string {
  const shortMap: Record<string, string> = {
    '01': 'Vegetables',
    '02': 'Fruits',
    '03': 'Meat & Eggs',
    '04': 'Dry foods',
    '05': 'Bread & bakery',
    '06': 'Milk & dairy',
    '07': 'Fish & Dried fish',
    '08': 'Firewood',
  };
  return shortMap[groupNo] ?? rawName ?? `Group ${groupNo}`;
}

/**
 * Calculates Health 945 Shortage Register deduction (Rs.) for a supplier in a given YYYY-MM month.
 */
export async function calculateMonthlyShortageDeduction(
  supplierId: string,
  billMonth: string,
): Promise<{ autoDeductionRs: number; shortageCount: number }> {
  const entries = await prisma.shortageEntry.findMany({
    where: {
      receiptLine: {
        orderLine: {
          supplierId,
          order: {
            dietDate: { startsWith: billMonth },
            status: { in: COMMITTED_ORDER_STATUSES },
          },
        },
      },
    },
    select: {
      shortQty: true,
      laterSuppliedQty: true,
      receiptLine: {
        select: {
          orderLine: { select: { unitPrice: true } },
        },
      },
    },
  });

  let total = new Decimal(0);
  for (const e of entries) {
    const shortQty = new Decimal(e.shortQty.toString());
    const laterQty = e.laterSuppliedQty ? new Decimal(e.laterSuppliedQty.toString()) : new Decimal(0);
    const netShort = Decimal.max(0, shortQty.minus(laterQty));
    const unitPrice = e.receiptLine.orderLine?.unitPrice
      ? new Decimal(e.receiptLine.orderLine.unitPrice.toString())
      : new Decimal(0);
    total = total.plus(netShort.mul(unitPrice));
  }

  return {
    autoDeductionRs: total.toDecimalPlaces(2).toNumber(),
    shortageCount: entries.length,
  };
}

/**
 * Computes warning badges for a supplier bill (C-6.2 — warnings only, never block).
 */
export function computeBillBadges(params: {
  billMonth: string; // YYYY-MM
  billAmount: number;
  orderedThisMonthRs: number;
  amountPaid: number | null;
  paidDate: string | null;
  enteredAt: Date;
  receivedDate?: string | null; // YYYY-MM-DD (DEF-DR-04; falls back to enteredAt for legacy bills)
  today?: string; // YYYY-MM-DD
}): {
  status: 'BILL_RECEIVED' | 'PAID';
  statusLabel: string;
  badges: Array<{ code: 'PAYMENT_DUE' | 'BILL_LATE' | 'CHECK_AGAINST_ORDERS'; label: string }>;
} {
  const today = params.today || todayColomboDate();
  const isPaid = params.amountPaid !== null && params.amountPaid > 0 && Boolean(params.paidDate);
  const status = isPaid ? 'PAID' : 'BILL_RECEIVED';
  const statusLabel = isPaid ? 'Paid' : 'Bill received';
  const badges: Array<{ code: 'PAYMENT_DUE' | 'BILL_LATE' | 'CHECK_AGAINST_ORDERS'; label: string }> = [];

  // Use bill received date when set, falling back to enteredAt for existing legacy bills (DEF-DR-04)
  const effectiveReceivedDate = params.receivedDate || todayColomboDate(params.enteredAt);

  // 1. Not paid within 7 days of received date -> "Payment due"
  if (!isPaid && diffDays(effectiveReceivedDate, today) > 7) {
    badges.push({ code: 'PAYMENT_DUE', label: 'Payment due' });
  }

  // 2. Bill received after the 5th of the next month -> "Bill received late"
  const [yStr, mStr] = params.billMonth.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (y && m) {
    const nextY = m === 12 ? y + 1 : y;
    const nextM = m === 12 ? 1 : m + 1;
    const fifthOfNextMonth = `${String(nextY).padStart(4, '0')}-${String(nextM).padStart(2, '0')}-05`;
    if (effectiveReceivedDate > fifthOfNextMonth) {
      badges.push({ code: 'BILL_LATE', label: 'Bill received late' });
    }
  }

  // 3. Bill amount and Ordered this month differ by more than 5% -> "Check bill against orders"
  if (params.orderedThisMonthRs > 0) {
    const diffRatio = Math.abs(params.billAmount - params.orderedThisMonthRs) / params.orderedThisMonthRs;
    if (diffRatio > 0.05) {
      badges.push({ code: 'CHECK_AGAINST_ORDERS', label: 'Check bill against orders' });
    }
  } else if (params.billAmount > 0) {
    badges.push({ code: 'CHECK_AGAINST_ORDERS', label: 'Check bill against orders' });
  }

  return { status, statusLabel, badges };
}

/**
 * Computes C-6.3 money summary for an agreement using the ONE shared committed-order spend helper (C-7.4).
 */
export async function computeAgreementMoneySummary(agreement: {
  id: string;
  supplierId: string;
  startDate: string;
  endDate: string;
  agreedAmount: Prisma.Decimal | number | null;
  bills: Array<{ amountPaid: Prisma.Decimal | number | null }>;
  coveredItemIds: string[];
}) {
  const [spend, limitRows] = await Promise.all([
    aggregateCommittedSpend({
      supplierId: agreement.supplierId,
      startDate: agreement.startDate,
      endDate: agreement.endDate,
    }),
    agreement.coveredItemIds.length > 0
      ? prisma.monthlyLimit.findMany({
          where: {
            foodItemId: { in: agreement.coveredItemIds },
            month: {
              gte: agreement.startDate.slice(0, 7),
              lte: agreement.endDate.slice(0, 7),
            },
          },
          orderBy: { month: 'desc' },
        })
      : Promise.resolve([]),
  ]);

  // Sum latest yearlyBudgetRs per covered item
  const latestYearlyByItem = new Map<string, Decimal>();
  for (const r of limitRows) {
    if (!latestYearlyByItem.has(r.foodItemId) && r.yearlyBudgetRs !== null) {
      latestYearlyByItem.set(r.foodItemId, new Decimal(r.yearlyBudgetRs.toString()));
    }
  }
  let allocatedDec = new Decimal(0);
  for (const v of latestYearlyByItem.values()) allocatedDec = allocatedDec.plus(v);

  let paidDec = new Decimal(0);
  for (const b of agreement.bills) {
    if (b.amountPaid !== null && b.amountPaid !== undefined) {
      paidDec = paidDec.plus(new Decimal(b.amountPaid.toString()));
    }
  }

  const agreedAmount =
    agreement.agreedAmount !== null && agreement.agreedAmount !== undefined
      ? Number(agreement.agreedAmount)
      : null;
  const allocatedRs = allocatedDec.toDecimalPlaces(2).toNumber();
  const orderedSoFarRs = spend.totalSpentRs;
  const paidSoFarRs = paidDec.toDecimalPlaces(2).toNumber();

  const remainingRs =
    agreedAmount !== null ? new Decimal(agreedAmount).minus(paidDec).toDecimalPlaces(2).toNumber() : null;
  const pctUsed =
    agreedAmount !== null && agreedAmount > 0
      ? paidDec.div(agreedAmount).mul(100).toDecimalPlaces(1).toNumber()
      : null;
  const usageTone: 'ok' | 'amber' | 'red' | null =
    pctUsed === null ? null : pctUsed >= 100 ? 'red' : pctUsed >= 80 ? 'amber' : 'ok';

  return {
    agreedAmount,
    allocatedRs,
    allocatedExceedsAgreed: agreedAmount !== null && allocatedRs > agreedAmount,
    orderedSoFarRs,
    paidSoFarRs,
    remainingRs,
    pctUsed,
    usageTone,
    spendByItem: spend.byFoodItem,
    spendByMonth: spend.byMonth,
  };
}

export function getUncoveredRequiredGroups(
  activeAgreements: Array<{ scopes: Array<{ groupNo: string | null; foodItemId: string | null; excluded: boolean }> }>,
  allGroups: Array<{ no: string; name: string }>,
): Array<{ groupNo: string; name: string }> {
  const covered = new Set<string>();
  for (const ag of activeAgreements) {
    for (const sc of ag.scopes) {
      if (!sc.excluded && sc.groupNo && sc.foodItemId === null) {
        covered.add(sc.groupNo);
      }
    }
  }
  const missing: Array<{ groupNo: string; name: string }> = [];
  for (const gNo of AGREEMENT_REQUIRED_GROUPS) {
    if (!covered.has(gNo)) {
      const g = allGroups.find((x) => x.no === gNo);
      missing.push({ groupNo: gNo, name: friendlyGroupName(gNo, g?.name) });
    }
  }
  return missing;
}

export function formatDateRangeDisplay(startDate: string, endDate: string): string {
  return `${formatColomboDateDisplay(startDate)}–${formatColomboDateDisplay(endDate)}`;
}
