import { NextRequest, NextResponse } from 'next/server';
import { DonationStatus } from '@prisma/client';
import { z } from 'zod';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { AppError } from '@/lib/errors';
import { canConfirmDonationReceipt } from '@/domain/separation';

const schema = z.object({
  lineId: z.string().min(1),
  receivedQty: z.coerce.number().min(0, 'Enter the received quantity'),
  note: z.string().trim().max(250).optional().nullable(),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireSessionUser();
    assertCan(user, 'donation:confirm');

    const donation = await prisma.donation.findUnique({ where: { id }, include: { lines: true } });
    if (!donation) throw new AppError('NOT_FOUND', 'Donation not found.', 404);

    const sep = canConfirmDonationReceipt(user.id, donation.recordedByUserId);
    if (!sep.allowed) {
      throw new AppError('SEPARATION_OF_DUTIES', sep.message!, 403);
    }

    const body = parseBody(schema, await req.json());
    const targetLine = donation.lines.find((l) => l.id === body.lineId);
    if (!targetLine) throw new AppError('NOT_FOUND', 'Donation line not found.', 404);

    const nextStatus =
      body.receivedQty >= Number(targetLine.qty) ? DonationStatus.RECEIVED : DonationStatus.PART_RECEIVED;

    const updated = await prisma.$transaction(async (tx) => {
      await tx.donationLine.update({
        where: { id: targetLine.id },
        data: {
          receivedQty: body.receivedQty,
          receivedByUserId: user.id,
          receivedAt: new Date(),
          note: body.note || null,
        },
      });
      const d = await tx.donation.update({
        where: { id: donation.id },
        data: { status: nextStatus },
        include: { lines: { include: { foodItem: true } }, ward: true },
      });
      await writeAudit({
        userId: user.id,
        action: 'DONATION_CONFIRMED_BY_KITCHEN',
        entity: 'Donation',
        entityId: donation.id,
        after: { receivedQty: body.receivedQty, status: nextStatus },
        tx,
      });
      return d;
    });

    return NextResponse.json({ donation: updated });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/donations/[id]/receive');
  }
}
