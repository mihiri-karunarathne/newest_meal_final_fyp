import { NextRequest, NextResponse } from 'next/server';
import { MealSlot, OrderStatus, OrderType, OrderWindow, PortionType, SpecialSituationReason } from '@prisma/client';
import { z } from 'zod';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { AppError } from '@/lib/errors';
import { OTHER_REQUIRED_MESSAGE } from '@/domain/other-choice';
import { calculateReadyMadeOrder } from '@/domain/ready-made';
import { PacketTypeRule, PatientDietInput, SlotCode, StandbyExtraRule } from '@/domain/types';
import { getActiveSpecialSituation } from '@/server/services/day-order.service';
import { todayColomboDate } from '@/lib/time';
import { sortWardsNaturally } from '@/lib/ward-sort';

export async function GET() {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'situation:view');

    const now = new Date();
    const [activeSituation, activeArrangement, wards, history] = await Promise.all([
      getActiveSpecialSituation(now),
      prisma.standbyArrangement.findFirst({
        where: { active: true, validFrom: { lte: now }, validTo: { gte: now } },
        include: { vendorSupplier: true, packetTypes: { include: { diets: true } }, extraItems: true },
      }),
      prisma.ward.findMany({ where: { active: true }, orderBy: { code: 'asc' } }),
      prisma.specialSituation.findMany({
        include: {
          declaredBy: { select: { fullName: true } },
          arrangement: { include: { vendorSupplier: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    const sortedWards = sortWardsNaturally(wards);
    let activeOrder = null;
    if (activeSituation) {
      const activeOrderRaw = await prisma.order.findFirst({
        where: { specialSituationId: activeSituation.id },
        include: {
          readyMadeLines: { include: { ward: true, packetType: true } },
          readyMadeExtras: { include: { standbyExtraItem: true } },
          unmappedPatients: { include: { ward: true, snapshotLine: { include: { ward: true } } } },
          dispatches: { include: { supplier: true } },
        },
        orderBy: { createdAt: 'desc' },
      });
      activeOrder = activeOrderRaw
        ? {
            ...activeOrderRaw,
            unmappedPatients: activeOrderRaw.unmappedPatients.map((u) => ({
              ...u,
              snapshotLine: u.snapshotLine ?? {
                bedLabel: u.bedLabel ?? '',
                dietTypeCode: u.dietTypeCode ?? null,
                ward: u.ward ?? { name: 'Ward' },
              },
            })),
          }
        : null;
    }

    return NextResponse.json({ activeSituation, activeOrder, activeArrangement, wards: sortedWards, history });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/special-situations');
  }
}

const declareSchema = z
  .object({
    reason: z.nativeEnum(SpecialSituationReason),
    reasonText: z.string().trim().max(200).optional().nullable(),
    startsAt: z.string().min(10),
    endsAt: z.string().min(10),
    mealSlots: z.array(z.enum(['DINNER', 'MORNING_MEAL', 'LUNCH'])).min(1, 'Choose at least one meal'),
    wardIds: z.array(z.string()).default([]),
  })
  .superRefine((d, ctx) => {
    if (d.reason === SpecialSituationReason.OTHER && (!d.reasonText || d.reasonText.trim().length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['reasonText'],
        message: OTHER_REQUIRED_MESSAGE,
        params: { appCode: 'OTHER_REQUIRED' },
      });
    }
  });

export async function POST(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'situation:manage');

    const body = parseBody(declareSchema, await req.json());
    const now = new Date();

    // BR-13.3 / TC-CON-01: Must have active standby arrangement
    const arrangement = await prisma.standbyArrangement.findFirst({
      where: { active: true, validFrom: { lte: now }, validTo: { gte: now } },
      include: { vendorSupplier: true, packetTypes: { include: { diets: true } }, extraItems: true },
    });
    if (!arrangement) {
      throw new AppError(
        'NO_ACTIVE_ARRANGEMENT',
        'No active standby ready-made meal arrangement is configured. Ask the Hospital Administrator to set one up in Standby meals.',
        422,
      );
    }

    const startsAt = body.startsAt.includes('T') ? new Date(body.startsAt) : new Date(`${body.startsAt}T00:00:00+05:30`);
    const endsAt = body.endsAt.includes('T') ? new Date(body.endsAt) : new Date(`${body.endsAt}T12:00:00+05:30`);

    // Immediately calculate and prepare the ready-made meal draft order
    const patients = await prisma.patient.findMany({
      where: { dischargedAt: null, lateAdmission: false },
      include: { bed: true, ward: true, dietEntries: { where: { validTo: null }, take: 1 } },
    });

    const patientInputs: PatientDietInput[] = patients.map((p) => {
      const d = p.dietEntries[0];
      return {
        patientId: p.id,
        wardId: p.wardId,
        bedLabel: p.bed.label,
        bhtNo: p.bhtNo,
        ageYears: Number(p.age),
        dietTypeCode: d?.dietTypeCode ?? null,
        portion: (d?.portion ?? PortionType.FULL) as 'FULL' | 'HALF' | 'PAED',
        paedMeasure: d?.paedMeasure ?? null,
        lunchFromHome: d?.lunchFromHome ?? false,
        dinnerFromHome: d?.dinnerFromHome ?? false,
        allFromHome: d?.allFromHome ?? false,
        takesMilk: d?.takesMilk ?? true,
      };
    });

    const packetRules: PacketTypeRule[] = arrangement.packetTypes.map((pt) => ({
      id: pt.id,
      code: pt.code,
      name: pt.name,
      dietTypeCodes: pt.diets.map((d) => d.dietTypeCode),
      mealSlots: pt.mealSlots as SlotCode[],
      portion: pt.portion,
      price: Number(pt.price),
    }));

    const extraRules: StandbyExtraRule[] = arrangement.extraItems.map((ex) => {
      const lower = ex.name.toLowerCase();
      const kind = lower.includes('milk') ? 'MILK' : lower.includes('banana') ? 'BANANA' : lower.includes('tea') ? 'TEA' : 'OTHER';
      return { id: ex.id, name: ex.name, unit: ex.unit, price: Number(ex.price), kind };
    });

    const calc = calculateReadyMadeOrder({
      patients: patientInputs,
      affectedMealSlots: body.mealSlots as SlotCode[],
      affectedWardIds: body.wardIds,
      packetTypes: packetRules,
      extraRules,
    });

    const dietDate = todayColomboDate();
    const count = (await prisma.order.count({ where: { docNo: { startsWith: 'RM/' } } })) + 1;
    const docNo = `RM/${dietDate.slice(0, 4)}/${String(count).padStart(4, '0')}`;

    const patientById = new Map(patients.map((p) => [p.id, p]));

    const result = await prisma.$transaction(async (tx) => {
      const situation = await tx.specialSituation.create({
        data: {
          reason: body.reason,
          reasonText: body.reason === SpecialSituationReason.OTHER ? body.reasonText!.trim() : null,
          startsAt,
          endsAt,
          mealSlots: body.mealSlots,
          wardIds: body.wardIds,
          arrangementId: arrangement.id,
          declaredByUserId: user.id,
        },
      });

      // DEF-DR-03: Never create the normal Window A Snapshot here — keep special situation
      // ready-made orders completely independent from the 12:00 freeze snapshot!
      const orderRaw = await tx.order.create({
        data: {
          docNo,
          type: OrderType.URGENT_READY_MADE,
          snapshotId: null,
          specialSituationId: situation.id,
          dietDate,
          window: OrderWindow.A,
          deliveryAt: new Date(now.getTime() + arrangement.leadTimeHours * 3600 * 1000),
          deliveryPlace: arrangement.deliveryPlace,
          status: OrderStatus.DRAFT,
          readyMadeLines: {
            create: calc.byWardAndMeal.map((l) => ({
              mealSlot: l.mealSlot as MealSlot,
              wardId: l.wardId,
              packetTypeId: l.packetTypeId,
              qty: l.qty,
              unitPrice: l.unitPrice.toNumber(),
            })),
          },
          readyMadeExtras: {
            create: calc.extras.map((e) => ({
              standbyExtraItemId: e.extraId,
              qty: e.qty,
              unitPrice: e.unitPrice.toNumber(),
            })),
          },
          unmappedPatients: {
            create: calc.unmappedPatients
              .map((u) => {
                const pat = patientById.get(u.patientId);
                if (!pat) return null;
                return {
                  patientId: pat.id,
                  wardId: pat.wardId,
                  bedLabel: pat.bed.label,
                  bhtNo: pat.bhtNo,
                  dietTypeCode: pat.dietEntries[0]?.dietTypeCode ?? u.dietTypeCode ?? null,
                };
              })
              .filter((x): x is NonNullable<typeof x> => Boolean(x)),
          },
        },
        include: {
          readyMadeLines: { include: { ward: true, packetType: true } },
          readyMadeExtras: { include: { standbyExtraItem: true } },
          unmappedPatients: { include: { ward: true, snapshotLine: { include: { ward: true } } } },
        },
      });

      const order = {
        ...orderRaw,
        unmappedPatients: orderRaw.unmappedPatients.map((u) => ({
          ...u,
          snapshotLine: u.snapshotLine ?? {
            bedLabel: u.bedLabel ?? '',
            dietTypeCode: u.dietTypeCode ?? null,
            ward: u.ward ?? { name: 'Ward' },
          },
        })),
      };

      await writeAudit({
        userId: user.id,
        action: 'SPECIAL_SITUATION_DECLARED',
        entity: 'SpecialSituation',
        entityId: situation.id,
        after: { reason: body.reason, reasonText: situation.reasonText, mealSlots: body.mealSlots, orderDocNo: docNo },
        tx,
      });

      return { situation, order };
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/special-situations');
  }
}

const patchSchema = z.object({
  id: z.string().min(1),
  end: z.boolean().optional(),
  endsAt: z.string().optional(),
});

export async function PATCH(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'situation:manage');
    const body = parseBody(patchSchema, await req.json());

    const updated = await prisma.$transaction(async (tx) => {
      const s = await tx.specialSituation.update({
        where: { id: body.id },
        data: body.end
          ? { endedAt: new Date(), endedByUserId: user.id }
          : { endsAt: body.endsAt ? new Date(`${body.endsAt}T12:00:00+05:30`) : undefined },
      });
      await writeAudit({
        userId: user.id,
        action: body.end ? 'SPECIAL_SITUATION_ENDED' : 'SPECIAL_SITUATION_EXTENDED',
        entity: 'SpecialSituation',
        entityId: s.id,
        after: { endedAt: s.endedAt, endsAt: s.endsAt },
        tx,
      });
      return s;
    });

    return NextResponse.json({ situation: updated });
  } catch (err) {
    return handleApiError(err, 'PATCH /api/v1/special-situations');
  }
}
