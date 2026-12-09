import { NextRequest, NextResponse } from 'next/server';
import { Audience, DietVariant, EmailKind, Role } from '@prisma/client';
import { z } from 'zod';
import { hashPassword, requireSessionUser, validatePasswordStrength } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { encryptSecret } from '@/server/crypto';
import { handleApiError, parseBody } from '@/server/http';
import { AppError } from '@/lib/errors';
import { canConfirmScaleStep2 } from '@/domain/separation';
import { sendDietDeskEmail } from '@/server/email/mailer';
import { formatColomboDateTime } from '@/lib/time';
import { sortWardsNaturally } from '@/lib/ward-sort';
import {
  getNoAgreementConfirmPreview,
  NO_AGREEMENT_SETTING_KEY,
} from '@/server/services/item-availability.service';
import { getEffectiveOrderSchedule } from '@/server/services/effective-schedule.service';

export async function GET() {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'admin:manage');

    const [hospital, wards, users, suppliers, standbyArrangements, smtpConfig, scaleVersion, weeklyProgramme, settings, auditLogs, noAgreementPreview, effectiveSchedule] =
      await Promise.all([
        prisma.hospital.findFirst(),
        prisma.ward.findMany({
          include: {
            _count: {
              select: {
                beds: true,
                patients: { where: { dischargedAt: null } },
              },
            },
          },
          orderBy: { code: 'asc' },
        }),
        prisma.user.findMany({
          select: {
            id: true,
            username: true,
            fullName: true,
            designation: true,
            email: true,
            active: true,
            roles: true,
            wards: { include: { ward: true } },
          },
          orderBy: { username: 'asc' },
        }),
        prisma.supplier.findMany({ include: { foodGroups: { include: { foodGroup: true } } }, orderBy: { name: 'asc' } }),
        prisma.standbyArrangement.findMany({
          include: {
            vendorSupplier: true,
            packetTypes: { include: { diets: { include: { dietType: true } } } },
            extraItems: true,
          },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.smtpConfig.findFirst({
          select: { id: true, host: true, port: true, secure: true, username: true, fromAddress: true, replyTo: true, lastTestAt: true, lastTestSuccess: true },
        }),
        prisma.scaleVersion.findFirst({
          where: { active: true },
          include: {
            verifications: { include: { user: { select: { id: true, fullName: true } } } },
            scaleLines: { take: 60, orderBy: [{ dietTypeCode: 'asc' }, { itemName: 'asc' }] },
          },
        }),
        prisma.weeklyProgramme.findMany({ orderBy: [{ audience: 'asc' }, { weekday: 'asc' }] }),
        prisma.setting.findMany({
          orderBy: [{ key: 'asc' }, { version: 'desc' }],
          distinct: ['key'],
          select: { key: true, value: true },
        }),
        prisma.auditLog.findMany({
          select: {
            id: true,
            at: true,
            action: true,
            entity: true,
            user: { select: { fullName: true, username: true } },
          },
          orderBy: { at: 'desc' },
          take: 40,
        }),
        getNoAgreementConfirmPreview(),
        getEffectiveOrderSchedule(),
      ]);

    const latestSettings: Record<string, unknown> = {};
    for (const s of settings) {
      if (!(s.key in latestSettings)) latestSettings[s.key] = s.value;
    }

    return NextResponse.json({
      hospital,
      wards: sortWardsNaturally(wards),
      users,
      suppliers,
      standbyArrangements,
      smtpConfig,
      scaleVersion,
      weeklyProgramme,
      settings: latestSettings,
      noAgreementPreview,
      effectiveSchedule,
      auditLogs,
    });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/admin');
  }
}

const adminActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('save_settings'),
    orderMode: z.enum(['ONE_ORDER', 'TWO_ORDERS']),
    cutoffA: z.string(),
    deliveryA: z.string(),
    cutoffB: z.string(),
    deliveryB: z.string(),
    dietReminderMinutes: z.coerce.number().int().min(5).max(60),
    mealLateAfterMinutes: z.coerce.number().int().min(5).max(120),
    patientProgramme: z.array(z.nativeEnum(DietVariant)).length(7).optional(),
    employeeProgramme: z.array(z.nativeEnum(DietVariant)).length(7).optional(),
  }),
  z.object({
    action: z.literal('test_smtp'),
    toEmail: z.string().email('Enter a valid email address'),
    host: z.string().optional(),
    port: z.coerce.number().int().optional(),
    fromAddress: z.string().email().optional(),
    password: z.string().optional(),
  }),
  z.object({
    action: z.literal('verify_scale'),
    scaleVersionId: z.string().min(1),
    dietTypeCode: z.string().min(2),
  }),
  z.object({
    action: z.literal('toggle_no_agreement_block'),
    enabled: z.boolean(),
  }),
  z.object({
    action: z.literal('create_user'),
    username: z.string().trim().min(3).max(40),
    fullName: z.string().trim().min(2).max(100),
    designation: z.string().trim().min(2).max(100),
    email: z.string().email().optional().or(z.literal('')),
    password: z.string().min(10),
    roles: z.array(z.nativeEnum(Role)).min(1),
    wardIds: z.array(z.string()).default([]),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    const body = parseBody(adminActionSchema, await req.json());

    if (body.action === 'verify_scale') {
      assertCan(user, 'scale:verify');
      const existing = await prisma.scaleVerification.findMany({
        where: { scaleVersionId: body.scaleVersionId, dietTypeCode: body.dietTypeCode },
      });
      const step1 = existing.find((e) => e.step === 1);
      if (!step1) {
        const v1 = await prisma.scaleVerification.create({
          data: { scaleVersionId: body.scaleVersionId, dietTypeCode: body.dietTypeCode, step: 1, userId: user.id },
        });
        await writeAudit({ userId: user.id, action: 'SCALE_VERIFIED_STEP1', entity: 'ScaleVerification', entityId: v1.id });
        return NextResponse.json({ verification: v1, step: 1 });
      }
      const sep = canConfirmScaleStep2(user.id, step1.userId);
      if (!sep.allowed) {
        throw new AppError('SEPARATION_OF_DUTIES', sep.message!, 403);
      }
      const v2 = await prisma.scaleVerification.upsert({
        where: { scaleVersionId_dietTypeCode_step: { scaleVersionId: body.scaleVersionId, dietTypeCode: body.dietTypeCode, step: 2 } },
        update: { userId: user.id, at: new Date() },
        create: { scaleVersionId: body.scaleVersionId, dietTypeCode: body.dietTypeCode, step: 2, userId: user.id },
      });
      await prisma.scaleLine.updateMany({
        where: { scaleVersionId: body.scaleVersionId, dietTypeCode: body.dietTypeCode, verifyStatus: 'TRANSCRIBED_VERIFY' },
        data: { verifyStatus: 'VERIFIED' },
      });
      await writeAudit({ userId: user.id, action: 'SCALE_VERIFIED_STEP2', entity: 'ScaleVerification', entityId: v2.id });
      return NextResponse.json({ verification: v2, step: 2 });
    }

    assertCan(user, 'admin:manage');

    if (body.action === 'toggle_no_agreement_block') {
      const preview = await getNoAgreementConfirmPreview();
      const prevEnabled = preview.enabled;
      await prisma.$transaction(async (tx) => {
        const latest = await tx.setting.findFirst({
          where: { key: NO_AGREEMENT_SETTING_KEY },
          orderBy: { version: 'desc' },
        });
        await tx.setting.create({
          data: {
            key: NO_AGREEMENT_SETTING_KEY,
            value: body.enabled ? 'true' : 'false',
            version: (latest?.version ?? 0) + 1,
            changedByUserId: user.id,
          },
        });
        await writeAudit({
          userId: user.id,
          action: 'SETTING_NO_AGREEMENT_BLOCK_CHANGED',
          entity: 'Setting',
          entityId: NO_AGREEMENT_SETTING_KEY,
          before: { enabled: prevEnabled },
          after: {
            enabled: body.enabled,
            uncoveredGroupCount: preview.uncoveredGroups.length,
            uncoveredItemCount: preview.uncoveredItems.length,
          },
          tx,
        });
      });
      const updatedPreview = await getNoAgreementConfirmPreview();
      return NextResponse.json({ ok: true, enabled: body.enabled, noAgreementPreview: updatedPreview });
    }

    if (body.action === 'test_smtp') {
      if (body.host && body.port && body.fromAddress) {
        const existing = await prisma.smtpConfig.findFirst();
        const data = {
          host: body.host,
          port: body.port,
          fromAddress: body.fromAddress,
          ...(body.password ? { passwordEnc: encryptSecret(body.password) } : {}),
        };
        if (existing) {
          await prisma.smtpConfig.update({ where: { id: existing.id }, data });
        } else {
          await prisma.smtpConfig.create({ data });
        }
      }
      const cfg = await prisma.smtpConfig.findFirst();
      const hospital = await prisma.hospital.findFirst();
      const res = await sendDietDeskEmail({
        emailCode: 'E-07',
        kind: EmailKind.ALERT,
        to: [body.toEmail],
        subject: `DietDesk test email — ${hospital?.name || 'Base Hospital'}`,
        titleLine: 'Test email from DietDesk',
        introText: 'This is a test from DietDesk. If you can read this, email sending works.',
        facts: [
          { label: 'Mail server', value: cfg?.host || process.env.SMTP_HOST || 'localhost' },
          { label: 'Sent', value: formatColomboDateTime(new Date()) },
          { label: 'From', value: cfg?.fromAddress || process.env.SMTP_FROM || 'dietdesk@hospital.local' },
        ],
      });
      if (cfg) {
        await prisma.smtpConfig.update({
          where: { id: cfg.id },
          data: { lastTestAt: new Date(), lastTestSuccess: res.status === 'SENT' },
        });
      }
      return NextResponse.json({ result: res });
    }

    if (body.action === 'create_user') {
      if (body.roles.includes(Role.MO) && !body.email) {
        throw new AppError('VALIDATION', 'Medical Officers must have an email address for diet reminders.', 400, 'email');
      }
      validatePasswordStrength(body.password);
      const pwHash = await hashPassword(body.password);
      const created = await prisma.$transaction(async (tx) => {
        const u = await tx.user.create({
          data: {
            username: body.username.toLowerCase(),
            fullName: body.fullName,
            designation: body.designation,
            email: body.email || null,
            passwordHash: pwHash,
            mustChangePassword: true,
            roles: { create: body.roles.map((role) => ({ role })) },
            wards: { create: body.wardIds.map((wardId) => ({ wardId })) },
          },
        });
        await writeAudit({
          userId: user.id,
          action: 'USER_CREATED',
          entity: 'User',
          entityId: u.id,
          after: { username: u.username, roles: body.roles },
          tx,
        });
        return u;
      });
      return NextResponse.json({ user: { id: created.id, username: created.username } }, { status: 201 });
    }

    // save_settings — prevent conflict while floating Demo time slot is active
    const currentSchedule = await getEffectiveOrderSchedule();
    if (currentSchedule.demoEnabled) {
      throw new AppError(
        'CONFLICT',
        'Demo time slot is currently active. Switch back to the Admin time slot before editing Administrator time settings.',
        409,
      );
    }

    const updates: Array<[string, string]> = [
      ['order_mode', body.orderMode],
      ['window_A_cutoff', body.cutoffA],
      ['window_A_delivery', body.deliveryA],
      ['window_B_cutoff', body.cutoffB],
      ['window_B_delivery', body.deliveryB],
      ['diet_reminder_minutes', String(body.dietReminderMinutes)],
      ['meal_late_after_minutes', String(body.mealLateAfterMinutes)],
    ];

    await prisma.$transaction(async (tx) => {
      for (const [key, value] of updates) {
        const latest = await tx.setting.findFirst({ where: { key }, orderBy: { version: 'desc' } });
        await tx.setting.create({
          data: {
            key,
            value,
            version: (latest?.version ?? 0) + 1,
            changedByUserId: user.id,
          },
        });
      }
      if (body.patientProgramme) {
        for (let d = 0; d < 7; d++) {
          await tx.weeklyProgramme.create({
            data: { audience: Audience.PATIENT, weekday: d, variant: body.patientProgramme[d]!, setByUserId: user.id },
          });
        }
      }
      if (body.employeeProgramme) {
        for (let d = 0; d < 7; d++) {
          await tx.weeklyProgramme.create({
            data: { audience: Audience.EMPLOYEE, weekday: d, variant: body.employeeProgramme[d]!, setByUserId: user.id },
          });
        }
      }
      await writeAudit({
        userId: user.id,
        action: 'SETTINGS_UPDATED',
        entity: 'Setting',
        entityId: 'times-and-orders',
        after: { orderMode: body.orderMode, cutoffA: body.cutoffA, dietReminderMinutes: body.dietReminderMinutes },
        tx,
      });
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/admin');
  }
}
