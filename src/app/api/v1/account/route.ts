import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { AppError } from '@/lib/errors';
import { formatDesignation, formatRoleLabel } from '@/lib/role-labels';

const patchAccountSchema = z.object({
  phone: z.string().trim().max(30).nullable().optional(),
});

const FORBIDDEN_SELF_FIELDS = ['username', 'email', 'fullName', 'designation', 'roles', 'wardIds', 'active'];

export async function GET(_req: NextRequest) {
  try {
    const sessionUser = await requireSessionUser();
    assertCan(sessionUser, 'account:self');

    const dbUser = await prisma.user.findUniqueOrThrow({
      where: { id: sessionUser.id },
      select: {
        id: true,
        username: true,
        fullName: true,
        designation: true,
        email: true,
        phone: true,
        lastLoginAt: true,
        passwordChangedAt: true,
        mustChangePassword: true,
        roles: { select: { role: true } },
        wards: { select: { ward: { select: { id: true, code: true, name: true } } } },
      },
    });

    const roles = dbUser.roles.map((r) => r.role);

    return NextResponse.json({
      account: {
        id: dbUser.id,
        username: dbUser.username,
        fullName: dbUser.fullName,
        designation: formatDesignation(dbUser.designation, roles),
        email: dbUser.email,
        phone: dbUser.phone ?? '',
        roles,
        roleLabels: roles.map((r) => formatRoleLabel(r)),
        wards: dbUser.wards.map((w) => w.ward),
        lastLoginAt: dbUser.lastLoginAt?.toISOString() ?? null,
        passwordChangedAt: dbUser.passwordChangedAt?.toISOString() ?? null,
        mustChangePassword: dbUser.mustChangePassword,
      },
    });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/account');
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const sessionUser = await requireSessionUser();
    assertCan(sessionUser, 'account:self');

    const raw = (await req.json()) as Record<string, unknown>;
    const attemptedForbidden = FORBIDDEN_SELF_FIELDS.find((f) => f in raw && raw[f] !== undefined);
    if (attemptedForbidden) {
      throw new AppError(
        'FORBIDDEN',
        'You can only change your phone number and password here. To change these details, contact the Hospital Administrator.',
        403,
        attemptedForbidden,
      );
    }

    const body = parseBody(patchAccountSchema, raw);
    const nextPhone = body.phone?.trim() || null;

    const prev = await prisma.user.findUniqueOrThrow({
      where: { id: sessionUser.id },
      select: { phone: true },
    });

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: sessionUser.id },
        data: { phone: nextPhone },
      });
      await writeAudit({
        userId: sessionUser.id,
        action: 'ACCOUNT_PHONE_UPDATED',
        entity: 'User',
        entityId: sessionUser.id,
        before: { phone: prev.phone },
        after: { phone: nextPhone },
        tx,
      });
    });

    return NextResponse.json({ ok: true, phone: nextPhone ?? '' });
  } catch (err) {
    return handleApiError(err, 'PATCH /api/v1/account');
  }
}
