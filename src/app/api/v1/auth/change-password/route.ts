import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { verify } from '@node-rs/argon2';
import { hashPassword, requireSessionUser, validatePasswordStrength } from '@/server/auth/session';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { AppError } from '@/lib/errors';

const schema = z.object({
  current: z.string().min(1, 'Enter your current password'),
  next: z.string().min(10, 'New password must be at least 10 characters'),
});

export async function POST(req: NextRequest) {
  try {
    const sessionUser = await requireSessionUser();
    const body = parseBody(schema, await req.json());
    validatePasswordStrength(body.next);

    const dbUser = await prisma.user.findUniqueOrThrow({ where: { id: sessionUser.id } });
    const ok = await verify(dbUser.passwordHash, body.current).catch(() => false);
    if (!ok) {
      throw new AppError('VALIDATION', 'Current password is incorrect.', 400, 'current');
    }

    const newHash = await hashPassword(body.next);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: sessionUser.id },
        data: { passwordHash: newHash, mustChangePassword: false },
      });
      await writeAudit({
        userId: sessionUser.id,
        action: 'PASSWORD_CHANGED',
        entity: 'User',
        entityId: sessionUser.id,
        tx,
      });
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/auth/change-password');
  }
}
