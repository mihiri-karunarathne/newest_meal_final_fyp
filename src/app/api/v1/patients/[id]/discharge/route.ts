import { NextRequest, NextResponse } from 'next/server';
import { DischargeOutcome } from '@prisma/client';
import { z } from 'zod';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { AppError } from '@/lib/errors';
import { OTHER_REQUIRED_MESSAGE } from '@/domain/other-choice';

const schema = z
  .object({
    at: z.string().datetime().optional(),
    outcome: z.nativeEnum(DischargeOutcome),
    outcomeOtherText: z.string().trim().max(200).optional().nullable(),
  })
  .superRefine((data, ctx) => {
    if (data.outcome === DischargeOutcome.OTHER && (!data.outcomeOtherText || data.outcomeOtherText.trim().length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['outcomeOtherText'],
        message: OTHER_REQUIRED_MESSAGE,
        params: { appCode: 'OTHER_REQUIRED' },
      });
    }
  });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireSessionUser();
    const patient = await prisma.patient.findUnique({ where: { id } });
    if (!patient) throw new AppError('NOT_FOUND', 'Patient not found.', 404);
    assertCan(user, 'patient:write', { wardId: patient.wardId });

    if (patient.dischargedAt) {
      throw new AppError('CONFLICT', 'Patient is already discharged.', 409);
    }

    const body = parseBody(schema, await req.json());
    const dischargedAt = body.at ? new Date(body.at) : new Date();

    const updated = await prisma.$transaction(async (tx) => {
      const p = await tx.patient.update({
        where: { id: patient.id },
        data: {
          dischargedAt,
          outcome: body.outcome,
          outcomeOtherText: body.outcome === DischargeOutcome.OTHER ? body.outcomeOtherText!.trim() : null,
        },
      });
      await tx.dietEntry.updateMany({
        where: { patientId: patient.id, validTo: null },
        data: { validTo: dischargedAt },
      });
      await tx.dietExtra.updateMany({
        where: { patientId: patient.id, validTo: null },
        data: { validTo: dischargedAt },
      });
      await writeAudit({
        userId: user.id,
        action: 'PATIENT_DISCHARGED',
        entity: 'Patient',
        entityId: patient.id,
        after: { dischargedAt, outcome: body.outcome, outcomeOtherText: p.outcomeOtherText },
        tx,
      });
      return p;
    });

    return NextResponse.json({ patient: updated });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/patients/[id]/discharge');
  }
}
