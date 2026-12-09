import { NextResponse } from 'next/server';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan, getAllowedWardFilter, isNutritionMoOnly } from '@/server/rbac';
import { prisma } from '@/server/db';
import { handleApiError } from '@/server/http';
import { generateDietCode, isLiquidDietReminderDue } from '@/domain/diet-code';
import { getDayVariant } from '@/server/services/day-order.service';
import { EXTRA_FOOD_SERIALS, getFoodItemAvailabilities } from '@/server/services/item-availability.service';
import { todayColomboDate } from '@/lib/time';
import { DietVariantCode } from '@/domain/types';

export async function GET() {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'diet:view');

    const allowedWards = getAllowedWardFilter(user);
    const nutritionMoOnly = isNutritionMoOnly(user);
    const today = todayColomboDate();
    const now = new Date();

    if (allowedWards && allowedWards.length === 0) {
      return NextResponse.json({
        dietDate: today,
        variant: 'V',
        items: [],
        extraFoodItems: [],
      });
    }

    const [variant, patients, extraFoodItems, availabilityMap] = await Promise.all([
      getDayVariant(today),
      prisma.patient.findMany({
        where: {
          dischargedAt: null,
          ward: { active: true },
          ...(allowedWards ? { wardId: { in: allowedWards } } : {}),
          ...(nutritionMoOnly
            ? { referredToNutritionMo: true }
            : {
                OR: [
                  { dietEntries: { none: { validTo: null } } },
                  { dietFlags: { some: { resolvedAt: null } } },
                ],
              }),
        },
        include: {
          ward: { select: { id: true, code: true, name: true } },
          bed: { select: { label: true } },
          dietEntries: { where: { validTo: null }, include: { dietType: { select: { name: true } } }, take: 1 },
          dietExtras: { where: { validTo: null }, include: { foodItem: { select: { name: true } } } },
          dietFlags: {
            where: { resolvedAt: null },
            orderBy: { raisedAt: 'desc' },
            take: 1,
            select: { id: true, raisedAt: true },
          },
        },
      }),
      prisma.foodItem.findMany({
        where: { serial: { in: EXTRA_FOOD_SERIALS } },
        orderBy: { name: 'asc' },
      }),
      getFoodItemAvailabilities({
        month: today.slice(0, 7),
        foodItemSerials: EXTRA_FOOD_SERIALS,
      }),
    ]);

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

    const items = patients
      .map((p) => {
        const entry = p.dietEntries[0] ?? null;
        const flag = p.dietFlags[0] ?? null;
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
        const reason = nutritionMoOnly
          ? entry
            ? 'Referred for special diet attention'
            : 'Referred — no diet yet'
          : flag
            ? 'Nurse asked: Diet needed'
            : 'No diet';
        const raisedAt = (
          nutritionMoOnly
            ? (p.referredToNutritionAt ?? flag?.raisedAt ?? p.admittedAt)
            : (flag?.raisedAt ?? p.admittedAt)
        ).toISOString();

        return {
          id: p.id,
          bhtNo: p.bhtNo,
          fullName: p.fullName,
          age: Number(p.age),
          sex: p.sex,
          foodsToAvoid: p.foodsToAvoid,
          wardId: p.ward.id,
          wardCode: p.ward.code,
          wardName: p.ward.name,
          bedId: p.bedId,
          bedLabel: p.bed.label,
          lateAdmission: p.lateAdmission,
          referredToNutritionMo: p.referredToNutritionMo,
          referredToNutritionAt: p.referredToNutritionAt?.toISOString() ?? null,
          nutritionReferralNote: p.nutritionReferralNote,
          dietNeededFlag: Boolean(flag),
          reason,
          raisedAt,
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
            label: e.foodItem
              ? `${e.foodItem.name} (${Number(e.qty)} ${e.unit})`
              : `Other: ${e.otherItemText} (${Number(e.qty)} ${e.unit})`,
            otherItemText: e.otherItemText,
            qty: Number(e.qty),
            unit: e.unit,
            replacesRice: e.replacesRice,
          })),
        };
      })
      .sort((a, b) => {
        // Nurse-flagged urgent items first, then by ward code, then numeric bed
        if (a.dietNeededFlag !== b.dietNeededFlag) return a.dietNeededFlag ? -1 : 1;
        const wc = a.wardCode.localeCompare(b.wardCode);
        if (wc !== 0) return wc;
        return (parseInt(a.bedLabel, 10) || 0) - (parseInt(b.bedLabel, 10) || 0);
      });

    return NextResponse.json({
      dietDate: today,
      variant,
      items,
      extraFoodItems: enrichedExtraFoodItems,
    });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/needed');
  }
}
