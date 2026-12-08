import { NextRequest, NextResponse } from 'next/server';
import { VendorComplaintStatus, VendorReviewType } from '@prisma/client';
import { z } from 'zod';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { AppError } from '@/lib/errors';

const resolveSchema = z.object({
  resolutionNote: z.string().trim().min(3, 'Enter a resolution note (at least 3 characters)').max(600),
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireSessionUser();
    assertCan(user, 'vendor-review:resolve');

    const body = parseBody(resolveSchema, await req.json());

    const existing = await prisma.vendorReview.findUnique({ where: { id } });
    if (!existing) throw new AppError('NOT_FOUND', 'Complaint not found.', 404);
    if (existing.type !== VendorReviewType.COMPLAINT) {
      throw new AppError('VALIDATION', 'Only complaints can be marked resolved.', 400);
    }

    const resolved = await prisma.$transaction(async (tx) => {
      const row = await tx.vendorReview.update({
        where: { id },
        data: {
          status: VendorComplaintStatus.RESOLVED,
          resolvedById: user.id,
          resolvedAt: new Date(),
          resolutionNote: body.resolutionNote,
        },
      });

      await writeAudit({
        userId: user.id,
        action: 'VENDOR_COMPLAINT_RESOLVED',
        entity: 'VendorReview',
        entityId: row.id,
        before: { status: existing.status },
        after: { status: row.status, resolutionNote: row.resolutionNote },
        tx,
      });

      return row;
    });

    return NextResponse.json({ review: resolved });
  } catch (err) {
    return handleApiError(err, 'PATCH /api/v1/vendor-reviews/[id]/resolve');
  }
}
