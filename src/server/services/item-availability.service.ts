import Decimal from 'decimal.js';
import { AgreementType, OrderStatus, Prisma } from '@prisma/client';
import { prisma } from '../db';
import {
  evaluateItemAvailability,
  ItemAvailabilityResult,
  NO_AGREEMENT_BLOCK_REASON,
  selectSuggestedSubstitutes,
  SuggestedSubstitute,
} from '@/domain/item-availability';
import { todayColomboDate } from '@/lib/time';

export interface ActiveAgreementRef {
  id: string;
  supplierId: string;
  supplierName: string;
  reference: string;
  type: AgreementType;
  startDate: string;
  endDate: string;
}

export interface FoodItemAvailabilityRow {
  foodItemId: string;
  serial: string;
  name: string;
  groupNo: string;
  groupName: string;
  baseUnit: string;
  orderUnit: string;
  unitPriceRs: number;
  monthlyQtyLimit: number | null;
  monthlyBudgetRs: number | null;
  yearlyQtyLimit: number | null;
  yearlyBudgetRs: number | null;
  minRemainingRs: number | null;
  mtdQtyUsed: number;
  mtdSpentRs: number;
  ytdQtyUsed: number;
  ytdSpentRs: number;
  activeAgreement: ActiveAgreementRef | null;
  noAgreementBlocked: boolean;
  availability: ItemAvailabilityResult;
  suggestedSubstitutes: SuggestedSubstitute[];
}

/**
 * Single authoritative list of committed order statuses across the entire app (v3 C-7.4).
 * DRAFT, SUBMITTED, CANCELLED, VENDOR_DECLINED (and returned drafts) are NEVER counted.
 */
export const COMMITTED_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.APPROVED,
  OrderStatus.SENT,
  OrderStatus.PARTLY_SENT,
  OrderStatus.RECEIVING,
  OrderStatus.CLOSED,
];

/**
 * Schedule 1 groups 01–06 + group 07 (Fish & Dried fish — Ceylon Fisheries Corporation).
 * Items outside these groups (e.g. group 08 Firewood) are never blocked by C-7.2.
 */
export const AGREEMENT_REQUIRED_GROUPS = new Set(['01', '02', '03', '04', '05', '06', '07']);

/**
 * Safety switch setting key.
 * Defaults to OFF (false) on a fresh / production database so existing hospitals behave
 * identically to pre-v3 until the Hospital Administrator explicitly enables it.
 * Enabled (true) by default in dev and datarun demo seeds.
 */
export const NO_AGREEMENT_SETTING_KEY = 'block_extras_without_agreement';

export async function isNoAgreementBlockingEnabled(): Promise<boolean> {
  const latest = await prisma.setting.findFirst({
    where: { key: NO_AGREEMENT_SETTING_KEY },
    orderBy: { version: 'desc' },
    select: { value: true },
  });
  return latest?.value === 'true';
}

export interface NoAgreementConfirmPreview {
  enabled: boolean;
  evalDate: string;
  uncoveredGroups: Array<{ groupNo: string; groupName: string; itemCount: number }>;
  uncoveredItems: Array<{ foodItemId: string; serial: string; name: string; groupNo: string; groupName: string }>;
}

/**
 * Computes the list of currently uncovered Schedule 1 groups and items that will be
 * blocked for Medical Officers if "Block extras with no supplier agreement" is turned ON.
 */
