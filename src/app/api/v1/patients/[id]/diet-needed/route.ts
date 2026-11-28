import { NextRequest, NextResponse } from 'next/server';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError } from '@/server/http';
import { AppError } from '@/lib/errors';

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireSessionUser();
    const patient = await prisma.patient.findUnique({ where: { id } });
    if (!patient) throw new AppError('NOT_FOUND', 'Patient not found.', 404);
    assertCan(user, 'diet-needed:raise', { wardId: patient.wardId });

    const existing = await prisma.dietNeededFlag.findFirst({
      where: { patientId: patient.id, resolvedAt: null },
    });
    if (existing) {
      return NextResponse.json({ flag: existing });
    }

    const flag = await prisma.$transaction(async (tx) => {
      const f = await tx.dietNeededFlag.create({
        data: { patientId: patient.id, raisedByUserId: user.id },
      });
      await writeAudit({
        userId: user.id,
        action: 'DIET_NEEDED_RAISED',
        entity: 'Patient',
        entityId: patient.id,
        after: { flagId: f.id },
        tx,
      });
      return f;
    });

    return NextResponse.json({ flag }, { status: 201 });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/patients/[id]/diet-needed');
  }
}
