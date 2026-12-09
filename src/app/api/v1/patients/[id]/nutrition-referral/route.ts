import { NextRequest, NextResponse } from 'next/server';
import { Role } from '@prisma/client';
import { z } from 'zod';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan, hasAnyRole } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { AppError } from '@/lib/errors';

const referralSchema = z.object({
  referred: z.boolean(),
  note: z.string().trim().max(300).optional().nullable(),
});

/**
 * Medical Officer refers a patient profile to the Nutrition Clinical Officer
 * for special diet attention (strictly scoped to the MO's assigned ward).
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireSessionUser();
    if (!hasAnyRole(user, [Role.MO])) {
      throw new AppError(
        'FORBIDDEN',
        'Only a Medical Officer can refer a patient to the Nutrition Clinical Officer.',
        403,
      );
    }

    const patient = await prisma.patient.findUnique({ where: { id } });
    if (!patient) throw new AppError('NOT_FOUND', 'Patient not found.', 404);
    if (patient.dischargedAt) {
      throw new AppError('CONFLICT', 'Cannot refer a discharged patient.', 409);
    }

    assertCan(user, 'diet:write', { wardId: patient.wardId });

    const body = parseBody(referralSchema, await req.json());
    const now = new Date();
    const cleanNote = body.referred ? body.note?.trim() || null : null;

    const updated = await prisma.$transaction(async (tx) => {
      const p = await tx.patient.update({
        where: { id: patient.id },
        data: {
          referredToNutritionMo: body.referred,
          referredToNutritionAt: body.referred ? now : null,
          referredToNutritionById: body.referred ? user.id : null,
          nutritionReferralNote: cleanNote,
        },
        select: {
          id: true,
          wardId: true,
          referredToNutritionMo: true,
          referredToNutritionAt: true,
          nutritionReferralNote: true,
        },
      });

      await writeAudit({
        userId: user.id,
        action: body.referred ? 'PATIENT_REFERRED_NUTRITION_MO' : 'PATIENT_NUTRITION_REFERRAL_CLEARED',
        entity: 'Patient',
        entityId: patient.id,
        before: {
          referredToNutritionMo: patient.referredToNutritionMo,
          nutritionReferralNote: patient.nutritionReferralNote,
        },
        after: {
          referredToNutritionMo: p.referredToNutritionMo,
          nutritionReferralNote: p.nutritionReferralNote,
        },
        tx,
      });

      return p;
    });

    return NextResponse.json({
      ok: true,
      referral: {
        referredToNutritionMo: updated.referredToNutritionMo,
        referredToNutritionAt: updated.referredToNutritionAt?.toISOString() ?? null,
        nutritionReferralNote: updated.nutritionReferralNote,
      },
    });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/patients/[id]/nutrition-referral');
  }
}
