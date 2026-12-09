import { NextRequest, NextResponse } from 'next/server';
import { OrderWindow, WardConfirmStatus } from '@prisma/client';
import { z } from 'zod';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { freezeWindow, getActiveSpecialSituationBanner, getDayVariant } from '@/server/services/day-order.service';
import { getEffectiveOrderSchedule } from '@/server/services/effective-schedule.service';
import { runDietReminders } from '@/server/services/reminders.service';
import { checkWardTally } from '@/domain/tally';
import { todayColomboDate } from '@/lib/time';
import { sortWardsNaturally } from '@/lib/ward-sort';

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'day:view');

    const { searchParams } = new URL(req.url);
    const dietDate = searchParams.get('date') || todayColomboDate();
    const windowParam = (searchParams.get('window') as OrderWindow) || OrderWindow.A;

    const [wards, confirmations, snapshot, reminders, variant, scheduleState, activeSituation] =
      await Promise.all([
        prisma.ward.findMany({
          where: { active: true },
          select: {
            id: true,
            code: true,
            name: true,
            patients: {
              where: { dischargedAt: null },
              select: {
                id: true,
                bhtNo: true,
                fullName: true,
                lateAdmission: true,
                bed: { select: { label: true } },
                dietEntries: { where: { validTo: null }, select: { id: true }, take: 1 },
              },
            },
          },
          orderBy: { code: 'asc' },
        }),
        prisma.wardConfirmation.findMany({
          where: { dietDate, window: windowParam },
          select: { wardId: true, status: true, changesSinceCheck: true },
        }),
        prisma.snapshot.findUnique({
          where: { dietDate_window: { dietDate, window: windowParam } },
          select: {
            id: true,
            frozenAt: true,
            recovered: true,
            orders: { select: { id: true, docNo: true, type: true, status: true } },
          },
        }),
        prisma.dietReminder.findMany({
          where: { dietDate, window: windowParam },
          select: { wardId: true, sentAt: true, missingEmailMOs: true },
        }),
        getDayVariant(dietDate),
        getEffectiveOrderSchedule(),
        getActiveSpecialSituationBanner(),
      ]);

    const orderMode = scheduleState.effective.orderMode;
    const cutoffA = scheduleState.effective.cutoffA;
    const deliveryA = scheduleState.effective.deliveryA;
    const cutoffB = scheduleState.effective.cutoffB;
    const deliveryB = scheduleState.effective.deliveryB;

    const confByWard = new Map(confirmations.map((c) => [c.wardId, c]));
    const remByWard = new Map(reminders.map((r) => [r.wardId, r]));

    let totalMissing = 0;
    const missingPatients: Array<{ id: string; bhtNo: string; fullName: string; wardName: string; bedLabel: string; lateAdmission: boolean }> = [];

    const wardReadiness = sortWardsNaturally(wards).map((w) => {
      const tally = checkWardTally(
        w.patients.map((p) => ({
          patientId: p.id,
          bedLabel: p.bed.label,
          bhtNo: p.bhtNo,
          hasDietOrNd: p.dietEntries.length > 0,
          lateAdmission: p.lateAdmission,
        })),
      );
      totalMissing += tally.missingDietBeds.length;
      for (const p of w.patients) {
        if (p.dietEntries.length === 0) {
          missingPatients.push({
            id: p.id,
            bhtNo: p.bhtNo,
            fullName: p.fullName,
            wardName: w.name,
            bedLabel: p.bed.label,
            lateAdmission: p.lateAdmission,
          });
        }
      }
      const conf = confByWard.get(w.id);
      const rem = remByWard.get(w.id);
      return {
        wardId: w.id,
        code: w.code,
        name: w.name,
        totalPatients: w.patients.length,
        missingDiets: tally.missingDietBeds.length,
        lateAdmissions: tally.lateAdmissionBeds.length,
        status: conf?.status ?? WardConfirmStatus.OPEN,
        changesSinceCheck: conf?.changesSinceCheck ?? 0,
        reminderSentAt: rem?.sentAt ?? null,
        missingEmailMOs: rem?.missingEmailMOs ?? [],
      };
    });

    return NextResponse.json({
      dietDate,
      window: windowParam,
      variant,
      orderMode,
      schedule: { cutoffA, deliveryA, cutoffB, deliveryB },
      totalMissing,
      missingPatients,
      wards: wardReadiness,
      snapshot,
      activeSituation,
    });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/day');
  }
}

const dayActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('confirm_ward'),
    dietDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    window: z.nativeEnum(OrderWindow).default(OrderWindow.A),
    wardId: z.string().min(1),
  }),
  z.object({
    action: z.literal('confirm_wards'),
    dietDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    window: z.nativeEnum(OrderWindow).default(OrderWindow.A),
    wardIds: z.array(z.string().min(1)).min(1),
  }),
  z.object({
    action: z.literal('freeze'),
    dietDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    window: z.nativeEnum(OrderWindow).default(OrderWindow.A),
  }),
  z.object({
    action: z.literal('send_reminders'),
    dietDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    window: z.nativeEnum(OrderWindow).default(OrderWindow.A),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    const body = parseBody(dayActionSchema, await req.json());

    if (body.action === 'confirm_ward') {
      assertCan(user, 'ward:confirm');
      const patients = await prisma.patient.findMany({
        where: { wardId: body.wardId, dischargedAt: null },
        include: { bed: true, dietEntries: { where: { validTo: null }, take: 1 } },
      });
      const tally = checkWardTally(
        patients.map((p) => ({
          patientId: p.id,
          bedLabel: p.bed.label,
          bhtNo: p.bhtNo,
          hasDietOrNd: p.dietEntries.length > 0,
          lateAdmission: p.lateAdmission,
        })),
      );

      const snap = await prisma.snapshot.findUnique({
        where: { dietDate_window: { dietDate: body.dietDate, window: body.window } },
      });

      const nextStatus = snap ? WardConfirmStatus.REVIEWED_AFTER_FREEZE : WardConfirmStatus.CONFIRMED;
      const conf = await prisma.$transaction(async (tx) => {
        const c = await tx.wardConfirmation.upsert({
          where: { dietDate_window_wardId: { dietDate: body.dietDate, window: body.window, wardId: body.wardId } },
          update: {
            status: nextStatus,
            confirmedByUserId: user.id,
            at: new Date(),
            tallyPresent: tally.tallyPresent,
            tallyEntries: tally.tallyEntries,
            changesSinceCheck: 0,
          },
          create: {
            dietDate: body.dietDate,
            window: body.window,
            wardId: body.wardId,
            status: nextStatus,
            confirmedByUserId: user.id,
            tallyPresent: tally.tallyPresent,
            tallyEntries: tally.tallyEntries,
          },
        });
        await writeAudit({
          userId: user.id,
          action: 'WARD_CONFIRMED',
          entity: 'WardConfirmation',
          entityId: c.id,
          after: { wardId: body.wardId, status: nextStatus, tallyPresent: tally.tallyPresent, missing: tally.missingDietBeds.length },
          tx,
        });
        return c;
      });
      return NextResponse.json({ confirmation: conf });
    }

    if (body.action === 'confirm_wards') {
      assertCan(user, 'ward:confirm');
      const uniqueWardIds = Array.from(new Set(body.wardIds));
      const [patients, snap] = await Promise.all([
        prisma.patient.findMany({
          where: { wardId: { in: uniqueWardIds }, dischargedAt: null },
          select: {
            id: true,
            wardId: true,
            bhtNo: true,
            lateAdmission: true,
            bed: { select: { label: true } },
            dietEntries: { where: { validTo: null }, select: { id: true }, take: 1 },
          },
        }),
        prisma.snapshot.findUnique({
          where: { dietDate_window: { dietDate: body.dietDate, window: body.window } },
          select: { id: true },
        }),
      ]);

      const byWard = new Map<string, typeof patients>();
      for (const p of patients) {
        const list = byWard.get(p.wardId) ?? [];
        list.push(p);
        byWard.set(p.wardId, list);
      }

      const nextStatus = snap ? WardConfirmStatus.REVIEWED_AFTER_FREEZE : WardConfirmStatus.CONFIRMED;
      const now = new Date();
      const confirmedCount = await prisma.$transaction(async (tx) => {
        for (const wardId of uniqueWardIds) {
          const wardPatients = byWard.get(wardId) ?? [];
          const tally = checkWardTally(
            wardPatients.map((p) => ({
              patientId: p.id,
              bedLabel: p.bed.label,
              bhtNo: p.bhtNo,
              hasDietOrNd: p.dietEntries.length > 0,
              lateAdmission: p.lateAdmission,
            })),
          );
          await tx.wardConfirmation.upsert({
            where: { dietDate_window_wardId: { dietDate: body.dietDate, window: body.window, wardId } },
            update: {
              status: nextStatus,
              confirmedByUserId: user.id,
              at: now,
              tallyPresent: tally.tallyPresent,
              tallyEntries: tally.tallyEntries,
              changesSinceCheck: 0,
            },
            create: {
              dietDate: body.dietDate,
              window: body.window,
              wardId,
              status: nextStatus,
              confirmedByUserId: user.id,
              tallyPresent: tally.tallyPresent,
              tallyEntries: tally.tallyEntries,
            },
          });
        }
        await writeAudit({
          userId: user.id,
          action: 'WARDS_CONFIRMED_BULK',
          entity: 'WardConfirmation',
          entityId: `${body.dietDate}:${body.window}`,
          after: { count: uniqueWardIds.length, wardIds: uniqueWardIds, status: nextStatus },
          tx,
        });
        return uniqueWardIds.length;
      });
      return NextResponse.json({ confirmedCount });
    }

    if (body.action === 'send_reminders') {
      assertCan(user, 'ward:confirm');
      const sent = await runDietReminders(body.dietDate, body.window, true, {
        actorUserId: user.id,
        trigger: 'MANUAL',
      });
      return NextResponse.json({ sentCount: sent.length, reminders: sent });
    }

    // action === 'freeze'
    assertCan(user, 'day:freeze-manual');
    const frozen = await freezeWindow({
      dietDate: body.dietDate,
      window: body.window,
      recovered: false,
      actorUserId: user.id,
    });
    return NextResponse.json(frozen);
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/day');
  }
}
