import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { verify } from '@node-rs/argon2';
import {
  getCurrentSessionTokenHash,
  hashPassword,
  requireSessionUser,
  validatePasswordStrength,
} from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { AppError } from '@/lib/errors';

const schema = z.object({
  current: z.string().optional(),
  next: z.string().min(10, 'New password must be at least 10 characters'),
});

export async function POST(req: NextRequest) {
  try {
    const sessionUser = await requireSessionUser();
    assertCan(sessionUser, 'account:self');
    const body = parseBody(schema, await req.json());
    validatePasswordStrength(body.next);

    const dbUser = await prisma.user.findUniqueOrThrow({ where: { id: sessionUser.id } });

    if (dbUser.mustChangePassword) {
      // Forced first sign-in / post-reset change: new password must NOT equal the temporary password (C-14.2)
      const sameAsTemp = await verify(dbUser.passwordHash, body.next).catch(() => false);
      if (sameAsTemp) {
        throw new AppError(
          'VALIDATION',
          'Your new password must not be the same as your temporary password.',
          400,
          'next',
        );
      }
    } else {
      // Normal self-service password change (C-15): current password required
      if (!body.current || body.current.length === 0) {
        throw new AppError('VALIDATION', 'Enter your current password.', 400, 'current');
      }
      const ok = await verify(dbUser.passwordHash, body.current).catch(() => false);
      if (!ok) {
        throw new AppError('VALIDATION', 'Current password is incorrect.', 400, 'current');
      }
      const sameAsCurrent = await verify(dbUser.passwordHash, body.next).catch(() => false);
      if (sameAsCurrent) {
        throw new AppError(
          'VALIDATION',
          'Your new password must be different from your current password.',
          400,
          'next',
        );
      }
    }

    const currentTokenHash = await getCurrentSessionTokenHash();
    const newHash = await hashPassword(body.next);
    const now = new Date();

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: sessionUser.id },
        data: {
          passwordHash: newHash,
          mustChangePassword: false,
          tempPasswordExpiresAt: null,
          passwordChangedAt: now,
        },
      });
      // End all other sessions for this user while keeping the active one (C-14.2 & C-15)
      await tx.userSession.deleteMany({
        where: {
          userId: sessionUser.id,
          ...(currentTokenHash ? { tokenHash: { not: currentTokenHash } } : {}),
        },
      });
      await writeAudit({
        userId: sessionUser.id,
        action: 'PASSWORD_CHANGED',
        entity: 'User',
        entityId: sessionUser.id,
        after: { forcedFirstSignIn: dbUser.mustChangePassword },
        tx,
      });
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/auth/change-password');
  }
}
