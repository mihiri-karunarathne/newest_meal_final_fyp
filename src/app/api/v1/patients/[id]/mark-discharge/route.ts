import { NextRequest, NextResponse } from 'next/server';
import { Role } from '@prisma/client';
import { z } from 'zod';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan, hasAnyRole } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { AppError } from '@/lib/errors';

const markDischargeSchema = z.object({
  marked: z.boolean(),
  note: z.string().trim().max(300).optional().nullable(),
});

/**
 * Medical Officer marks (or unmarks) a patient for discharge.
 * The Nursing Officer of that ward then completes the actual discharge process.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireSessionUser();
    if (!hasAnyRole(user, [Role.MO])) {
      throw new AppError(
        'FORBIDDEN',
        'Only a Medical Officer can mark a patient for discharge.',
        403,
      );
    }

    const patient = await prisma.patient.findUnique({ where: { id } });
    if (!patient) throw new AppError('NOT_FOUND', 'Patient not found.', 404);
    if (patient.dischargedAt) {
      throw new AppError('CONFLICT', 'Patient is already discharged.', 409);
    }

    assertCan(user, 'diet:write', { wardId: patient.wardId });

    const body = parseBody(markDischargeSchema, await req.json());
    const now = new Date();
    const cleanNote = body.marked ? body.note?.trim() || null : null;

    const updated = await prisma.$transaction(async (tx) => {
      const p = await tx.patient.update({
        where: { id: patient.id },
        data: {
          markedForDischarge: body.marked,
          markedForDischargeAt: body.marked ? now : null,
          markedForDischargeById: body.marked ? user.id : null,
          markedForDischargeNote: cleanNote,
        },
        select: {
          id: true,
          wardId: true,
          markedForDischarge: true,
          markedForDischargeAt: true,
          markedForDischargeNote: true,
        },
      });

      await writeAudit({
        userId: user.id,
        action: body.marked ? 'PATIENT_MARKED_FOR_DISCHARGE' : 'PATIENT_DISCHARGE_MARK_CLEARED',
        entity: 'Patient',
        entityId: patient.id,
        before: {
          markedForDischarge: patient.markedForDischarge,
          markedForDischargeNote: patient.markedForDischargeNote,
        },
        after: {
          markedForDischarge: p.markedForDischarge,
          markedForDischargeNote: p.markedForDischargeNote,
        },
        tx,
      });

      return p;
    });

    return NextResponse.json({
      ok: true,
      dischargeMark: {
        markedForDischarge: updated.markedForDischarge,
        markedForDischargeAt: updated.markedForDischargeAt?.toISOString() ?? null,
        markedForDischargeByName: updated.markedForDischarge ? user.fullName : null,
        markedForDischargeNote: updated.markedForDischargeNote,
      },
    });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/patients/[id]/mark-discharge');
  }
}
