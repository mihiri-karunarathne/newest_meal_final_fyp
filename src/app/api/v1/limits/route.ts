import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { getFoodItemAvailabilities } from '@/server/services/item-availability.service';
import { todayColomboDate } from '@/lib/time';

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'limit:view');

    const { searchParams } = new URL(req.url);
    const month = searchParams.get('month') || todayColomboDate().slice(0, 7);
    const q = searchParams.get('q')?.trim().toLowerCase() || '';
    const onlyConfigured = searchParams.get('onlyConfigured') === 'true';

    const map = await getFoodItemAvailabilities({ month });
    let items = [...map.values()];

    if (onlyConfigured) {
      items = items.filter(
        (i) =>
          i.monthlyBudgetRs !== null ||
          i.yearlyBudgetRs !== null ||
          i.monthlyQtyLimit !== null ||
          i.minRemainingRs !== null,
      );
    }

    if (q) {
      items = items.filter(
        (i) =>
          i.name.toLowerCase().includes(q) ||
          i.serial.toLowerCase().includes(q) ||
          i.groupName.toLowerCase().includes(q),
      );
    }

    // Sort: BLOCKED first, then LOW, then configured items, then alphabetical
    const rank = (s: string) => (s === 'BLOCKED' ? 0 : s === 'LOW' ? 1 : 2);
    items.sort((a, b) => {
      const ra = rank(a.availability.status);
      const rb = rank(b.availability.status);
      if (ra !== rb) return ra - rb;
      const ca = a.monthlyBudgetRs !== null || a.yearlyBudgetRs !== null || a.monthlyQtyLimit !== null ? 0 : 1;
      const cb = b.monthlyBudgetRs !== null || b.yearlyBudgetRs !== null || b.monthlyQtyLimit !== null ? 0 : 1;
      if (ca !== cb) return ca - cb;
      return a.serial.localeCompare(b.serial);
    });

    const blockedCount = items.filter((i) => i.availability.blocked).length;
    const lowCount = items.filter((i) => i.availability.status === 'LOW').length;

    return NextResponse.json({ month, items, blockedCount, lowCount });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/limits');
  }
}

const upsertSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  foodItemId: z.string().min(1),
  qty: z.coerce.number().min(0).default(0),
  budgetRs: z.coerce.number().min(0).nullable().optional(),
  yearlyQty: z.coerce.number().min(0).nullable().optional(),
  yearlyBudgetRs: z.coerce.number().min(0).nullable().optional(),
  minRemainingRs: z.coerce.number().min(0).nullable().optional(),
});

export async function PUT(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'limit:manage');

    const body = parseBody(upsertSchema, await req.json());
    const month = body.month || todayColomboDate().slice(0, 7);

    const normalizeOpt = (v: number | null | undefined) => (v === undefined || v === null || v === 0 ? null : v);

    const saved = await prisma.$transaction(async (tx) => {
      const prev = await tx.monthlyLimit.findUnique({
        where: { month_foodItemId: { month, foodItemId: body.foodItemId } },
      });

      const row = await tx.monthlyLimit.upsert({
        where: { month_foodItemId: { month, foodItemId: body.foodItemId } },
        update: {
          qty: body.qty,
          budgetRs: normalizeOpt(body.budgetRs),
          yearlyQty: normalizeOpt(body.yearlyQty),
          yearlyBudgetRs: normalizeOpt(body.yearlyBudgetRs),
          minRemainingRs: normalizeOpt(body.minRemainingRs),
        },
        create: {
          month,
          foodItemId: body.foodItemId,
          qty: body.qty,
          budgetRs: normalizeOpt(body.budgetRs),
          yearlyQty: normalizeOpt(body.yearlyQty),
          yearlyBudgetRs: normalizeOpt(body.yearlyBudgetRs),
          minRemainingRs: normalizeOpt(body.minRemainingRs),
        },
      });

      await writeAudit({
        userId: user.id,
        action: 'ITEM_BUDGET_LIMIT_SAVED',
        entity: 'MonthlyLimit',
        entityId: row.id,
        before: prev
          ? {
              qty: Number(prev.qty),
              budgetRs: prev.budgetRs ? Number(prev.budgetRs) : null,
              yearlyBudgetRs: prev.yearlyBudgetRs ? Number(prev.yearlyBudgetRs) : null,
              minRemainingRs: prev.minRemainingRs ? Number(prev.minRemainingRs) : null,
            }
          : null,
        after: {
          month,
          foodItemId: body.foodItemId,
          qty: Number(row.qty),
          budgetRs: row.budgetRs ? Number(row.budgetRs) : null,
          yearlyBudgetRs: row.yearlyBudgetRs ? Number(row.yearlyBudgetRs) : null,
          minRemainingRs: row.minRemainingRs ? Number(row.minRemainingRs) : null,
        },
        tx,
      });

      return row;
    });

    const refreshedMap = await getFoodItemAvailabilities({ month, foodItemIds: [body.foodItemId] });
    return NextResponse.json({
      limit: saved,
      item: refreshedMap.get(body.foodItemId) ?? null,
    });
  } catch (err) {
    return handleApiError(err, 'PUT /api/v1/limits');
  }
}
