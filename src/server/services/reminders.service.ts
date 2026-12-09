import { EmailKind, EmailStatus, OrderWindow, Role } from '@prisma/client';
import { prisma } from '../db';
import { writeAudit } from '../audit';
import { sendDietDeskEmail } from '../email/mailer';
import { formatHHmm12h, getEffectiveOrderSchedule } from './effective-schedule.service';

export interface RunDietRemindersOptions {
  actorUserId?: string | null;
  trigger?: 'CRON' | 'MANUAL';
}

/**
 * E-01 Diet reminder before cut-off (BR-11, TC-REM-01..05).
 * Checks every active ward for present patients without an active diet (excl. late admissions).
 * Sends one email per assigned MO per window containing bed + BHT ONLY (no patient names).
 * Writes one AuditLog row per run (DEF-DR-01) in the same transaction as the reminder records.
 */
export async function runDietReminders(
  dietDate: string,
  window: OrderWindow,
  forceResend = false,
  options?: RunDietRemindersOptions,
) {
  const schedule = await getEffectiveOrderSchedule();
  const cutoffHHmm =
    window === OrderWindow.B ? schedule.effective.cutoffB : schedule.effective.cutoffA;
  const cutoffLabel = formatHHmm12h(cutoffHHmm);
  const windowMeals =
    window === OrderWindow.B ? "today's lunch" : "evening tea, dinner and tomorrow's morning tea";
  const appUrl =
    process.env.APP_URL ||
    (process.env.VERCEL ? 'https://newest-meal-final-fyp.vercel.app' : 'http://localhost:3000');

  const wards = await prisma.ward.findMany({ where: { active: true } });
  const pendingUpserts: Array<{
    wardId: string;
    wardCode: string;
    recipientUserIds: string[];
    missingEmailMOs: string[];
    overallStatus: EmailStatus;
    bedsPayload: Array<{ patientId: string; bedLabel: string; bhtNo: string; outcome: string }>;
  }> = [];

  for (const ward of wards) {
    const alreadySent = await prisma.dietReminder.findUnique({
      where: { dietDate_window_wardId: { dietDate, window, wardId: ward.id } },
    });
    if (alreadySent && !forceResend) continue;

    const patients = await prisma.patient.findMany({
      where: { wardId: ward.id, dischargedAt: null, lateAdmission: false },
      include: {
        bed: true,
        dietEntries: { where: { validTo: null }, take: 1 },
      },
    });

    const missing = patients.filter((p) => p.dietEntries.length === 0);
    if (missing.length === 0) continue;

    // Find ONLY the Medical Officers explicitly assigned to THIS ward (never all doctors)
    const wardMos = await prisma.user.findMany({
      where: {
        active: true,
        roles: { some: { role: Role.MO } },
        wards: { some: { wardId: ward.id } },
      },
      include: {
        wards: { select: { wardId: true } },
      },
    });
    const mos = wardMos.filter((u) => u.wards.some((w) => w.wardId === ward.id));

    // Also notify Nutrition Clinical Officers assigned to THIS ward ONLY for patients referred to them
    const missingReferred = missing.filter((p) => p.referredToNutritionMo);
    const wardNutritionMos =
      missingReferred.length > 0
        ? (
            await prisma.user.findMany({
              where: {
                active: true,
                roles: { some: { role: Role.NUTRITION_MO } },
                wards: { some: { wardId: ward.id } },
              },
              include: { wards: { select: { wardId: true } } },
            })
          ).filter((u) => u.wards.some((w) => w.wardId === ward.id))
        : [];

    const recipientUserIds: string[] = [];
    const missingEmailMOs: string[] = [];
    let overallStatus: EmailStatus = EmailStatus.SENT;
    const sentToIds = new Set<string>();

    for (const mo of mos) {
      recipientUserIds.push(mo.id);
      sentToIds.add(mo.id);
      if (!mo.email) {
        missingEmailMOs.push(mo.fullName);
        continue;
      }

      const res = await sendDietDeskEmail({
        emailCode: 'E-01',
        kind: EmailKind.REMINDER,
        to: [mo.email],
        subject: `${ward.name}: ${missing.length} patient${missing.length === 1 ? '' : 's'} need${missing.length === 1 ? 's' : ''} a diet before ${cutoffLabel}`,
        titleLine: `${ward.name}: ${missing.length} bed${missing.length === 1 ? '' : 's'} without a diet`,
        greeting: `Dear ${mo.fullName},`,
        introText: `The order for ${windowMeals} closes at ${cutoffLabel} (${cutoffHHmm}) today. These beds in ${ward.name} have no diet yet:`,
        table: {
          headers: ['Bed', 'BHT number'],
          rows: missing.map((p) => [p.bed.label, p.bhtNo]), // STRICT: NO PATIENT NAMES (15_SECURITY)
        },
        actionButton: { label: `Open ${ward.name}`, href: `${appUrl}/ward?ward=${ward.id}` },
        closingText: `Diets not entered by ${cutoffLabel} are not ordered, and the patient gets no hospital meal from this order. A diet entered later applies to the next order.`,
        relatedId: ward.id,
      });

      if (res.status === EmailStatus.FAILED) {
        overallStatus = EmailStatus.FAILED;
      }
    }

    for (const nmo of wardNutritionMos) {
      if (sentToIds.has(nmo.id)) continue;
      recipientUserIds.push(nmo.id);
      if (!nmo.email) {
        missingEmailMOs.push(nmo.fullName);
        continue;
      }
      const res = await sendDietDeskEmail({
        emailCode: 'E-01',
        kind: EmailKind.REMINDER,
        to: [nmo.email],
        subject: `${ward.name}: ${missingReferred.length} referred patient${missingReferred.length === 1 ? '' : 's'} need${missingReferred.length === 1 ? 's' : ''} a diet before ${cutoffLabel}`,
        titleLine: `${ward.name}: ${missingReferred.length} referred bed${missingReferred.length === 1 ? '' : 's'} without a diet`,
        greeting: `Dear ${nmo.fullName},`,
        introText: `The order for ${windowMeals} closes at ${cutoffLabel} (${cutoffHHmm}) today. These patients referred to the Nutrition Clinical Officer in ${ward.name} have no diet yet:`,
        table: {
          headers: ['Bed', 'BHT number'],
          rows: missingReferred.map((p) => [p.bed.label, p.bhtNo]),
        },
        actionButton: { label: `Open ${ward.name}`, href: `${appUrl}/ward?ward=${ward.id}` },
        closingText: `Diets not entered by ${cutoffLabel} are not ordered, and the patient gets no hospital meal from this order.`,
        relatedId: ward.id,
      });
      if (res.status === EmailStatus.FAILED) {
        overallStatus = EmailStatus.FAILED;
      }
    }

    const bedsPayload = missing.map((p) => ({
      patientId: p.id,
      bedLabel: p.bed.label,
      bhtNo: p.bhtNo,
      outcome: 'PENDING',
    }));

    pendingUpserts.push({
      wardId: ward.id,
      wardCode: ward.code,
      recipientUserIds,
      missingEmailMOs,
      overallStatus,
      bedsPayload,
    });
  }

  // Persist reminder records and AuditLog together in one transaction (DEF-DR-01; no patient names)
  const results = await prisma.$transaction(async (tx) => {
    const saved = [];
    for (const item of pendingUpserts) {
      const record = await tx.dietReminder.upsert({
        where: { dietDate_window_wardId: { dietDate, window, wardId: item.wardId } },
        update: {
          sentAt: new Date(),
          recipientUserIds: item.recipientUserIds,
          missingEmailMOs: item.missingEmailMOs,
          emailStatus: item.overallStatus,
          beds: item.bedsPayload,
        },
        create: {
          dietDate,
          window,
          wardId: item.wardId,
          recipientUserIds: item.recipientUserIds,
          missingEmailMOs: item.missingEmailMOs,
          emailStatus: item.overallStatus,
          beds: item.bedsPayload,
        },
      });
      saved.push(record);
    }

    await writeAudit({
      userId: options?.actorUserId ?? null,
      action: 'DIET_REMINDERS_SENT',
      entity: 'DietReminder',
      entityId: `${dietDate}:${window}`,
      after: {
        dietDate,
        window,
        trigger: options?.trigger ?? 'CRON',
        sentCount: saved.length,
        wardIds: pendingUpserts.map((p) => p.wardId),
        wardCodes: pendingUpserts.map((p) => p.wardCode),
      },
      tx,
    });

    return saved;
  });

  return results;
}
