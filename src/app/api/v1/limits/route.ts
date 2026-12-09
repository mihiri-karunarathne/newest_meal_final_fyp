import { NextRequest, NextResponse } from 'next/server';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { handleApiError, parseBody } from '@/server/http';
import { getFoodItemAvailabilities } from '@/server/services/item-availability.service';
import { monthlyLimitUpsertSchema, saveMonthlyLimit } from '@/server/services/limits.service';
import { upsertSupplierItemPrices } from '@/server/services/price-list.service';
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

export async function PUT(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'limit:manage');

    const body = parseBody(monthlyLimitUpsertSchema, await req.json());
    const month = body.month || todayColomboDate().slice(0, 7);

    const { row: saved } = await prisma.$transaction(async (tx) => {
      const limitRes = await saveMonthlyLimit(tx, user.id, {
        month,
        foodItemId: body.foodItemId,
        qty: body.qty,
        budgetRs: body.budgetRs,
        yearlyQty: body.yearlyQty,
        yearlyBudgetRs: body.yearlyBudgetRs,
        minRemainingRs: body.minRemainingRs,
      });

      if (body.unitPriceRs !== null && body.unitPriceRs !== undefined && body.unitPriceRs > 0) {
        // Resolve the supplier covering this food item (active agreement -> existing price list -> group supplier)
        const fi = await tx.foodItem.findUnique({
          where: { id: body.foodItemId },
          select: { id: true, groupNo: true },
        });
        const today = todayColomboDate();
        let targetSupplierId: string | null = null;
        if (fi) {
          const activeAg = await tx.supplierAgreement.findFirst({
            where: {
              startDate: { lte: today },
              endDate: { gte: today },
              scopes: { some: { excluded: false, OR: [{ foodItemId: fi.id }, { groupNo: fi.groupNo, foodItemId: null }] } },
            },
            orderBy: { startDate: 'desc' },
            select: { supplierId: true },
          });
          targetSupplierId = activeAg?.supplierId ?? null;
        }
        if (!targetSupplierId) {
          const existingPi = await tx.priceListItem.findFirst({
            where: { foodItemId: body.foodItemId, priceList: { active: true } },
            orderBy: { priceList: { createdAt: 'desc' } },
            select: { supplierId: true },
          });
          targetSupplierId = existingPi?.supplierId ?? null;
        }
        if (!targetSupplierId && fi) {
          const grpSup = await tx.supplierFoodGroup.findFirst({
            where: { groupNo: fi.groupNo },
            select: { supplierId: true },
          });
          targetSupplierId = grpSup?.supplierId ?? null;
        }
        if (targetSupplierId) {
          await upsertSupplierItemPrices(tx, {
            userId: user.id,
            supplierId: targetSupplierId,
            items: [{ foodItemId: body.foodItemId, unitPriceRs: body.unitPriceRs }],
            source: 'limits:update',
          });
        }
      }

      return limitRes;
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
