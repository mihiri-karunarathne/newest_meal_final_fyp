import { OrderStatus } from '@prisma/client';
import { prisma } from '../db';
import {
  evaluateItemAvailability,
  ItemAvailabilityResult,
  selectSuggestedSubstitutes,
  SuggestedSubstitute,
} from '@/domain/item-availability';
import { todayColomboDate } from '@/lib/time';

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
  availability: ItemAvailabilityResult;
  suggestedSubstitutes: SuggestedSubstitute[];
}

const COMMITTED_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.APPROVED,
  OrderStatus.SENT,
  OrderStatus.PARTLY_SENT,
  OrderStatus.RECEIVING,
  OrderStatus.CLOSED,
];

/**
 * Computes live monthly & yearly quantity/Rs. usage, availability status, and
 * Schedule 1 nominated substitute suggestions across food items.
 */
export async function getFoodItemAvailabilities(options?: {
  month?: string; // YYYY-MM
  foodItemIds?: string[];
}): Promise<Map<string, FoodItemAvailabilityRow>> {
  const today = todayColomboDate();
  const month = options?.month || today.slice(0, 7);
  const year = month.slice(0, 4);

  const [foodItems, limits, priceItems, yearOrderLines] = await Promise.all([
    prisma.foodItem.findMany({
      where: {
        active: true,
        ...(options?.foodItemIds ? { id: { in: options.foodItemIds } } : {}),
      },
      include: {
        group: true,
        substitutes: {
          include: { substituteFoodItem: true },
          orderBy: { rank: 'asc' },
        },
      },
      orderBy: [{ groupNo: 'asc' }, { serial: 'asc' }],
    }),
    prisma.monthlyLimit.findMany({ where: { month } }),
    prisma.priceListItem.findMany({
      where: { priceList: { active: true } },
      orderBy: { priceList: { createdAt: 'desc' } },
    }),
    prisma.orderLine.findMany({
      where: {
        order: {
          dietDate: { startsWith: year },
          status: { in: COMMITTED_ORDER_STATUSES },
        },
      },
      select: {
        foodItemId: true,
        orderQty: true,
        unitPrice: true,
        order: { select: { dietDate: true } },
      },
    }),
  ]);

  // Also load limits for any linked substitute items if a subset of foodItemIds was requested
  const limitByFoodId = new Map(limits.map((l) => [l.foodItemId, l]));
  const priceByFoodId = new Map<string, number>();
  for (const pi of priceItems) {
    if (!priceByFoodId.has(pi.foodItemId)) {
      priceByFoodId.set(pi.foodItemId, Number(pi.price));
    }
  }

  const mtdQtyMap = new Map<string, number>();
  const mtdSpentMap = new Map<string, number>();
  const ytdQtyMap = new Map<string, number>();
  const ytdSpentMap = new Map<string, number>();

  for (const line of yearOrderLines) {
    const qty = Number(line.orderQty);
    const spent = qty * Number(line.unitPrice);
    ytdQtyMap.set(line.foodItemId, (ytdQtyMap.get(line.foodItemId) ?? 0) + qty);
    ytdSpentMap.set(line.foodItemId, (ytdSpentMap.get(line.foodItemId) ?? 0) + spent);

    if (line.order.dietDate.startsWith(month)) {
      mtdQtyMap.set(line.foodItemId, (mtdQtyMap.get(line.foodItemId) ?? 0) + qty);
      mtdSpentMap.set(line.foodItemId, (mtdSpentMap.get(line.foodItemId) ?? 0) + spent);
    }
  }

  // First pass: evaluate availability for every item (plus any substitute targets)
  const evalForItem = (fi: { id: string; serial: string; name: string; orderUnit: string }) => {
    const lim = limitByFoodId.get(fi.id);
    const unitPriceRs = priceByFoodId.get(fi.id) ?? 0;
    const mtdQtyUsed = mtdQtyMap.get(fi.id) ?? 0;
    const mtdSpentRs = Number((mtdSpentMap.get(fi.id) ?? 0).toFixed(2));
    const ytdQtyUsed = ytdQtyMap.get(fi.id) ?? 0;
    const ytdSpentRs = Number((ytdSpentMap.get(fi.id) ?? 0).toFixed(2));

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
    });

    return {
      lim,
      unitPriceRs,
      mtdQtyUsed,
      mtdSpentRs,
      ytdQtyUsed,
      ytdSpentRs,
      availability,
    };
  };

  const baseEvalById = new Map<string, ReturnType<typeof evalForItem>>();
  for (const fi of foodItems) {
    baseEvalById.set(fi.id, evalForItem(fi));
  }

  // Second pass: attach Schedule 1 nominated substitute suggestions
  const result = new Map<string, FoodItemAvailabilityRow>();
  for (const fi of foodItems) {
    const ev = baseEvalById.get(fi.id)!;
    const subCandidates = fi.substitutes.map((s) => {
      const subItem = s.substituteFoodItem;
      const subEval = subItem
        ? baseEvalById.get(subItem.id) ?? evalForItem(subItem)
        : null;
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
      mtdQtyUsed: Number(ev.mtdQtyUsed.toFixed(3)),
      mtdSpentRs: ev.mtdSpentRs,
      ytdQtyUsed: Number(ev.ytdQtyUsed.toFixed(3)),
      ytdSpentRs: ev.ytdSpentRs,
      availability: ev.availability,
      suggestedSubstitutes,
    });
  }

  return result;
}
