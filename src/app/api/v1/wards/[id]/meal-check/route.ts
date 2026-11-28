import { NextRequest, NextResponse } from 'next/server';
import { MealCheckMode, MealDifferenceReason, MealSlot, OrderWindow } from '@prisma/client';
import { z } from 'zod';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { AppError } from '@/lib/errors';
import { OTHER_REQUIRED_MESSAGE } from '@/domain/other-choice';
import { getActiveSpecialSituation, getSettingString } from '@/server/services/day-order.service';
import { colomboDateTimeToUtc, todayColomboDate } from '@/lib/time';

const submitSchema = z
  .object({
    dietDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    window: z.nativeEnum(OrderWindow).default(OrderWindow.A),
    mealSlot: z.nativeEnum(MealSlot),
    allAsOrdered: z.boolean(),
    reason: z.nativeEnum(MealDifferenceReason).optional().nullable(),
    reasonOtherText: z.string().trim().max(200).optional().nullable(),
    note: z.string().trim().max(300).optional().nullable(),
    lines: z.array(
      z.object({
        lineKey: z.string().min(1),
        expectedQty: z.number().int().min(0),
        receivedQty: z.number().int().min(0),
        wrongKind: z.boolean().default(false),
        note: z.string().optional().nullable(),
      }),
    ),
  })
  .superRefine((data, ctx) => {
    if (!data.allAsOrdered && !data.reason) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['reason'], message: 'Choose what was wrong.' });
    }
    if (data.reason === MealDifferenceReason.OTHER && (!data.reasonOtherText || data.reasonOtherText.trim().length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['reasonOtherText'],
        message: OTHER_REQUIRED_MESSAGE,
        params: { appCode: 'OTHER_REQUIRED' },
      });
    }
  });

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireSessionUser();
    assertCan(user, 'meal-check:view', { wardId: id });

    const { searchParams } = new URL(req.url);
    const dietDate = searchParams.get('date') || todayColomboDate();
    const mealSlot = (searchParams.get('slot') as MealSlot) || MealSlot.DINNER;

    const activeSit = await getActiveSpecialSituation();
    const packetMode = Boolean(activeSit && activeSit.mealSlots.includes(mealSlot));

    const patients = await prisma.patient.findMany({
      where: { wardId: id, dischargedAt: null },
      include: { dietEntries: { where: { validTo: null }, include: { dietType: true }, take: 1 } },
    });

    const expectedMap = new Map<string, number>();
    let missingDietCount = 0;

    for (const p of patients) {
      const d = p.dietEntries[0];
      if (!d) {
        missingDietCount++;
        continue;
      }
      if (d.allFromHome) continue;
      if (mealSlot === MealSlot.LUNCH && d.lunchFromHome) continue;
      if (mealSlot === MealSlot.DINNER && d.dinnerFromHome) continue;

      let key: string;
      if (packetMode && activeSit) {
        const isHalf = d.portion === 'HALF' || d.portion === 'PAED' || d.dietTypeCode === 'NH' || d.dietTypeCode === 'PD';
        const match = activeSit.arrangement.packetTypes.find(
          (pt) =>
            pt.mealSlots.includes(mealSlot) &&
            pt.diets.some((x) => x.dietTypeCode === d.dietTypeCode) &&
            (pt.portion === 'ANY' || (isHalf ? pt.portion === 'HALF_CHILD' : pt.portion === 'FULL')),
        );
        key = match ? match.name : `Prepared by kitchen: ${d.dietType.name}`;
      } else {
        key = `${d.dietType.name} — ${d.portion === 'HALF' ? 'half' : d.portion === 'PAED' ? 'paediatric' : 'full'}`;
      }
      expectedMap.set(key, (expectedMap.get(key) ?? 0) + 1);
    }

    const checks = await prisma.wardMealCheck.findMany({
      where: { wardId: id, dietDate, mealSlot },
      include: { checkedBy: { select: { fullName: true } }, lines: true },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json({
      dietDate,
      mealSlot,
      mode: packetMode ? MealCheckMode.READY_MADE : MealCheckMode.NORMAL,
      expectedLines: [...expectedMap.entries()].map(([lineKey, expectedQty]) => ({ lineKey, expectedQty })),
      missingDietCount,
      checks,
    });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/wards/[id]/meal-check');
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireSessionUser();
    assertCan(user, 'meal-check:write', { wardId: id });

    const body = parseBody(submitSchema, await req.json());
    const dietDate = body.dietDate || todayColomboDate();
    const now = new Date();

    const activeSit = await getActiveSpecialSituation(now);
    const mode = activeSit && activeSit.mealSlots.includes(body.mealSlot) ? MealCheckMode.READY_MADE : MealCheckMode.NORMAL;

    // Late detection (BR-12.3, TC-WMC-04)
    const lateMins = parseInt(await getSettingString('meal_late_after_minutes', '30'), 10);
    const mealTimeKey =
      body.mealSlot === MealSlot.DINNER
        ? 'meal_time_dinner'
        : body.mealSlot === MealSlot.LUNCH
          ? 'meal_time_lunch'
          : 'meal_time_morning_tea';
    const mealHHmm = await getSettingString(mealTimeKey, '17:30');
    const scheduledTime = colomboDateTimeToUtc(dietDate, mealHHmm);
    const isLate = now.getTime() - scheduledTime.getTime() > lateMins * 60 * 1000;

    const check = await prisma.$transaction(async (tx) => {
      const created = await tx.wardMealCheck.create({
        data: {
          dietDate,
          window: body.window,
          wardId: id,
          mealSlot: body.mealSlot,
          mode,
          checkedByUserId: user.id,
          receivedAt: now,
          allAsOrdered: body.allAsOrdered,
          late: isLate,
          reason: body.allAsOrdered ? null : (body.reason ?? null),
          reasonOtherText: body.reason === MealDifferenceReason.OTHER ? body.reasonOtherText!.trim() : null,
          note: body.note || null,
          lines: {
            create: body.lines.map((l) => ({
              lineKey: l.lineKey,
              expectedQty: l.expectedQty,
              receivedQty: body.allAsOrdered ? l.expectedQty : l.receivedQty,
              wrongKind: body.allAsOrdered ? false : l.wrongKind,
              note: l.note || null,
            })),
          },
        },
        include: { lines: true, checkedBy: { select: { fullName: true } } },
      });

      await writeAudit({
        userId: user.id,
        action: body.allAsOrdered ? 'MEAL_CHECK_OK' : 'MEAL_CHECK_DIFFERENCE',
        entity: 'WardMealCheck',
        entityId: created.id,
        after: { wardId: id, mealSlot: body.mealSlot, late: isLate, reason: body.reason },
        tx,
      });

      return created;
    });

    return NextResponse.json({ check }, { status: 201 });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/wards/[id]/meal-check');
  }
}
