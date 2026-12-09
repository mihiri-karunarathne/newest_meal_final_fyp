import { NextRequest, NextResponse } from 'next/server';
import { EmailStatus, Role } from '@prisma/client';
import { z } from 'zod';
import { hashPassword, requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { AppError } from '@/lib/errors';
import { generateTemporaryPassword } from '@/server/crypto';
import { OTHER_REQUIRED_MESSAGE } from '@/domain/other-choice';
import { formatRoleLabel } from '@/lib/role-labels';
import { sendAccountTempPasswordEmail } from '@/server/services/users.service';

const editUserSchema = z
  .object({
    username: z.string().optional(),
    fullName: z.string().trim().min(2, 'Enter the staff member’s full name').max(100),
    designation: z.string().trim().max(100).optional().nullable(),
    designationOther: z.string().trim().max(100).optional().nullable(),
    email: z.string().trim().toLowerCase().email('Enter a valid email address'),
    phone: z.string().trim().max(30).optional().nullable(),
    roles: z.array(z.nativeEnum(Role)).min(1, 'Select at least one designation'),
    wardIds: z.array(z.string().min(1)).default([]),
  })
  .superRefine((d, ctx) => {
    if (d.designation === 'OTHER' && (!d.designationOther || d.designationOther.trim().length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['designationOther'],
        message: OTHER_REQUIRED_MESSAGE,
        params: { appCode: 'OTHER_REQUIRED' },
      });
    }
    const needsWards =
      d.roles.includes(Role.MO) ||
      d.roles.includes(Role.NO) ||
      d.roles.includes(Role.NUTRITION_MO);
    if (needsWards && d.wardIds.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['wardIds'],
        message: 'Select at least one ward for a Medical Officer, Nutrition Clinical Officer, or Nursing Officer.',
      });
    }
  });

