import { NextRequest, NextResponse } from 'next/server';
import { OrderWindow, PortionType, Prisma, WardConfirmStatus } from '@prisma/client';
import { z } from 'zod';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan, isNutritionMoOnly } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { AppError } from '@/lib/errors';
import { generateDietCode, validateHeDiet } from '@/domain/diet-code';
import { OTHER_REQUIRED_MESSAGE } from '@/domain/other-choice';
import { getDayVariant } from '@/server/services/day-order.service';
import { getFoodItemAvailabilities } from '@/server/services/item-availability.service';
import { todayColomboDate } from '@/lib/time';
import { DietVariantCode } from '@/domain/types';

const extraItemSchema = z
  .object({
    foodItemId: z.string().optional().nullable(),
    otherItemText: z.string().trim().max(200).optional().nullable(),
    qty: z.coerce.number().positive('Quantity must be greater than 0'),
    unit: z.string().trim().min(1).max(30),
    replacesRice: z.boolean().optional().default(false),
  })
  .superRefine((data, ctx) => {
    if (!data.foodItemId && (!data.otherItemText || data.otherItemText.trim().length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['otherItemText'],
        message: OTHER_REQUIRED_MESSAGE,
        params: { appCode: 'OTHER_REQUIRED' },
      });
    }
  });

