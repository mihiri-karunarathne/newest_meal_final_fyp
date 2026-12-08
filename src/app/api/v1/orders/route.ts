import { NextRequest, NextResponse } from 'next/server';
import { OrderStatus, OrderType, OrderWindow } from '@prisma/client';
import { z } from 'zod';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { todayColomboDate } from '@/lib/time';
import { getFoodItemAvailabilities } from '@/server/services/item-availability.service';

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'order:view');

    const { searchParams } = new URL(req.url);
    const statusRaw = searchParams.get('status');
    const statusList = statusRaw
      ? (statusRaw.split(',').map((s) => s.trim()).filter(Boolean) as OrderStatus[])
      : [];
    const dateParam = searchParams.get('date') || undefined;
    const includeAvailability = searchParams.get('includeAvailability') !== 'false';

    const orders = await prisma.order.findMany({
      where: {
        ...(statusList.length === 1
          ? { status: statusList[0] }
          : statusList.length > 1
            ? { status: { in: statusList } }
            : {}),
        ...(dateParam ? { dietDate: dateParam } : {}),
      },
      include: {
        submittedBy: { select: { id: true, fullName: true, designation: true } },
        approvedBy: { select: { id: true, fullName: true, designation: true } },
        lines: { include: { foodItem: true, supplier: true, receiptLines: true } },
        dispatches: { include: { supplier: true } },
        readyMadeLines: { include: { packetType: true, ward: true } },
        readyMadeExtras: { include: { standbyExtraItem: true } },
        unmappedPatients: { include: { snapshotLine: { include: { ward: true } } } },
        specialSituation: { include: { arrangement: { include: { vendorSupplier: true } } } },
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 30,
    });

    // Sort urgent / emergency orders first in approval queue (BR-6.7, BR-13.8)
    const sorted = orders.sort((a, b) => {
      const aUrg = a.type === OrderType.URGENT_READY_MADE || a.type === OrderType.EMERGENCY ? 0 : 1;
      const bUrg = b.type === OrderType.URGENT_READY_MADE || b.type === OrderType.EMERGENCY ? 0 : 1;
      if (aUrg !== bUrg) return aUrg - bUrg;
      return b.createdAt.getTime() - a.createdAt.getTime();
    });

    const lineFoodIds = includeAvailability
      ? [...new Set(sorted.flatMap((o) => o.lines.map((l) => l.foodItemId)))]
      : [];
    const availMap =
      includeAvailability && lineFoodIds.length > 0
        ? await getFoodItemAvailabilities({
            month: (dateParam || todayColomboDate()).slice(0, 7),
            foodItemIds: lineFoodIds,
          })
        : new Map();

    const itemAvailability: Record<string, unknown> = {};
    for (const [k, v] of availMap.entries()) {
      itemAvailability[k] = {
        status: v.availability.status,
        blocked: v.availability.blocked,
        blockReason: v.availability.blockReason,
        noAgreementBlocked: v.noAgreementBlocked,
        activeAgreement: v.activeAgreement,
        monthlyRemainingRs: v.availability.monthlyRemainingRs,
        yearlyRemainingRs: v.availability.yearlyRemainingRs,
        monthlyBudgetRs: v.monthlyBudgetRs,
        yearlyBudgetRs: v.yearlyBudgetRs,
        minRemainingRs: v.minRemainingRs,
        suggestedSubstitutes: v.suggestedSubstitutes,
      };
    }

    return NextResponse.json({ orders: sorted, itemAvailability });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/orders');
  }
}

const emergencySchema = z.object({
  dietDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  deliveryAt: z.string().datetime().optional(),
  note: z.string().trim().max(200).optional(),
  items: z
    .array(
      z.object({
        foodItemId: z.string().min(1),
        qty: z.coerce.number().positive(),
      }),
    )
    .min(1, 'Add at least one item for the emergency top-up order'),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'order:manage');

    const body = parseBody(emergencySchema, await req.json());
    const dietDate = body.dietDate || todayColomboDate();
    const deliveryAt = body.deliveryAt ? new Date(body.deliveryAt) : new Date(Date.now() + 2 * 3600 * 1000);

    const foodItems = await prisma.foodItem.findMany({
      where: { id: { in: body.items.map((i) => i.foodItemId) } },
    });
    const suppliers = await prisma.supplier.findMany({ where: { active: true }, include: { foodGroups: true } });
    const priceItems = await prisma.priceListItem.findMany({
      where: { foodItemId: { in: foodItems.map((f) => f.id) } },
    });

    const priceMap = new Map(priceItems.map((p) => [p.foodItemId, Number(p.price)]));
    const supByGroup = new Map<string, (typeof suppliers)[number]>();
    for (const s of suppliers) for (const g of s.foodGroups) if (!supByGroup.has(g.groupNo)) supByGroup.set(g.groupNo, s);
    const fallbackSup = suppliers[0]!;

    const count = (await prisma.order.count()) + 1;
    const docNo = `EMG/${dietDate.slice(0, 4)}/${String(count).padStart(4, '0')}`;

    const order = await prisma.$transaction(async (tx) => {
      const created = await tx.order.create({
        data: {
          docNo,
          type: OrderType.EMERGENCY,
          dietDate,
          window: OrderWindow.A,
          deliveryAt,
          status: OrderStatus.DRAFT,
          lines: {
            create: body.items.map((item) => {
              const fi = foodItems.find((f) => f.id === item.foodItemId)!;
              const sup = supByGroup.get(fi.groupNo) ?? fallbackSup;
              return {
                foodItemId: fi.id,
                supplierId: sup.id,
                dietsQty: item.qty,
                extrasQty: 0,
                grossQty: item.qty,
                donationQty: 0,
                cutPct: 0,
                netQty: item.qty,
                orderQty: item.qty,
                orderUnit: fi.orderUnit,
                unitPrice: priceMap.get(fi.id) ?? 0,
                isMorningItem: fi.isMorning,
                channel: sup.orderChannel,
                calcTrace: { sourceRef: `Emergency top-up order (${body.note || 'late admissions'})`, groups: [] },
              };
            }),
          },
        },
        include: { lines: { include: { foodItem: true, supplier: true } } },
      });

      await writeAudit({
        userId: user.id,
        action: 'EMERGENCY_ORDER_CREATED',
        entity: 'Order',
        entityId: created.id,
        after: { docNo, lineCount: body.items.length },
        tx,
      });

      return created;
    });

    return NextResponse.json({ order }, { status: 201 });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/orders');
  }
}
