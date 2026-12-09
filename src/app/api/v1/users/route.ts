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
import { formatDesignation, formatRoleLabel } from '@/lib/role-labels';
import { sortWardsNaturally } from '@/lib/ward-sort';
import {
  computeStaffStatus,
  sendAccountTempPasswordEmail,
  STAFF_STATUS_LABELS,
} from '@/server/services/users.service';

const USERNAME_RE = /^[a-z0-9.]{3,30}$/;

const createUserSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Enter the staff member’s full name').max(100),
    designation: z.string().trim().max(100).optional().nullable(),
    designationOther: z.string().trim().max(100).optional().nullable(),
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(
        USERNAME_RE,
        'Username must be 3–30 characters using lowercase letters, numbers, and dots only.',
      ),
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

export async function GET(req: NextRequest) {
  try {
    const actor = await requireSessionUser();
    assertCan(actor, 'admin:manage');

    const { searchParams } = new URL(req.url);
    const q = (searchParams.get('q') || '').trim().toLowerCase();
    const roleFilter = searchParams.get('role')?.trim() || '';
    const statusFilter = searchParams.get('status')?.trim() || '';

    const [users, wards] = await Promise.all([
      prisma.user.findMany({
        select: {
          id: true,
          username: true,
          fullName: true,
          designation: true,
          email: true,
          phone: true,
          active: true,
          mustChangePassword: true,
          tempPasswordExpiresAt: true,
          accountEmailFailed: true,
          failedLoginCount: true,
          lockedUntil: true,
          lastLoginAt: true,
          deactivatedAt: true,
          deactivationReason: true,
          createdAt: true,
          roles: { select: { role: true } },
          wards: { select: { wardId: true, ward: { select: { id: true, code: true, name: true } } } },
        },
        orderBy: [{ active: 'desc' }, { fullName: 'asc' }],
      }),
      prisma.ward.findMany({
        where: { active: true },
        select: { id: true, code: true, name: true },
        orderBy: { code: 'asc' },
      }),
    ]);

    const mapped = users
      .map((u) => {
        const roles = u.roles.map((r) => r.role);
        const status = computeStaffStatus({
          active: u.active,
          lockedUntil: u.lockedUntil,
          mustChangePassword: u.mustChangePassword,
          lastLoginAt: u.lastLoginAt,
        });
        return {
          id: u.id,
          username: u.username,
          fullName: u.fullName,
          designation: formatDesignation(u.designation, roles),
          rawDesignation: u.designation,
          email: u.email,
          phone: u.phone,
          active: u.active,
          mustChangePassword: u.mustChangePassword,
          tempPasswordExpiresAt: u.tempPasswordExpiresAt?.toISOString() ?? null,
          accountEmailFailed: u.accountEmailFailed,
          failedLoginCount: u.failedLoginCount,
          lockedUntil: u.lockedUntil?.toISOString() ?? null,
          lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
          deactivatedAt: u.deactivatedAt?.toISOString() ?? null,
          deactivationReason: u.deactivationReason,
          status,
          statusLabel: STAFF_STATUS_LABELS[status],
          roles,
          wards: u.wards.map((w) => w.ward),
        };
      })
      .filter((u) => {
        if (roleFilter && !u.roles.includes(roleFilter as Role)) return false;
        if (statusFilter && u.status !== statusFilter) return false;
        if (q) {
          const hay = `${u.fullName} ${u.username} ${u.email ?? ''} ${u.designation}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

    return NextResponse.json({ users: mapped, wards: sortWardsNaturally(wards) });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/users');
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireSessionUser();
    assertCan(actor, 'admin:manage');

    const body = parseBody(createUserSchema, await req.json());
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

    // Check uniqueness of username and email (case-insensitive)
    const [existingUname, existingEmail] = await Promise.all([
      prisma.user.findUnique({ where: { username: body.username }, select: { id: true } }),
      prisma.user.findFirst({
        where: { email: { equals: body.email, mode: 'insensitive' } },
        select: { id: true },
      }),
    ]);
    if (existingUname) {
      throw new AppError('CONFLICT', 'That username is already taken.', 409, 'username');
    }
    if (existingEmail) {
      throw new AppError('CONFLICT', 'An account with this email address already exists.', 409, 'email');
    }

    const tempPassword = generateTemporaryPassword(12);
    const pwHash = await hashPassword(tempPassword);
    const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000); // 72 hours (C-14.1)

    const created = await prisma.$transaction(async (tx) => {
      const u = await tx.user.create({
        data: {
          username: body.username,
          fullName: body.fullName,
          designation: finalDesignation,
          email: body.email,
          phone: body.phone?.trim() || null,
          passwordHash: pwHash,
          mustChangePassword: true,
          tempPasswordExpiresAt: expiresAt,
          accountEmailFailed: false,
          active: true,
          roles: { create: body.roles.map((role) => ({ role })) },
          wards: { create: wardIds.map((wardId) => ({ wardId })) },
        },
        select: {
          id: true,
          username: true,
          fullName: true,
          designation: true,
          email: true,
          phone: true,
          active: true,
          mustChangePassword: true,
          tempPasswordExpiresAt: true,
          lockedUntil: true,
          lastLoginAt: true,
          roles: { select: { role: true } },
          wards: { select: { ward: { select: { id: true, code: true, name: true } } } },
        },
      });

      await writeAudit({
        userId: actor.id,
        action: 'USER_CREATED',
        entity: 'User',
        entityId: u.id,
        after: {
          username: u.username,
          fullName: u.fullName,
          designation: u.designation,
          email: u.email,
          roles: body.roles,
          wardIds,
        },
        tx,
      });

      return u;
    });

    // Send E-14 outside the transaction so SMTP failure never prevents account creation (C-13.2 #4)
    const mailRes = await sendAccountTempPasswordEmail({
      emailCode: 'E-14',
      userId: created.id,
      toEmail: body.email,
      fullName: created.fullName,
      username: created.username,
      tempPassword,
      expiresAt,
    });

    const emailSent = mailRes.status === EmailStatus.SENT;
    if (!emailSent) {
      await prisma.user.update({
        where: { id: created.id },
        data: { accountEmailFailed: true },
      });
    }

    const roles = created.roles.map((r) => r.role);
    const status = computeStaffStatus({
      active: created.active,
      lockedUntil: created.lockedUntil,
      mustChangePassword: created.mustChangePassword,
      lastLoginAt: created.lastLoginAt,
    });

    return NextResponse.json(
      {
        user: {
          id: created.id,
          username: created.username,
          fullName: created.fullName,
          designation: formatDesignation(created.designation, roles),
          email: created.email,
          phone: created.phone,
          status,
          statusLabel: STAFF_STATUS_LABELS[status],
          accountEmailFailed: !emailSent,
          roles,
          wards: created.wards.map((w) => w.ward),
        },
        emailSent,
        message: emailSent
          ? `Account created. Sign-in details were emailed to ${created.email}.`
          : `Account created, but email could not be sent to ${created.email} — use Resend.`,
      },
      { status: 201 },
    );
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/users');
  }
}
