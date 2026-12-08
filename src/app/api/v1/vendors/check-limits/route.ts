import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { handleApiError, parseBody } from '@/server/http';
import { enumerateMonths } from '@/server/services/limits.service';

const checkSchema = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  foodItemIds: z.array(z.string()).default([]),
  groupNos: z.array(z.string()).default([]),
});

/**
 * Checks which months in [startDate, endDate] already have MonthlyLimit rows for the selected items,
 * and returns previous agreement's last-month allowances for "Fill from last agreement" (C-7.1).
 */
export async function POST(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'vendor:manage');

    const body = parseBody(checkSchema, await req.json());
    const months = enumerateMonths(body.startDate, body.endDate);

    const [existingRows, lastAgreement] = await Promise.all([
      body.foodItemIds.length > 0 && months.length > 0
        ? prisma.monthlyLimit.findMany({
            where: {
              foodItemId: { in: body.foodItemIds },
              month: { in: months },
            },
            include: { foodItem: { select: { id: true, name: true, serial: true } } },
            orderBy: [{ month: 'asc' }],
          })
        : Promise.resolve([]),
      body.groupNos.length > 0
        ? prisma.supplierAgreement.findFirst({
            where: {
              scopes: { some: { groupNo: { in: body.groupNos }, excluded: false } },
            },
            orderBy: { endDate: 'desc' },
            select: { id: true, reference: true, endDate: true, supplier: { select: { name: true } } },
          })
        : Promise.resolve(null),
    ]);

    const existingMonthsSet = new Set<string>();
    const conflictsByItem: Record<string, { itemName: string; months: string[] }> = {};
    for (const r of existingRows) {
      existingMonthsSet.add(r.month);
      if (!conflictsByItem[r.foodItemId]) {
        conflictsByItem[r.foodItemId] = { itemName: r.foodItem.name, months: [] };
      }
      conflictsByItem[r.foodItemId]!.months.push(r.month);
    }

    // Load last-month allowances from the most recent prior agreement covering these groups
    let lastAgreementAllowances: Array<{
      foodItemId: string;
      qty: number;
      budgetRs: number | null;
      yearlyQty: number | null;
      yearlyBudgetRs: number | null;
      minRemainingRs: number | null;
    }> = [];

    if (lastAgreement && body.foodItemIds.length > 0) {
      const lastMonth = lastAgreement.endDate.slice(0, 7);
      const prevRows = await prisma.monthlyLimit.findMany({
        where: {
          foodItemId: { in: body.foodItemIds },
          month: { lte: lastMonth },
        },
        orderBy: { month: 'desc' },
      });
      const seen = new Set<string>();
      for (const r of prevRows) {
        if (seen.has(r.foodItemId)) continue;
        seen.add(r.foodItemId);
        lastAgreementAllowances.push({
          foodItemId: r.foodItemId,
          qty: Number(r.qty),
          budgetRs: r.budgetRs !== null ? Number(r.budgetRs) : null,
          yearlyQty: r.yearlyQty !== null ? Number(r.yearlyQty) : null,
          yearlyBudgetRs: r.yearlyBudgetRs !== null ? Number(r.yearlyBudgetRs) : null,
          minRemainingRs: r.minRemainingRs !== null ? Number(r.minRemainingRs) : null,
        });
      }
    }

    return NextResponse.json({
      months,
      existingMonths: [...existingMonthsSet].sort(),
      conflictsByItem,
      lastAgreement: lastAgreement
        ? {
            id: lastAgreement.id,
            reference: lastAgreement.reference,
            supplierName: lastAgreement.supplier.name,
            endDate: lastAgreement.endDate,
          }
        : null,
      lastAgreementAllowances,
    });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/vendors/check-limits');
  }
}
