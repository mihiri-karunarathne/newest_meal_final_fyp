import { NextRequest, NextResponse } from 'next/server';
import { Nationality, Sex } from '@prisma/client';
import { z } from 'zod';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan, getAllowedWardFilter, isNutritionMoOnly } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { AppError } from '@/lib/errors';

const admitSchema = z.object({
  bhtNo: z.string().trim().min(2, 'Enter the BHT number').max(40),
  fullName: z.string().trim().min(2, 'Enter the patient full name').max(120),
  age: z.coerce.number().min(0, 'Age must be 0 or higher').max(130),
  sex: z.nativeEnum(Sex),
  nationality: z.nativeEnum(Nationality).default(Nationality.LOCAL),
  wardId: z.string().min(1, 'Choose a ward'),
  bedId: z.string().min(1, 'Choose a free bed'),
  foodsToAvoid: z.string().trim().max(250).optional().nullable(),
  lateAdmission: z.boolean().optional().default(false),
});

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'patient:view');

    const { searchParams } = new URL(req.url);
    const wardId = searchParams.get('wardId') || undefined;
    const q = searchParams.get('q')?.trim() || undefined;
    const status = searchParams.get('status') || 'active';

    const allowedWards = getAllowedWardFilter(user);
    if (wardId && allowedWards && !allowedWards.includes(wardId)) {
      throw new AppError('FORBIDDEN', 'You only have access to your assigned wards.', 403);
    }

    const patients = await prisma.patient.findMany({
      where: {
        ...(wardId ? { wardId } : allowedWards ? { wardId: { in: allowedWards } } : {}),
        ...(isNutritionMoOnly(user) ? { referredToNutritionMo: true } : {}),
        ...(status === 'active' ? { dischargedAt: null } : status === 'discharged' ? { dischargedAt: { not: null } } : {}),
        ...(q
          ? {
              OR: [
                { bhtNo: { contains: q, mode: 'insensitive' } },
                { fullName: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: {
        ward: true,
        bed: true,
        dietEntries: { where: { validTo: null }, include: { dietType: true }, take: 1 },
        dietExtras: { where: { validTo: null }, include: { foodItem: true } },
        dietFlags: { where: { resolvedAt: null }, take: 1 },
      },
      orderBy: [{ ward: { code: 'asc' } }, { bed: { label: 'asc' } }],
    });

    return NextResponse.json({ items: patients, total: patients.length });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/patients');
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    const body = parseBody(admitSchema, await req.json());
    assertCan(user, 'patient:write', { wardId: body.wardId });

    const [dupBht, occupiedBed] = await Promise.all([
      prisma.patient.findUnique({ where: { bhtNo: body.bhtNo } }),
      prisma.patient.findFirst({ where: { bedId: body.bedId, dischargedAt: null } }),
    ]);

    if (dupBht) {
      throw new AppError('CONFLICT', `BHT ${body.bhtNo} is already registered. Check the BHT number.`, 409, 'bhtNo');
    }
    if (occupiedBed) {
      throw new AppError(
        'CONFLICT',
        `This bed is occupied by ${occupiedBed.bhtNo}. Choose a free bed.`,
        409,
        'bedId',
      );
    }

    const patient = await prisma.$transaction(async (tx) => {
      const p = await tx.patient.create({
        data: {
          bhtNo: body.bhtNo,
          fullName: body.fullName,
          age: body.age,
          sex: body.sex,
          nationality: body.nationality,
          wardId: body.wardId,
          bedId: body.bedId,
          foodsToAvoid: body.foodsToAvoid || null,
          lateAdmission: body.lateAdmission,
        },
        include: { ward: true, bed: true },
      });
      await writeAudit({
        userId: user.id,
        action: 'PATIENT_ADMITTED',
        entity: 'Patient',
        entityId: p.id,
        after: { bhtNo: p.bhtNo, wardId: p.wardId, bedId: p.bedId },
        tx,
      });
      return p;
    });

    return NextResponse.json({ patient }, { status: 201 });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/patients');
  }
}