export async function getNoAgreementConfirmPreview(evalDate?: string): Promise<NoAgreementConfirmPreview> {
  const today = evalDate || todayColomboDate();
  const [enabled, foodItems, activeAgreements] = await Promise.all([
    isNoAgreementBlockingEnabled(),
    prisma.foodItem.findMany({
      where: { active: true, groupNo: { in: [...AGREEMENT_REQUIRED_GROUPS] } },
      include: { group: { select: { name: true } } },
      orderBy: [{ groupNo: 'asc' }, { serial: 'asc' }],
    }),
    prisma.supplierAgreement.findMany({
      where: {
        type: { in: [AgreementType.TENDER, AgreementType.GOVERNMENT] },
        startDate: { lte: today },
        endDate: { gte: today },
      },
      select: {
        id: true,
        supplierId: true,
        type: true,
        reference: true,
        startDate: true,
        endDate: true,
        supplier: { select: { name: true } },
        scopes: { select: { groupNo: true, foodItemId: true, excluded: true } },
      },
      orderBy: { startDate: 'desc' },
    }),
  ]);

  const uncoveredItems: NoAgreementConfirmPreview['uncoveredItems'] = [];
  const groupCounts = new Map<string, { groupNo: string; groupName: string; itemCount: number }>();

  for (const fi of foodItems) {
    const ag = findCoveringAgreement(activeAgreements, fi);
    if (!ag) {
      uncoveredItems.push({
        foodItemId: fi.id,
        serial: fi.serial,
        name: fi.name,
        groupNo: fi.groupNo,
        groupName: fi.group.name,
      });
      const prev = groupCounts.get(fi.groupNo) ?? {
        groupNo: fi.groupNo,
        groupName: fi.group.name,
        itemCount: 0,
      };
      prev.itemCount++;
      groupCounts.set(fi.groupNo, prev);
    }
  }

  return {
    enabled,
    evalDate: today,
    uncoveredGroups: [...groupCounts.values()].sort((a, b) => a.groupNo.localeCompare(b.groupNo)),
    uncoveredItems,
  };
}

export interface CommittedSpendLine {
  foodItemId: string;
  supplierId: string;
  dietDate: string;
  orderQty: Decimal;
  spentRs: Decimal;
}

export interface CommittedSpendAggregate {
  totalSpentRs: number;
  byFoodItem: Map<string, { qty: number; spentRs: number }>;
  byMonth: Map<string, number>;
  lines: CommittedSpendLine[];
}

/**
 * Single shared committed-order spend aggregation helper (v3 C-7.4).
 * Uses Decimal.js on orderQty * unitPrice across COMMITTED_ORDER_STATUSES only.
 * Reused by:
 *  - getFoodItemAvailabilities (MTD + calendar-year YTD)
 *  - SupplierBill "Ordered this month" (C-6.1)
 *  - Agreement money summary "Ordered so far" (C-6.3)
 *  - Agreement panel "Spent in this agreement period (Rs)" (C-7.3)
 */
export async function aggregateCommittedSpend(filter: {
  startDate: string;
  endDate: string;
  supplierId?: string;
  foodItemIds?: string[];
  useDeliveredQtyWhenReceived?: boolean;
}): Promise<CommittedSpendAggregate> {
  const rows = await prisma.orderLine.findMany({
    where: {
      ...(filter.supplierId ? { supplierId: filter.supplierId } : {}),
      ...(filter.foodItemIds && filter.foodItemIds.length > 0 ? { foodItemId: { in: filter.foodItemIds } } : {}),
      order: {
        dietDate: { gte: filter.startDate, lte: filter.endDate },
        status: { in: COMMITTED_ORDER_STATUSES },
      },
    },
    select: {
      foodItemId: true,
      supplierId: true,
      orderQty: true,
      unitPrice: true,
      ...(filter.useDeliveredQtyWhenReceived ? { receiptLines: { select: { receivedQty: true } } } : {}),
      order: { select: { dietDate: true } },
    },
  });

  let total = new Decimal(0);
  const byFoodDec = new Map<string, { qty: Decimal; spent: Decimal }>();
  const byMonthDec = new Map<string, Decimal>();
  const lines: CommittedSpendLine[] = [];

  for (const row of rows) {
    const rLines = (row as { receiptLines?: Array<{ receivedQty: Prisma.Decimal }> }).receiptLines;
    // When evaluating item budget usage and kitchen has recorded delivery receipts,
    // count actual delivered qty × agreed unit price; otherwise use committed orderQty × unitPrice.
    const qty =
      filter.useDeliveredQtyWhenReceived && rLines && rLines.length > 0
        ? rLines.reduce(
            (sum, rl) => sum.plus(new Decimal(rl.receivedQty.toString())),
            new Decimal(0),
          )
        : new Decimal(row.orderQty.toString());
    const spent = qty.mul(new Decimal(row.unitPrice.toString()));
    total = total.plus(spent);

    const cur = byFoodDec.get(row.foodItemId) ?? { qty: new Decimal(0), spent: new Decimal(0) };
    cur.qty = cur.qty.plus(qty);
    cur.spent = cur.spent.plus(spent);
    byFoodDec.set(row.foodItemId, cur);

    const monthKey = row.order.dietDate.slice(0, 7);
    byMonthDec.set(monthKey, (byMonthDec.get(monthKey) ?? new Decimal(0)).plus(spent));

    lines.push({
      foodItemId: row.foodItemId,
      supplierId: row.supplierId,
      dietDate: row.order.dietDate,
      orderQty: qty,
      spentRs: spent,
    });
  }

  const byFoodItem = new Map<string, { qty: number; spentRs: number }>();
  for (const [k, v] of byFoodDec.entries()) {
    byFoodItem.set(k, {
      qty: v.qty.toDecimalPlaces(3).toNumber(),
      spentRs: v.spent.toDecimalPlaces(2).toNumber(),
    });
  }

  const byMonth = new Map<string, number>();
  for (const [k, v] of byMonthDec.entries()) {
    byMonth.set(k, v.toDecimalPlaces(2).toNumber());
  }

  return {
    totalSpentRs: total.toDecimalPlaces(2).toNumber(),
    byFoodItem,
    byMonth,
    lines,
  };
}