const userActionSchema = z
  .discriminatedUnion('action', [
    z.object({
      action: z.literal('deactivate'),
      reason: z.string().trim().min(2, 'Choose a reason for deactivating this account').max(200),
      reasonOther: z.string().trim().max(200).optional().nullable(),
    }),
    z.object({ action: z.literal('reactivate') }),
    z.object({ action: z.literal('unlock') }),
    z.object({ action: z.literal('reset_password') }),
    z.object({ action: z.literal('resend_email') }),
  ])
  .superRefine((d, ctx) => {
    if (
      d.action === 'deactivate' &&
      d.reason === 'OTHER' &&
      (!d.reasonOther || d.reasonOther.trim().length < 3)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['reasonOther'],
        message: OTHER_REQUIRED_MESSAGE,
        params: { appCode: 'OTHER_REQUIRED' },
      });
    }
  });

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireSessionUser();
    assertCan(actor, 'admin:manage');
    const { id } = await params;

    const existing = await prisma.user.findUnique({
      where: { id },
      include: { roles: true, wards: true },
    });
    if (!existing) throw new AppError('NOT_FOUND', 'User not found.', 404);

    const raw = (await req.json()) as Record<string, unknown>;
    if (
      typeof raw.username === 'string' &&
      raw.username.trim().toLowerCase() !== existing.username
    ) {
      throw new AppError('RULE', 'Username cannot be changed.', 422, 'username');
    }

    const body = parseBody(editUserSchema, raw);
    const derivedDesignation = body.roles.map((r) => formatRoleLabel(r)).join(', ');
    const finalDesignation =
      body.designation === 'OTHER'
        ? body.designationOther!.trim()
        : body.designation?.trim() || derivedDesignation;
    const needsWards =
      body.roles.includes(Role.MO) ||
      body.roles.includes(Role.NO) ||
      body.roles.includes(Role.NUTRITION_MO);
    const wardIds = needsWards ? [...new Set(body.wardIds)] : [];

    // Guard: cannot strip ADMIN role from the last active Hospital Administrator
    const wasAdmin = existing.roles.some((r) => r.role === Role.ADMIN);
    const stillAdmin = body.roles.includes(Role.ADMIN);
    if (wasAdmin && !stillAdmin && existing.active) {
      const activeAdminCount = await prisma.user.count({
        where: { active: true, roles: { some: { role: Role.ADMIN } } },
      });
      if (activeAdminCount <= 1) {
        throw new AppError(
          'VALIDATION',
          'At least one active Hospital Administrator is required.',
          422,
          'roles',
        );
      }
    }

    // Check email uniqueness excluding this user
    const dupEmail = await prisma.user.findFirst({
      where: {
        id: { not: existing.id },
        email: { equals: body.email, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (dupEmail) {
      throw new AppError('CONFLICT', 'Another account already uses this email address.', 409, 'email');
    }

    const beforeSnapshot = {
      fullName: existing.fullName,
      designation: existing.designation,
      email: existing.email,
      phone: existing.phone,
      roles: existing.roles.map((r) => r.role),
      wardIds: existing.wards.map((w) => w.wardId),
    };

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: existing.id },
        data: {
          fullName: body.fullName,
          designation: finalDesignation,
          email: body.email,
          phone: body.phone?.trim() || null,
        },
      });
      await tx.userRole.deleteMany({ where: { userId: existing.id } });
      await tx.userRole.createMany({
        data: body.roles.map((role) => ({ userId: existing.id, role })),
      });
      await tx.userWard.deleteMany({ where: { userId: existing.id } });
      if (wardIds.length > 0) {
        await tx.userWard.createMany({
          data: wardIds.map((wardId) => ({ userId: existing.id, wardId })),
        });
      }
      await writeAudit({
        userId: actor.id,
        action: 'USER_UPDATED',
        entity: 'User',
        entityId: existing.id,
        before: beforeSnapshot,
        after: {
          fullName: body.fullName,
          designation: finalDesignation,
          email: body.email,
          phone: body.phone?.trim() || null,
          roles: body.roles,
          wardIds,
        },
        tx,
      });
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err, 'PATCH /api/v1/users/[id]');
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireSessionUser();
    assertCan(actor, 'admin:manage');
    const { id } = await params;

    const target = await prisma.user.findUnique({
      where: { id },
      include: { roles: true },
    });
    if (!target) throw new AppError('NOT_FOUND', 'User not found.', 404);

    const body = parseBody(userActionSchema, await req.json());
    const now = new Date();

    if (body.action === 'deactivate') {
      if (target.id === actor.id) {
        throw new AppError(
          'VALIDATION',
          'At least one active Hospital Administrator is required. You cannot deactivate your own account.',
          422,
        );
      }
      const isAdmin = target.roles.some((r) => r.role === Role.ADMIN);
      if (isAdmin && target.active) {
        const activeAdmins = await prisma.user.count({
          where: { active: true, roles: { some: { role: Role.ADMIN } } },
        });
        if (activeAdmins <= 1) {
          throw new AppError(
            'VALIDATION',
            'At least one active Hospital Administrator is required.',
            422,
          );
        }
      }
      const reasonText =
        body.reason === 'OTHER' ? `Other: ${body.reasonOther!.trim()}` : body.reason;

      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: target.id },
          data: {
            active: false,
            deactivatedAt: now,
            deactivatedById: actor.id,
            deactivationReason: reasonText,
          },
        });
        await tx.userSession.deleteMany({ where: { userId: target.id } });
        await writeAudit({
          userId: actor.id,
          action: 'USER_DEACTIVATED',
          entity: 'User',
          entityId: target.id,
          before: { active: target.active },
          after: { active: false, reason: reasonText },
          tx,
        });
      });

      return NextResponse.json({ ok: true, message: `${target.fullName} has been deactivated.` });
    }

    if (body.action === 'reactivate') {
      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: target.id },
          data: {
            active: true,
            deactivatedAt: null,
            deactivatedById: null,
            deactivationReason: null,
            failedLoginCount: 0,
            lockedUntil: null,
          },
        });
        await writeAudit({
          userId: actor.id,
          action: 'USER_REACTIVATED',
          entity: 'User',
          entityId: target.id,
          before: { active: target.active },
          after: { active: true },
          tx,
        });
      });
      return NextResponse.json({ ok: true, message: `${target.fullName} is active again.` });
    }

    if (body.action === 'unlock') {
      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: target.id },
          data: { failedLoginCount: 0, lockedUntil: null },
        });
        await writeAudit({
          userId: actor.id,
          action: 'USER_UNLOCKED',
          entity: 'User',
          entityId: target.id,
          before: { failedLoginCount: target.failedLoginCount, lockedUntil: target.lockedUntil },
          after: { failedLoginCount: 0, lockedUntil: null },
          tx,
        });
      });
      return NextResponse.json({ ok: true, message: `${target.fullName} has been unlocked.` });
    }

    // reset_password OR resend_email
    if (!target.email) {
      throw new AppError('VALIDATION', 'This user has no email address on file. Edit the account to add one first.', 422);
    }

    const isInitialResend = body.action === 'resend_email' && !target.lastLoginAt;
    const emailCode: 'E-14' | 'E-15' = isInitialResend ? 'E-14' : 'E-15';
    const expiryHours = isInitialResend ? 72 : 24;
    const tempPassword = generateTemporaryPassword(12);
    const pwHash = await hashPassword(tempPassword);
    const expiresAt = new Date(now.getTime() + expiryHours * 60 * 60 * 1000);

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: target.id },
        data: {
          passwordHash: pwHash,
          mustChangePassword: true,
          tempPasswordExpiresAt: expiresAt,
          accountEmailFailed: false,
          failedLoginCount: 0,
          lockedUntil: null,
        },
      });
      await tx.userSession.deleteMany({ where: { userId: target.id } });
      await writeAudit({
        userId: actor.id,
        action: body.action === 'reset_password' ? 'USER_PASSWORD_RESET' : 'USER_ACCOUNT_EMAIL_RESENT',
        entity: 'User',
        entityId: target.id,
        after: { emailCode, expiresAt: expiresAt.toISOString() },
        tx,
      });
    });

    const mailRes = await sendAccountTempPasswordEmail({
      emailCode,
      userId: target.id,
      toEmail: target.email,
      fullName: target.fullName,
      username: target.username,
      tempPassword,
      expiresAt,
      resetAt: now,
    });

    const emailSent = mailRes.status === EmailStatus.SENT;
    if (!emailSent) {
      await prisma.user.update({
        where: { id: target.id },
        data: { accountEmailFailed: true },
      });
    }

    return NextResponse.json({
      ok: true,
      emailSent,
      message: emailSent
        ? body.action === 'reset_password'
          ? `Password reset. A new temporary password was emailed to ${target.email}.`
          : `Sign-in details resent to ${target.email}.`
        : 'Password updated, but email not sent — use Resend to try again.',
    });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/users/[id]');
  }
}
