import { NextRequest, NextResponse } from 'next/server';
import { ComplaintReason, Role, VendorComplaintStatus, VendorReviewType } from '@prisma/client';
import { z } from 'zod';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan, hasAnyRole } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { AppError } from '@/lib/errors';
import { OTHER_REQUIRED_MESSAGE } from '@/domain/other-choice';
import { todayColomboDate } from '@/lib/time';
import { AGREEMENT_TYPE_LABELS, COMPLAINT_REASON_LABELS } from '@/server/services/vendors.service';

export async function GET() {
  try {
    const user = await requireSessionUser();
    const canWrite = hasAnyRole(user, [Role.CLERK, Role.RECEIVING, Role.APPROVER]);
    const canViewAll = hasAnyRole(user, [Role.ADMIN, Role.MGMT]);
    if (!canWrite && !canViewAll) {
      throw new AppError('FORBIDDEN', 'Your role does not have access to Vendor reviews.', 403);
    }

    const today = todayColomboDate();

    const [activeAgreements, recentOrders, recentReceipts, myReviews] = await Promise.all([
      prisma.supplierAgreement.findMany({
        where: { startDate: { lte: today }, endDate: { gte: today } },
        include: { supplier: { select: { id: true, name: true } } },
        orderBy: { supplier: { name: 'asc' } },
      }),
      prisma.order.findMany({
        select: { id: true, docNo: true, dietDate: true, status: true },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
      prisma.receipt.findMany({
        select: { id: true, at: true, order: { select: { docNo: true, dietDate: true } } },
        orderBy: { at: 'desc' },
        take: 25,
      }),
      prisma.vendorReview.findMany({
        where: { createdById: user.id },
        include: {
          supplier: { select: { name: true } },
          agreement: { select: { reference: true } },
          order: { select: { docNo: true } },
          resolvedBy: { select: { fullName: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    // Deduplicate suppliers with active agreements (preserving the active agreementId)
    const activeSuppliers = activeAgreements.map((ag) => ({
      agreementId: ag.id,
      supplierId: ag.supplierId,
      supplierName: ag.supplier.name,
      reference: ag.reference,
      typeLabel: AGREEMENT_TYPE_LABELS[ag.type],
    }));

    return NextResponse.json({
      activeSuppliers,
      recentOrders,
      recentReceipts: recentReceipts.map((r) => ({
        id: r.id,
        label: `${r.order.docNo} (${r.order.dietDate})`,
      })),
      myReviews: myReviews.map((rv) => ({
        id: rv.id,
        supplierName: rv.supplier.name,
        agreementReference: rv.agreement.reference,
        type: rv.type,
        rating: rv.rating,
        reason: rv.reason,
        reasonLabel: rv.reason ? COMPLAINT_REASON_LABELS[rv.reason] ?? rv.reason : null,
        reasonOther: rv.reasonOther,
        relatedDate: rv.relatedDate,
        orderDocNo: rv.order?.docNo ?? null,
        comment: rv.comment,
        status: rv.status,
        resolvedByName: rv.resolvedBy?.fullName ?? null,
        resolvedAt: rv.resolvedAt?.toISOString() ?? null,
        resolutionNote: rv.resolutionNote,
        createdAt: rv.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/vendor-reviews');
  }
}

const createReviewSchema = z
  .object({
    agreementId: z.string().min(1, 'Select a supplier with an active agreement'),
    type: z.nativeEnum(VendorReviewType),
    rating: z.coerce.number().int().min(1).max(5).nullable().optional(),
    reason: z.nativeEnum(ComplaintReason).nullable().optional(),
    reasonOther: z.string().trim().max(240).nullable().optional(),
    relatedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().or(z.literal('')),
    orderId: z.string().nullable().optional().or(z.literal('')),
    receiptId: z.string().nullable().optional().or(z.literal('')),
    comment: z.string().trim().max(1000).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.type === VendorReviewType.REVIEW && (!data.rating || data.rating < 1 || data.rating > 5)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['rating'],
        message: 'Select a 1 to 5 star rating for a review.',
      });
    }
    if (data.type === VendorReviewType.COMPLAINT) {
      if (!data.reason) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['reason'],
          message: 'Choose a complaint reason.',
        });
      }
      if (data.reason === ComplaintReason.OTHER && (!data.reasonOther || data.reasonOther.trim().length < 3)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['reasonOther'],
          message: OTHER_REQUIRED_MESSAGE,
          params: { appCode: 'OTHER_REQUIRED' },
        });
      }
      if (!data.comment || data.comment.trim().length < 3) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['comment'],
          message: 'Enter a comment describing the complaint.',
        });
      }
    }
  });

export async function POST(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'vendor-review:write');

    const body = parseBody(createReviewSchema, await req.json());
    const today = todayColomboDate();

    const agreement = await prisma.supplierAgreement.findUnique({
      where: { id: body.agreementId },
      include: { supplier: true },
    });
    if (!agreement) {
      throw new AppError('NOT_FOUND', 'Selected supplier agreement not found.', 404, 'agreementId');
    }
    if (agreement.startDate > today || agreement.endDate < today) {
      throw new AppError('VALIDATION', 'You can only review or complain about a supplier with an active agreement.', 422, 'agreementId');
    }

    const saved = await prisma.$transaction(async (tx) => {
      const created = await tx.vendorReview.create({
        data: {
          supplierId: agreement.supplierId,
          agreementId: agreement.id,
          type: body.type,
          rating: body.rating ?? null,
          reason: body.type === VendorReviewType.COMPLAINT ? body.reason ?? null : null,
          reasonOther:
            body.type === VendorReviewType.COMPLAINT && body.reason === ComplaintReason.OTHER
              ? body.reasonOther!.trim()
              : null,
          relatedDate: body.relatedDate ? body.relatedDate : null,
          orderId: body.orderId ? body.orderId : null,
          receiptId: body.receiptId ? body.receiptId : null,
          comment: body.comment?.trim() || null,
          status: body.type === VendorReviewType.COMPLAINT ? VendorComplaintStatus.OPEN : null,
          createdById: user.id,
        },
      });

      await writeAudit({
        userId: user.id,
        action: body.type === VendorReviewType.COMPLAINT ? 'VENDOR_COMPLAINT_CREATED' : 'VENDOR_REVIEW_CREATED',
        entity: 'VendorReview',
        entityId: created.id,
        after: {
          supplierId: agreement.supplierId,
          supplierName: agreement.supplier.name,
          agreementId: agreement.id,
          type: created.type,
          rating: created.rating,
          reason: created.reason,
          status: created.status,
        },
        tx,
      });

      return created;
    });

    return NextResponse.json(
      {
        review: saved,
        message:
          body.type === VendorReviewType.COMPLAINT
            ? 'Complaint sent to the Hospital Administrator.'
            : 'Review saved.',
      },
      { status: 201 },
    );
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/vendor-reviews');
  }
}