export interface AgreementWithScopes {
  id: string;
  supplierId: string;
  type: AgreementType;
  reference: string;
  startDate: string;
  endDate: string;
  supplier: { name: string };
  scopes: Array<{
    groupNo: string | null;
    foodItemId: string | null;
    excluded: boolean;
  }>;
}

/**
 * Checks whether an agreement covers a specific food item (group + explicit inclusions minus exclusions).
 */
export function agreementCoversItem(
  agreement: Pick<AgreementWithScopes, 'scopes'>,
  foodItem: { id: string; groupNo: string },
): boolean {
  const excludedItem = agreement.scopes.some((s) => s.excluded && s.foodItemId === foodItem.id);
  if (excludedItem) return false;
  const directInclude = agreement.scopes.some((s) => !s.excluded && s.foodItemId === foodItem.id);
  if (directInclude) return true;
  return agreement.scopes.some((s) => !s.excluded && s.groupNo === foodItem.groupNo && s.foodItemId === null);
}

/**
 * Finds the covering active agreement for a food item from a pre-loaded list of active agreements.
 */
export function findCoveringAgreement(
  agreements: AgreementWithScopes[],
  foodItem: { id: string; groupNo: string },
): ActiveAgreementRef | null {
  for (const ag of agreements) {
    if (agreementCoversItem(ag, foodItem)) {
      return {
        id: ag.id,
        supplierId: ag.supplierId,
        supplierName: ag.supplier.name,
        reference: ag.reference,
        type: ag.type,
        startDate: ag.startDate,
        endDate: ag.endDate,
      };
    }
  }
  return null;
}

export const EXTRA_FOOD_SERIALS = ['2001', '2010', '2009', '2008', '2002', '2004', '2006', '2011', '3001', '5001', '6018', '6041'];

/**
 * Computes live monthly & yearly quantity/Rs. usage, active supplier agreement coverage,
 * availability status, and Schedule 1 nominated substitute suggestions across food items.
 */
