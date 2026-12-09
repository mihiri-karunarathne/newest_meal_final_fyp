import { NextRequest, NextResponse } from 'next/server';
import { CancelReasonCategory, DispatchStatus, ReturnReasonCategory, UnmappedDecision } from '@prisma/client';
import { z } from 'zod';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { AppError } from '@/lib/errors';
import { OTHER_REQUIRED_MESSAGE } from '@/domain/other-choice';
import { approveOrder, cancelOrder, resendOrderDispatch, returnOrder, submitOrder } from '@/server/services/day-order.service';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireSessionUser();
    assertCan(user, 'order:view');

    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        submittedBy: { select: { id: true, fullName: true, designation: true } },
        approvedBy: { select: { id: true, fullName: true, designation: true } },
        lines: { include: { foodItem: { include: { substitutes: { include: { substituteFoodItem: true } } } }, supplier: true, receiptLines: true } },
        dispatches: { include: { supplier: true } },
        readyMadeLines: { include: { packetType: true, ward: true } },
        readyMadeExtras: { include: { standbyExtraItem: true } },
        unmappedPatients: { include: { snapshotLine: { include: { ward: true } } } },
        specialSituation: { include: { arrangement: { include: { vendorSupplier: true } } } },
      },
    });
    if (!order) throw new AppError('NOT_FOUND', 'Order not found.', 404);
    return NextResponse.json({ order });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/orders/[id]');
  }
}

const patchSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('over_limit'),
    lineId: z.string().min(1),
    overLimitReason: z.string().trim().optional(),
    procurementBoardRef: z.string().trim().optional(),
  }),
  z.object({
    kind: z.literal('remove_line'),
    lineId: z.string().min(1),
  }),
  z.object({
    kind: z.literal('unmapped_decision'),
    unmappedId: z.string().min(1),
    decision: z.nativeEnum(UnmappedDecision),
  }),
]);

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireSessionUser();
    assertCan(user, 'order:manage');
    const body = parseBody(patchSchema, await req.json());

    if (body.kind === 'over_limit') {
      throw new AppError(
        'RULE',
        'Over-limit ordering is not permitted. Once an item reaches its allocated budget limit it cannot be ordered above that limit.',
        422,
      );
    }

    if (body.kind === 'remove_line') {
      const order = await prisma.order.findUnique({ where: { id }, select: { id: true, status: true } });
      if (!order) throw new AppError('NOT_FOUND', 'Order not found.', 404);
      if (order.status !== 'DRAFT') {
        throw new AppError('CONFLICT', 'Items can only be removed while the order is in Draft status.', 409);
      }
      const line = await prisma.orderLine.findFirst({
        where: { id: body.lineId, orderId: id },
        include: { foodItem: { select: { name: true, serial: true } } },
      });
      if (!line) throw new AppError('NOT_FOUND', 'Order line not found.', 404);
      await prisma.$transaction(async (tx) => {
        await tx.orderLine.delete({ where: { id: line.id } });
        await writeAudit({
          userId: user.id,
          action: 'ORDER_LINE_REMOVED_AT_LIMIT',
          entity: 'OrderLine',
          entityId: line.id,
          before: { orderId: id, foodItem: line.foodItem.name, serial: line.foodItem.serial, orderQty: Number(line.orderQty) },
          tx,
        });
      });
      return NextResponse.json({ removedLineId: line.id });
    }

    const unmapped = await prisma.unmappedPatient.update({
      where: { id: body.unmappedId, orderId: id },
      data: { decision: body.decision, decidedByUserId: user.id, decidedAt: new Date() },
    });
    await writeAudit({
      userId: user.id,
      action: 'UNMAPPED_PATIENT_DECIDED',
      entity: 'UnmappedPatient',
      entityId: unmapped.id,
      after: { decision: body.decision },
    });
    return NextResponse.json({ unmapped });
  } catch (err) {
    return handleApiError(err, 'PATCH /api/v1/orders/[id]');
  }
}

