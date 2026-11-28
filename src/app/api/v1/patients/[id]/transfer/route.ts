import { NextRequest, NextResponse } from 'next/server';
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
    toWardId: z.string().min(1),
    toBedId: z.string().min(1),
    reason: z.enum(['CLINICAL', 'BED_MANAGEMENT', 'ISOLATION', 'OTHER']).default('CLINICAL'),
    reasonOtherText: z.string().trim().max(200).optional().nullable(),
    at: z.string().datetime().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.reason === 'OTHER' && (!data.reasonOtherText || data.reasonOtherText.trim().length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['reasonOtherText'],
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

    const body = parseBody(schema, await req.json());
    const occupied = await prisma.patient.findFirst({ where: { bedId: body.toBedId, dischargedAt: null } });
    if (occupied) {
      throw new AppError('CONFLICT', `Destination bed is occupied by ${occupied.bhtNo}. Choose a free bed.`, 409);
    }

    const at = body.at ? new Date(body.at) : new Date();
    const updated = await prisma.$transaction(async (tx) => {
      await tx.patientMovement.create({
        data: {
          patientId: patient.id,
          fromWardId: patient.wardId,
          toWardId: body.toWardId,
          fromBedId: patient.bedId,
          toBedId: body.toBedId,
          reason: body.reason,
          reasonOtherText: body.reason === 'OTHER' ? body.reasonOtherText!.trim() : null,
          at,
          byUserId: user.id,
        },
      });
      const p = await tx.patient.update({
        where: { id: patient.id },
        data: { wardId: body.toWardId, bedId: body.toBedId },
        include: { ward: true, bed: true },
      });
      await writeAudit({
        userId: user.id,
        action: 'PATIENT_TRANSFERRED',
        entity: 'Patient',
        entityId: patient.id,
        before: { wardId: patient.wardId, bedId: patient.bedId },
        after: { wardId: body.toWardId, bedId: body.toBedId, reason: body.reason },
        tx,
      });
      return p;
    });

    return NextResponse.json({ patient: updated });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/patients/[id]/transfer');
  }
}
