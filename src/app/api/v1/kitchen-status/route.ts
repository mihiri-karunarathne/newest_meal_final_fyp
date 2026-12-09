import { NextRequest, NextResponse } from 'next/server';
import { OrderStatus } from '@prisma/client';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { handleApiError } from '@/server/http';
import { getActiveSpecialSituation } from '@/server/services/day-order.service';
import { todayColomboDate } from '@/lib/time';
import { sortWardsNaturally } from '@/lib/ward-sort';

/**
 * Read-only Kitchen Status dashboard for Diet Clerk (and Kitchen/Approver/Mgmt/Admin).
 * Preserves separation of duties (BR-7.1): Diet Clerk can inspect receipts, shortages,
 * kitchen meal prep/distribution, and nurse ward meal checks without editing receipts.
 */
export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'kitchen-status:view');

    const { searchParams } = new URL(req.url);
    const dietDate = searchParams.get('date') || todayColomboDate();

    const [orders, shortages, wards, mealChecks, donations, activeSituation] = await Promise.all([
      prisma.order.findMany({
        where: {
          dietDate,
          status: {
            in: [
              OrderStatus.APPROVED,
              OrderStatus.SENT,
              OrderStatus.PARTLY_SENT,
              OrderStatus.RECEIVING,
              OrderStatus.CLOSED,
            ],
          },
        },
        include: {
          lines: {
            include: {
              foodItem: { select: { serial: true, name: true } },
              supplier: { select: { name: true } },
              receiptLines: { include: { shortage: true } },
            },
          },
          receipts: {
            include: {
              receivedBy: { select: { fullName: true } },
              lines: { include: { shortage: true, orderLine: { include: { foodItem: true } }, packetType: true } },
            },
            orderBy: { at: 'desc' },
          },
          readyMadeLines: { include: { ward: true, packetType: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.shortageEntry.findMany({
        include: {
          receiptLine: {
            include: {
              receipt: { include: { order: { select: { docNo: true, dietDate: true } }, receivedBy: { select: { fullName: true } } } },
              orderLine: { include: { foodItem: true, supplier: true } },
              packetType: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
      prisma.ward.findMany({
        where: { active: true },
        include: {
          patients: {
            where: { dischargedAt: null },
            include: { dietEntries: { where: { validTo: null }, take: 1 } },
          },
        },
        orderBy: { code: 'asc' },
      }),
      prisma.wardMealCheck.findMany({
        where: { dietDate },
        include: {
          ward: { select: { id: true, code: true, name: true } },
          checkedBy: { select: { fullName: true } },
          lines: true,
        },
        orderBy: { receivedAt: 'desc' },
      }),
      prisma.donation.findMany({
        include: {
          ward: { select: { name: true } },
          lines: { include: { foodItem: { select: { name: true } }, receivedBy: { select: { fullName: true } } } },
        },
        orderBy: { createdAt: 'desc' },
        take: 15,
      }),
      getActiveSpecialSituation(),
    ]);

    const orderSummaries = orders.map((o) => {
      const latestReceipt = o.receipts[0] ?? null;
      const totalLines = o.type === 'URGENT_READY_MADE' ? o.readyMadeLines.length : o.lines.length;
      const receivedLines = latestReceipt?.lines.length ?? 0;
      const shortageLines = latestReceipt?.lines.filter((l) => Boolean(l.shortage)).length ?? 0;

      const receiptStatus = !latestReceipt
        ? 'WAITING_DELIVERY'
        : shortageLines > 0
          ? 'RECEIVED_WITH_SHORTAGES'
          : 'RECEIVED_IN_FULL';

      return {
        id: o.id,
        docNo: o.docNo,
        type: o.type,
        window: o.window,
        status: o.status,
        deliveryAt: o.deliveryAt,
        totalLines,
        receivedLines,
        shortageLines,
        receiptStatus,
        receivedBy: latestReceipt?.receivedBy.fullName ?? null,
        receivedAt: latestReceipt?.at ?? null,
        lines: o.lines.map((l) => {
          const rec = l.receiptLines[0];
          return {
            id: l.id,
            serial: l.foodItem.serial,
            itemName: l.foodItem.name,
            supplierName: l.supplier.name,
            orderedQty: Number(l.orderQty),
            orderUnit: l.orderUnit,
            receivedQty: rec ? Number(rec.receivedQty) : null,
            receiptStatus: rec?.status ?? 'PENDING',
            shortageReason: rec?.shortage?.reason ?? null,
            shortageOtherText: rec?.shortage?.reasonOtherText ?? null,
          };
        }),
      };
    });

    // Kitchen meal prep / distribution totals per ward
    const distribution = sortWardsNaturally(wards).map((w) => {
      const countFor = (slot: 'EVENING_TEA' | 'DINNER' | 'MORNING_TEA' | 'LUNCH') => {
        let full = 0;
        let half = 0;
        let special = 0;
        for (const p of w.patients) {
          const d = p.dietEntries[0];
          if (!d || d.allFromHome) continue;
          if (slot === 'LUNCH' && d.lunchFromHome) continue;
          if (slot === 'DINNER' && d.dinnerFromHome) continue;
          if (d.dietTypeCode !== 'NF' && d.dietTypeCode !== 'NH') special++;
          else if (d.portion === 'HALF' || d.dietTypeCode === 'NH') half++;
          else full++;
        }
        return { full, half, special, total: full + half + special };
      };
      return {
        wardId: w.id,
        wardName: w.name,
        eveningTea: countFor('EVENING_TEA'),
        dinner: countFor('DINNER'),
        morningTea: countFor('MORNING_TEA'),
        lunch: countFor('LUNCH'),
      };
    });

    const summary = {
      ordersApproved: orderSummaries.length,
      ordersReceived: orderSummaries.filter((o) => o.receiptStatus !== 'WAITING_DELIVERY').length,
      ordersWithShortages: orderSummaries.filter((o) => o.receiptStatus === 'RECEIVED_WITH_SHORTAGES').length,
      mealChecksDone: mealChecks.length,
      mealChecksWithDifferences: mealChecks.filter((c) => !c.allAsOrdered || c.late).length,
      donationsWaitingKitchen: donations.filter((d) => d.status === 'RECORDED').length,
    };

    return NextResponse.json({
      dietDate,
      summary,
      orders: orderSummaries,
      shortages: shortages.map((s) => ({
        id: s.id,
        createdAt: s.createdAt,
        orderNo: s.receiptLine.receipt.order.docNo,
        dietDate: s.receiptLine.receipt.order.dietDate,
        itemName: s.receiptLine.orderLine?.foodItem.name ?? s.receiptLine.packetType?.name ?? 'Item',
        supplierName: s.receiptLine.orderLine?.supplier.name ?? 'Standby Vendor',
        shortQty: Number(s.shortQty),
        reason: s.reason,
        reasonOtherText: s.reasonOtherText,
        laterSuppliedQty: s.laterSuppliedQty ? Number(s.laterSuppliedQty) : null,
        receivedBy: s.receiptLine.receipt.receivedBy.fullName,
      })),
      distribution,
      mealChecks,
      donations,
      activeSituation,
    });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/kitchen-status');
  }
}
