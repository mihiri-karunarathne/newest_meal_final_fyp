import { NextRequest, NextResponse } from 'next/server';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError } from '@/server/http';
import { AppError } from '@/lib/errors';
import { generateDietCode, isLiquidDietReminderDue } from '@/domain/diet-code';
import { getDayVariant } from '@/server/services/day-order.service';
import { getFoodItemAvailabilities } from '@/server/services/item-availability.service';
import { todayColomboDate } from '@/lib/time';
import { DietVariantCode } from '@/domain/types';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireSessionUser();
    assertCan(user, 'diet:view', { wardId: id });

    const today = todayColomboDate();
    const now = new Date();

    const [ward, variant, patients, dietTypes, extraFoodItems, latestReminder] = await Promise.all([
      prisma.ward.findUnique({ where: { id } }),
      getDayVariant(today),
      prisma.patient.findMany({
        where: { wardId: id, dischargedAt: null },
        include: {
          bed: { select: { label: true } },
          dietEntries: { where: { validTo: null }, include: { dietType: { select: { name: true } } }, take: 1 },
          dietExtras: { where: { validTo: null }, include: { foodItem: { select: { name: true } } } },
          dietFlags: { where: { resolvedAt: null }, orderBy: { raisedAt: 'desc' }, take: 1 },
        },
      }),
      prisma.dietType.findMany({ where: { audience: 'PATIENT' }, orderBy: { code: 'asc' } }),
      prisma.foodItem.findMany({
        where: {
          serial: {
            in: ['2010', '2009', '2008', '2002', '2004', '2006', '2011', '3001', '5001', '6018', '6041'],
          },
        },
        orderBy: { name: 'asc' },
      }),
      prisma.dietReminder.findFirst({ where: { wardId: id, dietDate: today }, orderBy: { sentAt: 'desc' } }),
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
        lateAdmission: p.lateAdmission,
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

    const availabilityMap = await getFoodItemAvailabilities({
      month: today.slice(0, 7),
      foodItemIds: extraFoodItems.map((f) => f.id),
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

    return NextResponse.json({
      ward,
      dietDate: today,
      variant,
      patients: board,
      dietTypes,
      extraFoodItems: enrichedExtraFoodItems,
      latestReminder,
    });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/wards/[id]/board');
  }
}

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    // MO "No change for remaining beds" audit confirmation
    const { id } = await params;
    const user = await requireSessionUser();
    assertCan(user, 'diet:write', { wardId: id });

    await writeAudit({
      userId: user.id,
      action: 'WARD_DIETS_NO_CHANGE_CONFIRMED',
      entity: 'Ward',
      entityId: id,
      after: { dietDate: todayColomboDate() },
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/wards/[id]/board');
  }
}
