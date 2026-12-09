import { prisma } from '@/server/db';
import { AppError } from '@/lib/errors';
import { generateDietCode, isLiquidDietReminderDue } from '@/domain/diet-code';
import { getDayVariant } from '@/server/services/day-order.service';
import { EXTRA_FOOD_SERIALS, getFoodItemAvailabilities } from '@/server/services/item-availability.service';
import { todayColomboDate } from '@/lib/time';
import { DietVariantCode } from '@/domain/types';

export async function buildWardBoard(
  wardId: string,
  options?: { onlyNutritionReferred?: boolean },
) {
  const today = todayColomboDate();
  const now = new Date();

  const [ward, variant, patients, dietTypes, extraFoodItems, latestReminder, availabilityMap] = await Promise.all([
    prisma.ward.findUnique({ where: { id: wardId } }),
    getDayVariant(today),
    prisma.patient.findMany({
      where: {
        wardId,
        dischargedAt: null,
        ...(options?.onlyNutritionReferred ? { referredToNutritionMo: true } : {}),
      },
      include: {
        bed: { select: { label: true } },
        dietEntries: { where: { validTo: null }, include: { dietType: { select: { name: true } } }, take: 1 },
        dietExtras: { where: { validTo: null }, include: { foodItem: { select: { name: true } } } },
        dietFlags: { where: { resolvedAt: null }, orderBy: { raisedAt: 'desc' }, take: 1 },
      },
    }),
    prisma.dietType.findMany({ where: { audience: 'PATIENT' }, orderBy: { code: 'asc' } }),
    prisma.foodItem.findMany({
      where: { serial: { in: EXTRA_FOOD_SERIALS } },
      orderBy: { name: 'asc' },
    }),
    prisma.dietReminder.findFirst({ where: { wardId, dietDate: today }, orderBy: { sentAt: 'desc' } }),
    getFoodItemAvailabilities({
      month: today.slice(0, 7),
      foodItemSerials: EXTRA_FOOD_SERIALS,
    }),
  ]);

  if (!ward) throw new AppError('NOT_FOUND', 'Ward not found.', 404);

  const sorted = patients.sort((a, b) => (parseInt(a.bed.label, 10) || 0) - (parseInt(b.bed.label, 10) || 0));

  const board = sorted.map((p) => {
    const entry = p.dietEntries[0] ?? null;
    const code = entry
      ? generateDietCode({
          dietTypeCode: entry.dietTypeCode,
          variant: variant as DietVariantCode,
          portion: entry.portion,
          paedMeasure: entry.paedMeasure,
          lunchFromHome: entry.lunchFromHome,
          dinnerFromHome: entry.dinnerFromHome,
          allFromHome: entry.allFromHome,
        })
      : null;
    const liquidDue = entry ? isLiquidDietReminderDue(entry.dietTypeCode, entry.validFrom, now) : false;

    return {
      id: p.id,
      bhtNo: p.bhtNo,
      fullName: p.fullName,
      age: Number(p.age),
      sex: p.sex,
      foodsToAvoid: p.foodsToAvoid,
      bedId: p.bedId,
      bedLabel: p.bed.label,
      wardId: ward.id,
      wardCode: ward.code,
      wardName: ward.name,
      lateAdmission: p.lateAdmission,
      referredToNutritionMo: p.referredToNutritionMo,
      referredToNutritionAt: p.referredToNutritionAt?.toISOString() ?? null,
      nutritionReferralNote: p.nutritionReferralNote,
      dietNeededFlag: p.dietFlags.length > 0,
      liquidReminderDue: liquidDue,
      dietCode: code,
      diet: entry
        ? {
            dietTypeCode: entry.dietTypeCode,
            dietTypeName: entry.dietType.name,
            portion: entry.portion,
            paedMeasure: entry.paedMeasure,
            lunchFromHome: entry.lunchFromHome,
            dinnerFromHome: entry.dinnerFromHome,
            allFromHome: entry.allFromHome,
            takesMilk: entry.takesMilk,
            isTbPatient: entry.isTbPatient,
            isPregnant: entry.isPregnant,
            heProteinItems: entry.heProteinItems,
          }
        : null,
      extras: p.dietExtras.map((e) => ({
        id: e.id,
        foodItemId: e.foodItemId,
        label: e.foodItem ? `${e.foodItem.name} (${Number(e.qty)} ${e.unit})` : `Other: ${e.otherItemText} (${Number(e.qty)} ${e.unit})`,
        otherItemText: e.otherItemText,
        qty: Number(e.qty),
        unit: e.unit,
        replacesRice: e.replacesRice,
      })),
    };
  });

  const enrichedExtraFoodItems = extraFoodItems.map((fi) => {
    const av = availabilityMap.get(fi.id);
    return {
      ...fi,
      unitPriceRs: av?.unitPriceRs ?? 0,
      availability: av?.availability ?? {
        status: 'AVAILABLE' as const,
        blocked: false,
        blockReason: null,
        monthlyRemainingRs: null,
        yearlyRemainingRs: null,
        monthlyBudgetUsedPct: null,
        yearlyBudgetUsedPct: null,
        monthlyQtyUsedPct: null,
        yearlyQtyUsedPct: null,
      },
      suggestedSubstitutes: av?.suggestedSubstitutes ?? [],
    };
  });

  return {
    ward,
    dietDate: today,
    variant,
    patients: board,
    dietTypes,
    extraFoodItems: enrichedExtraFoodItems,
    latestReminder,
  };
}
