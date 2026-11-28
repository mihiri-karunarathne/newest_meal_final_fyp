import { NextRequest, NextResponse } from 'next/server';
import { OrderStatus, ReceiptStatus, ShortageReason } from '@prisma/client';
import { z } from 'zod';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { AppError } from '@/lib/errors';
import { canReceiveOrder } from '@/domain/separation';
import { OTHER_REQUIRED_MESSAGE } from '@/domain/other-choice';

const lineSchema = z
  .object({
    orderLineId: z.string().optional().nullable(),
    packetTypeId: z.string().optional().nullable(),
    orderedQty: z.coerce.number().min(0),
    receivedQty: z.coerce.number().min(0),
    status: z.nativeEnum(ReceiptStatus),
    shortageReason: z.nativeEnum(ShortageReason).optional().nullable(),
    shortageOtherText: z.string().trim().max(200).optional().nullable(),
    substituteFoodItemId: z.string().optional().nullable(),
    substitutePrice: z.coerce.number().min(0).optional().nullable(),
    note: z.string().trim().max(250).optional().nullable(),
  })
  .superRefine((d, ctx) => {
    const isShort = d.receivedQty < d.orderedQty || d.status === ReceiptStatus.SHORT || d.status === ReceiptStatus.REJECTED;
    if (isShort && !d.shortageReason) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['shortageReason'], message: 'Choose a reason for each short or rejected item.' });
    }
    if (d.shortageReason === ShortageReason.OTHER && (!d.shortageOtherText || d.shortageOtherText.trim().length < 3)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['shortageOtherText'], message: OTHER_REQUIRED_MESSAGE, params: { appCode: 'OTHER_REQUIRED' } });
    }
  });

const schema = z.object({
  note: z.string().trim().max(300).optional().nullable(),
  lines: z.array(lineSchema).min(1, 'Enter received quantities for the delivery lines'),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireSessionUser();
    assertCan(user, 'receiving:write');

    const order = await prisma.order.findUnique({
      where: { id },
      include: { lines: { include: { foodItem: { include: { substitutes: true } } } } },
    });
    if (!order) throw new AppError('NOT_FOUND', 'Order not found.', 404);

    // Separation of duties: receiver != submitter and != approver (BR-7.1, TC-REC-01)
    const sep = canReceiveOrder(user.id, order.submittedByUserId, order.approvedByUserId);
    if (!sep.allowed) {
      throw new AppError('SEPARATION_OF_DUTIES', sep.message!, 403);
    }

    const body = parseBody(schema, await req.json());

    // Validate nominated substitute rules (BR-7.3, TC-REC-03)
    for (const l of body.lines) {
      if (l.status === ReceiptStatus.SUBSTITUTED && l.orderLineId) {
        const ordLine = order.lines.find((x) => x.id === l.orderLineId);
        if (ordLine) {
          const isNominated = ordLine.foodItem.substitutes.some((s) => s.substituteFoodItemId === l.substituteFoodItemId);
          if (!isNominated) {
            throw new AppError('RULE', `Substitute for ${ordLine.foodItem.name} must be a Schedule 1 nominated substitute (Circ. para 12.14).`, 422);
          }
          if (l.substitutePrice !== undefined && l.substitutePrice !== null && l.substitutePrice > Number(ordLine.unitPrice)) {
            throw new AppError('RULE', `Substitute price cannot exceed the ordered item price (Circ. para 12.14).`, 422);
          }
        }
      }
    }

    const receipt = await prisma.$transaction(async (tx) => {
      const created = await tx.receipt.create({
        data: {
          orderId: order.id,
          receivedByUserId: user.id,
          note: body.note || null,
        },
      });

      let shortageCount = 0;
      for (const l of body.lines) {
        const rl = await tx.receiptLine.create({
          data: {
            receiptId: created.id,
            orderLineId: l.orderLineId || null,
            packetTypeId: l.packetTypeId || null,
            orderedQty: l.orderedQty,
            receivedQty: l.receivedQty,
            status: l.status,
            substituteFoodItemId: l.substituteFoodItemId || null,
            substitutePrice: l.substitutePrice ?? null,
            note: l.note || null,
          },
        });

        const shortQty = Math.max(0, l.orderedQty - l.receivedQty);
        if (shortQty > 0 || l.status === ReceiptStatus.REJECTED) {
          shortageCount++;
          await tx.shortageEntry.create({
            data: {
              receiptLineId: rl.id,
              shortQty: shortQty > 0 ? shortQty : l.orderedQty,
              reason: l.shortageReason!,
              reasonOtherText: l.shortageReason === ShortageReason.OTHER ? l.shortageOtherText!.trim() : null,
            },
          });
        }
      }

      await tx.order.update({
        where: { id: order.id },
        data: { status: OrderStatus.CLOSED },
      });

      await writeAudit({
        userId: user.id,
        action: 'ORDER_RECEIVED',
        entity: 'Receipt',
        entityId: created.id,
        after: { orderId: order.id, lineCount: body.lines.length, shortageCount },
        tx,
      });

      return created;
    });

    return NextResponse.json({ receipt }, { status: 201 });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/orders/[id]/receipts');
  }
}