const putDietSchema = z.object({
  dietTypeCode: z.string().min(2).max(5),
  portion: z.nativeEnum(PortionType).default(PortionType.FULL),
  paedMeasure: z.coerce.number().int().min(1).max(4).optional().nullable(),
  lunchFromHome: z.boolean().default(false),
  dinnerFromHome: z.boolean().default(false),
  allFromHome: z.boolean().default(false),
  takesMilk: z.boolean().default(true),
  isTbPatient: z.boolean().optional().default(false),
  isPregnant: z.boolean().optional().default(false),
  heProteinItems: z.array(z.string()).optional(),
  extras: z.array(extraItemSchema).optional().default([]),
});

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireSessionUser();
    const patient = await prisma.patient.findUnique({ where: { id } });
    if (!patient) throw new AppError('NOT_FOUND', 'Patient not found.', 404);
    assertCan(user, 'diet:view', { wardId: patient.wardId });
    if (isNutritionMoOnly(user) && !patient.referredToNutritionMo) {
      throw new AppError(
        'FORBIDDEN',
        'This patient has not been referred to the Nutrition Clinical Officer.',
        403,
      );
    }

    const history = await prisma.dietEntry.findMany({
      where: { patientId: id },
      include: { dietType: true, createdBy: { select: { fullName: true, designation: true } } },
      orderBy: { validFrom: 'desc' },
    });
    return NextResponse.json({ history });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/patients/[id]/diet');
  }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireSessionUser();
    const patient = await prisma.patient.findUnique({ where: { id } });
    if (!patient) throw new AppError('NOT_FOUND', 'Patient not found.', 404);
    if (patient.dischargedAt) throw new AppError('CONFLICT', 'Cannot change diet for a discharged patient.', 409);

    assertCan(user, 'diet:write', { wardId: patient.wardId });
    if (isNutritionMoOnly(user) && !patient.referredToNutritionMo) {
      throw new AppError(
        'FORBIDDEN',
        'This patient has not been referred to the Nutrition Clinical Officer.',
        403,
      );
    }

    const body = parseBody(putDietSchema, await req.json());

    // Validate DietType exists
    const dietType = await prisma.dietType.findUnique({ where: { code: body.dietTypeCode } });
    if (!dietType) throw new AppError('VALIDATION', 'Select a diet type from the circular list.', 400, 'dietTypeCode');

    // Validate HE >= 2 items rule (BR-2.8, TC-CAL-10)
    if (body.dietTypeCode === 'HE') {
      const heCheck = validateHeDiet(body.heProteinItems, body.isPregnant);
      if (!heCheck.valid) {
        throw new AppError('HE_TWO_ITEMS', heCheck.message!, 422, 'heProteinItems');
      }
    }

    const now = new Date();
    const today = todayColomboDate(now);
    const variant = await getDayVariant(today);

    // Hard-block any extra food item whose monthly or yearly Rs./qty allocation is exhausted (no override allowed)
    const extraFoodIds = body.extras.map((e) => e.foodItemId).filter((x): x is string => Boolean(x));
    if (extraFoodIds.length > 0) {
      const availMap = await getFoodItemAvailabilities({
        month: today.slice(0, 7),
        foodItemIds: extraFoodIds,
      });
      for (const fid of extraFoodIds) {
        const av = availMap.get(fid);
        if (av?.availability.blocked) {
          const subsTxt =
            av.suggestedSubstitutes.length > 0
              ? ` Suggested substitutes: ${av.suggestedSubstitutes.map((s) => s.name).join(', ')}.`
              : '';
          throw new AppError(
            'ITEM_UNAVAILABLE',
            `${av.name} is not available — ${av.availability.blockReason}${subsTxt}`,
            422,
            'extras',
            { foodItemId: fid, suggestedSubstitutes: av.suggestedSubstitutes },
          );
        }
      }
    }

    const entry = await prisma.$transaction(async (tx) => {
      const prev = await tx.dietEntry.findFirst({ where: { patientId: id, validTo: null } });
      if (prev) {
        await tx.dietEntry.update({ where: { id: prev.id }, data: { validTo: now } });
      }
      const created = await tx.dietEntry.create({
        data: {
          patientId: id,
          dietTypeCode: body.dietTypeCode,
          portion: body.portion,
          paedMeasure: body.dietTypeCode === 'PD' ? (body.paedMeasure ?? 1) : null,
          lunchFromHome: body.allFromHome ? false : body.lunchFromHome,
          dinnerFromHome: body.allFromHome ? false : body.dinnerFromHome,
          allFromHome: body.allFromHome,
          takesMilk: body.takesMilk,
          isTbPatient: body.isTbPatient,
          isPregnant: body.isPregnant,
          heProteinItems: body.heProteinItems ? (body.heProteinItems as Prisma.InputJsonValue) : Prisma.JsonNull,
          validFrom: now,
          createdByUserId: user.id,
        },
        include: { dietType: true },
      });

      // Replace open extras
      await tx.dietExtra.updateMany({ where: { patientId: id, validTo: null }, data: { validTo: now } });
      for (const ex of body.extras) {
        await tx.dietExtra.create({
          data: {
            patientId: id,
            foodItemId: ex.foodItemId || null,
            otherItemText: ex.foodItemId ? null : ex.otherItemText?.trim() ?? null,
            qty: ex.qty,
            unit: ex.unit,
            replacesRice: ex.replacesRice,
            validFrom: now,
            authorisedByUserId: user.id,
          },
        });
      }

      // Clear lateAdmission & open DietNeededFlags once MO enters diet
      if (patient.lateAdmission) {
        await tx.patient.update({ where: { id }, data: { lateAdmission: false } });
      }
      await tx.dietNeededFlag.updateMany({
        where: { patientId: id, resolvedAt: null },
        data: { resolvedAt: now },
      });

      // BR-4.1 / TC-DAY-05: If ward was already confirmed for today's window A, reopen and increment changesSinceCheck
      const conf = await tx.wardConfirmation.findUnique({
        where: { dietDate_window_wardId: { dietDate: today, window: OrderWindow.A, wardId: patient.wardId } },
      });
      if (conf && conf.status === WardConfirmStatus.CONFIRMED) {
        await tx.wardConfirmation.update({
          where: { id: conf.id },
          data: { status: WardConfirmStatus.OPEN, changesSinceCheck: { increment: 1 } },
        });
      }

      await writeAudit({
        userId: user.id,
        action: 'DIET_SAVED',
        entity: 'Patient',
        entityId: id,
        before: prev ? { dietTypeCode: prev.dietTypeCode, portion: prev.portion } : null,
        after: { dietTypeCode: created.dietTypeCode, portion: created.portion, extrasCount: body.extras.length },
        tx,
      });

      return created;
    });

    const dietCode = generateDietCode({
      dietTypeCode: entry.dietTypeCode,
      variant: variant as DietVariantCode,
      portion: entry.portion,
      paedMeasure: entry.paedMeasure,
      lunchFromHome: entry.lunchFromHome,
      dinnerFromHome: entry.dinnerFromHome,
      allFromHome: entry.allFromHome,
    });

    return NextResponse.json({ entry, dietCode });
  } catch (err) {
    return handleApiError(err, 'PUT /api/v1/patients/[id]/diet');
  }
}