const postActionSchema = z
  .discriminatedUnion('action', [
    z.object({ action: z.literal('submit') }),
    z.object({ action: z.literal('approve') }),
    z.object({
      action: z.literal('return'),
      category: z.nativeEnum(ReturnReasonCategory),
      otherText: z.string().trim().max(200).optional().nullable(),
      details: z.string().trim().min(3, 'Enter details so the clerk knows what to fix'),
    }),
    z.object({
      action: z.literal('cancel'),
      category: z.nativeEnum(CancelReasonCategory),
      otherText: z.string().trim().max(200).optional().nullable(),
      reason: z.string().trim().min(3, 'Enter a cancellation reason'),
    }),
    z.object({
      action: z.literal('phoned'),
      supplierId: z.string().min(1),
      phoneRef: z.string().trim().min(2, 'Enter a phone reference or contact name'),
    }),
    z.object({
      action: z.literal('resend'),
      supplierId: z.string().min(1).optional(),
    }),
  ])
  .superRefine((d, ctx) => {
    if (d.action === 'return' && d.category === ReturnReasonCategory.OTHER && (!d.otherText || d.otherText.trim().length < 3)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['otherText'], message: OTHER_REQUIRED_MESSAGE, params: { appCode: 'OTHER_REQUIRED' } });
    }
    if (d.action === 'cancel' && d.category === CancelReasonCategory.OTHER && (!d.otherText || d.otherText.trim().length < 3)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['otherText'], message: OTHER_REQUIRED_MESSAGE, params: { appCode: 'OTHER_REQUIRED' } });
    }
  });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireSessionUser();
    const body = parseBody(postActionSchema, await req.json());

    if (body.action === 'submit') {
      assertCan(user, 'order:manage');
      const order = await submitOrder(id, user);
      return NextResponse.json({ order });
    }
    if (body.action === 'approve') {
      assertCan(user, 'order:approve');
      const order = await approveOrder(id, user);
      const hasFailed = order.dispatches.some((d) => d.status === DispatchStatus.FAILED);
      return NextResponse.json({
        order,
        emailFailed: hasFailed,
        message: hasFailed
          ? 'Order approved, but email not sent — use Resend to try again.'
          : 'Order approved and emails sent.',
      });
    }
    if (body.action === 'resend') {
      if (!user.roles.includes('APPROVER') && !user.roles.includes('CLERK')) {
        assertCan(user, 'order:approve');
      }
      const order = await resendOrderDispatch(id, user, body.supplierId);
      const hasFailed = order.dispatches.some((d) => d.status === DispatchStatus.FAILED);
      return NextResponse.json({
        order,
        emailFailed: hasFailed,
        message: hasFailed
          ? 'Email could still not be sent — check SMTP settings and try Resend again.'
          : 'Email sent successfully.',
      });
    }
    if (body.action === 'return') {
      assertCan(user, 'order:approve');
      const order = await returnOrder(id, user, body.category, body.otherText, body.details);
      return NextResponse.json({ order });
    }
    if (body.action === 'cancel') {
      assertCan(user, 'order:manage');
      const order = await cancelOrder(id, user, body.category, body.otherText, body.reason);
      return NextResponse.json({ order });
    }

    // phoned
    assertCan(user, 'order:manage');
    const dispatch = await prisma.orderDispatch.update({
      where: { orderId_supplierId: { orderId: id, supplierId: body.supplierId } },
      data: { status: DispatchStatus.PHONED, phonedBy: user.fullName, phoneRef: body.phoneRef, sentAt: new Date() },
    });
    await writeAudit({
      userId: user.id,
      action: 'ORDER_DISPATCH_PHONED',
      entity: 'OrderDispatch',
      entityId: dispatch.id,
      after: { phoneRef: body.phoneRef },
    });
    return NextResponse.json({ dispatch });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/orders/[id]');
  }
}
