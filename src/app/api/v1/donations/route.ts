import { NextRequest, NextResponse } from 'next/server';
import { DonationStatus } from '@prisma/client';
import { z } from 'zod';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { AppError } from '@/lib/errors';
import { OTHER_REQUIRED_MESSAGE } from '@/domain/other-choice';
import { getAllowedDonationUnits } from '@/domain/donations';
import { sortWardsNaturally } from '@/lib/ward-sort';

export async function GET() {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'donation:view');

    const [donations, foodItems, wards] = await Promise.all([
      prisma.donation.findMany({
        include: {
          ward: true,
          recordedBy: { select: { fullName: true } },
          lines: { include: { foodItem: true, receivedBy: { select: { fullName: true } } } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.foodItem.findMany({
        where: { serial: { in: ['4031', '4026', '4045', '4021', '6041', '2004', '4029', '4030', '4044', '1010', '1012'] } },
        orderBy: { name: 'asc' },
      }),
      prisma.ward.findMany({ where: { active: true }, orderBy: { code: 'asc' } }),
    ]);

    return NextResponse.json({ donations, foodItems, wards: sortWardsNaturally(wards) });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/donations');
  }
}

const createSchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    donor: z.string().trim().min(2, 'Enter the donor name or organisation'),
    headApproved: z.boolean().default(false),
    wardId: z.string().optional().nullable(),
    foodItemId: z.string().optional().nullable(), // null or 'OTHER' means otherItemText required
    otherItemText: z.string().trim().max(200).optional().nullable(),
    qty: z.coerce.number().positive('Enter a quantity greater than 0'),
    unit: z.string().trim().min(1).max(20),
  })
  .superRefine((d, ctx) => {
    const isOther = !d.foodItemId || d.foodItemId === 'OTHER';
    if (isOther && (!d.otherItemText || d.otherItemText.trim().length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['otherItemText'],
        message: OTHER_REQUIRED_MESSAGE,
        params: { appCode: 'OTHER_REQUIRED' },
      });
    }
  });

export async function POST(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'donation:record');

    const body = parseBody(createSchema, await req.json());
    const isOther = !body.foodItemId || body.foodItemId === 'OTHER';

    if (!isOther && body.foodItemId) {
      const foodItem = await prisma.foodItem.findUnique({
        where: { id: body.foodItemId },
        select: { id: true, name: true, baseUnit: true },
      });
      if (!foodItem) {
        throw new AppError('NOT_FOUND', 'Selected food item was not found.', 404, 'foodItemId');
      }
      const allowedUnits = getAllowedDonationUnits(foodItem.baseUnit);
      if (!allowedUnits.includes(body.unit)) {
        throw new AppError(
          'VALIDATION',
          `${foodItem.name} must be recorded in ${allowedUnits.join(' or ')} (not ${body.unit}).`,
          422,
          'unit',
        );
      }
    }

    const donation = await prisma.$transaction(async (tx) => {
      const created = await tx.donation.create({
        data: {
          date: body.date,
          donor: body.donor,
          recordedByUserId: user.id,
          headApproved: body.headApproved,
          wardId: body.wardId || null,
          status: DonationStatus.RECORDED,
          lines: {
            create: {
              foodItemId: isOther ? null : body.foodItemId,
              otherItemText: isOther ? body.otherItemText!.trim() : null,
              qty: body.qty,
              unit: body.unit,
            },
          },
        },
        include: { lines: { include: { foodItem: true } }, ward: true },
      });

      await writeAudit({
        userId: user.id,
        action: 'DONATION_RECORDED',
        entity: 'Donation',
        entityId: created.id,
        after: { donor: body.donor, qty: body.qty, unit: body.unit, isOther },
        tx,
      });

      return created;
    });

    return NextResponse.json({ donation }, { status: 201 });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/donations');
  }
}