export async function getFoodItemAvailabilities(options?: {
  month?: string; // YYYY-MM
  evalDate?: string; // YYYY-MM-DD (defaults to todayColomboDate(), or time-travel date in non-prod)
  foodItemIds?: string[];
  foodItemSerials?: string[];
}): Promise<Map<string, FoodItemAvailabilityRow>> {
  const today = options?.evalDate || todayColomboDate();
  const month = options?.month || today.slice(0, 7);
  const year = month.slice(0, 4);
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;

  // Date window used to resolve covering supplier agreements:
  // - If evaluating the current month (or explicit evalDate), require coverage on that exact date.
  // - If viewing a different month (e.g. browsing future/past months on /limits), match agreements active in that month.
  const isCurrentMonthOrExact = Boolean(options?.evalDate) || month === today.slice(0, 7);
  const agRangeStart = isCurrentMonthOrExact ? today : `${month}-01`;
  const agRangeEnd = isCurrentMonthOrExact ? today : `${month}-31`;

  const isScoped = Boolean(options?.foodItemIds || options?.foodItemSerials);
  // Load requested food items first so we know all substitute IDs when scoping queries (C-1 optimisation)
  const foodItems = await prisma.foodItem.findMany({
    where: {
      active: true,
      ...(options?.foodItemIds ? { id: { in: options.foodItemIds } } : {}),
      ...(options?.foodItemSerials ? { serial: { in: options.foodItemSerials } } : {}),
    },
    include: {
      group: true,
      substitutes: {
        include: { substituteFoodItem: true },
        orderBy: { rank: 'asc' },
      },
    },
    orderBy: [{ groupNo: 'asc' }, { serial: 'asc' }],
  });

  const relevantIds = isScoped
    ? [
        ...new Set([
          ...foodItems.map((fi) => fi.id),
          ...foodItems.flatMap((fi) =>
            fi.substitutes.map((s) => s.substituteFoodItemId).filter((id): id is string => Boolean(id)),
          ),
        ]),
      ]
    : undefined;

  const [limits, priceItems, yearSpend, activeAgreements, noAgreementBlockingEnabled] = await Promise.all([
    prisma.monthlyLimit.findMany({
      where: {
        month,
        ...(relevantIds ? { foodItemId: { in: relevantIds } } : {}),
      },
    }),
    prisma.priceListItem.findMany({
      where: {
        priceList: { active: true },
        ...(relevantIds ? { foodItemId: { in: relevantIds } } : {}),
      },
      orderBy: { priceList: { createdAt: 'desc' } },
    }),
    aggregateCommittedSpend({
      startDate: yearStart,
      endDate: yearEnd,
      foodItemIds: relevantIds,
      useDeliveredQtyWhenReceived: true,
    }),
    prisma.supplierAgreement.findMany({
      where: {
        type: { in: [AgreementType.TENDER, AgreementType.GOVERNMENT] },
        startDate: { lte: agRangeEnd },
        endDate: { gte: agRangeStart },
      },
      select: {
        id: true,
        supplierId: true,
        type: true,
        reference: true,
        startDate: true,
        endDate: true,
        supplier: { select: { name: true } },
        scopes: { select: { groupNo: true, foodItemId: true, excluded: true } },
      },
      orderBy: { startDate: 'desc' },
    }),
    isNoAgreementBlockingEnabled(),
  ]);

  const limitByFoodId = new Map(limits.map((l) => [l.foodItemId, l]));
  const priceByFoodId = new Map<string, number>();
  const priceBySupplierFood = new Map<string, number>();
  for (const pi of priceItems) {
    const key = `${pi.supplierId}:${pi.foodItemId}`;
    if (!priceBySupplierFood.has(key)) {
      priceBySupplierFood.set(key, Number(pi.price));
    }
    if (!priceByFoodId.has(pi.foodItemId)) {
      priceByFoodId.set(pi.foodItemId, Number(pi.price));
    }
  }

  // Derive MTD and calendar-year YTD from the single shared aggregateCommittedSpend lines (Decimal.js)
  const mtdQtyDec = new Map<string, Decimal>();
  const mtdSpentDec = new Map<string, Decimal>();
  for (const line of yearSpend.lines) {
    if (line.dietDate.startsWith(month)) {
      mtdQtyDec.set(line.foodItemId, (mtdQtyDec.get(line.foodItemId) ?? new Decimal(0)).plus(line.orderQty));
      mtdSpentDec.set(line.foodItemId, (mtdSpentDec.get(line.foodItemId) ?? new Decimal(0)).plus(line.spentRs));
    }
  }

  const evalForItem = (fi: { id: string; serial: string; name: string; groupNo: string; orderUnit: string }) => {
    const lim = limitByFoodId.get(fi.id);
    const activeAgreement = findCoveringAgreement(activeAgreements, fi);
    const unitPriceRs =
      (activeAgreement ? priceBySupplierFood.get(`${activeAgreement.supplierId}:${fi.id}`) : undefined) ??
      priceByFoodId.get(fi.id) ??
      0;
    const mtdQtyUsed = (mtdQtyDec.get(fi.id) ?? new Decimal(0)).toDecimalPlaces(3).toNumber();
    const mtdSpentRs = (mtdSpentDec.get(fi.id) ?? new Decimal(0)).toDecimalPlaces(2).toNumber();
    const ytdStats = yearSpend.byFoodItem.get(fi.id);
    const ytdQtyUsed = ytdStats?.qty ?? 0;
    const ytdSpentRs = ytdStats?.spentRs ?? 0;

    const requiresAgreement = noAgreementBlockingEnabled && AGREEMENT_REQUIRED_GROUPS.has(fi.groupNo);
    const hasActiveAgreement = requiresAgreement ? activeAgreement !== null : undefined;

    const availability = evaluateItemAvailability({
      foodItemId: fi.id,
      serial: fi.serial,
      name: fi.name,
      orderUnit: fi.orderUnit,
      unitPriceRs,
      monthlyQtyLimit: lim ? Number(lim.qty) : null,
      monthlyBudgetRs: lim?.budgetRs !== null && lim?.budgetRs !== undefined ? Number(lim.budgetRs) : null,
      yearlyQtyLimit: lim?.yearlyQty !== null && lim?.yearlyQty !== undefined ? Number(lim.yearlyQty) : null,
      yearlyBudgetRs: lim?.yearlyBudgetRs !== null && lim?.yearlyBudgetRs !== undefined ? Number(lim.yearlyBudgetRs) : null,
      minRemainingRs: lim?.minRemainingRs !== null && lim?.minRemainingRs !== undefined ? Number(lim.minRemainingRs) : null,
      mtdQtyUsed,
      mtdSpentRs,
      ytdQtyUsed,
      ytdSpentRs,
      hasActiveAgreement,
    });

    return {
      lim,
      unitPriceRs,
      mtdQtyUsed,
      mtdSpentRs,
      ytdQtyUsed,
      ytdSpentRs,
      activeAgreement,
      noAgreementBlocked: hasActiveAgreement === false,
      availability,
    };
  };

  const baseEvalById = new Map<string, ReturnType<typeof evalForItem>>();
  for (const fi of foodItems) {
    baseEvalById.set(fi.id, evalForItem(fi));
  }

  // Second pass: attach Schedule 1 nominated substitute suggestions (auto-skips BLOCKED substitutes including no-agreement ones!)
  const result = new Map<string, FoodItemAvailabilityRow>();
  for (const fi of foodItems) {
    const ev = baseEvalById.get(fi.id)!;
    const subCandidates = fi.substitutes.map((s) => {
      const subItem = s.substituteFoodItem;
      const subEval = subItem ? baseEvalById.get(subItem.id) ?? evalForItem(subItem) : null;
      return {
        substituteName: subItem ? subItem.name : s.substituteName,
        substituteFoodItemId: subItem?.id ?? null,
        substituteSerial: subItem?.serial ?? null,
        rank: s.rank,
        unitPriceRs: subItem ? (priceByFoodId.get(subItem.id) ?? null) : null,
        availabilityStatus: subEval ? subEval.availability.status : ('AVAILABLE' as const),
        remainingRs: subEval?.availability.monthlyRemainingRs ?? null,
      };
    });

    const suggestedSubstitutes = selectSuggestedSubstitutes(ev.unitPriceRs, subCandidates);

    result.set(fi.id, {
      foodItemId: fi.id,
      serial: fi.serial,
      name: fi.name,
      groupNo: fi.groupNo,
      groupName: fi.group.name,
      baseUnit: fi.baseUnit,
      orderUnit: fi.orderUnit,
      unitPriceRs: ev.unitPriceRs,
      monthlyQtyLimit: ev.lim ? Number(ev.lim.qty) : null,
      monthlyBudgetRs: ev.lim?.budgetRs !== null && ev.lim?.budgetRs !== undefined ? Number(ev.lim.budgetRs) : null,
      yearlyQtyLimit: ev.lim?.yearlyQty !== null && ev.lim?.yearlyQty !== undefined ? Number(ev.lim.yearlyQty) : null,
      yearlyBudgetRs: ev.lim?.yearlyBudgetRs !== null && ev.lim?.yearlyBudgetRs !== undefined ? Number(ev.lim.yearlyBudgetRs) : null,
      minRemainingRs: ev.lim?.minRemainingRs !== null && ev.lim?.minRemainingRs !== undefined ? Number(ev.lim.minRemainingRs) : null,
      mtdQtyUsed: ev.mtdQtyUsed,
      mtdSpentRs: ev.mtdSpentRs,
      ytdQtyUsed: ev.ytdQtyUsed,
      ytdSpentRs: ev.ytdSpentRs,
      activeAgreement: ev.activeAgreement,
      noAgreementBlocked: ev.noAgreementBlocked,
      availability: ev.availability,
      suggestedSubstitutes,
    });
  }

  return result;
}

export { NO_AGREEMENT_BLOCK_REASON };
