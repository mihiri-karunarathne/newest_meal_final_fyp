import { Prisma } from '@prisma/client';
import { writeAudit } from '../audit';

export interface SupplierItemPriceInput {
  foodItemId: string;
  unitPriceRs: number;
}

/**
 * Upserts supplier-agreed unit prices into the active hospital PriceList
 * (creating one if none exists) and records an AuditLog entry.
 */
export async function upsertSupplierItemPrices(
  tx: Prisma.TransactionClient,
  params: {
    userId: string;
    supplierId: string;
    items: SupplierItemPriceInput[];
    source?: string;
    validFrom?: string;
    validTo?: string;
  },
): Promise<{ priceListId: string; updatedCount: number }> {
  const validItems = params.items.filter(
    (it) => it.foodItemId && Number.isFinite(it.unitPriceRs) && it.unitPriceRs > 0,
  );
  if (validItems.length === 0) {
    return { priceListId: '', updatedCount: 0 };
  }

  let priceList = await tx.priceList.findFirst({
    where: { active: true },
    orderBy: { createdAt: 'desc' },
  });

  if (!priceList) {
    const now = new Date();
    const from = params.validFrom ? new Date(`${params.validFrom}T00:00:00Z`) : now;
    const to = params.validTo
      ? new Date(`${params.validTo}T23:59:59Z`)
      : new Date(Date.UTC(now.getUTCFullYear() + 1, now.getUTCMonth(), now.getUTCDate()));
    priceList = await tx.priceList.create({
      data: {
        label: `Hospital Tender Price List ${from.getUTCFullYear()}`,
        validFrom: from,
        validTo: to,
        active: true,
      },
    });
  }

  let updatedCount = 0;
  for (const item of validItems) {
    const rounded = Number(item.unitPriceRs.toFixed(2));
    await tx.priceListItem.upsert({
      where: {
        priceListId_supplierId_foodItemId: {
          priceListId: priceList.id,
          supplierId: params.supplierId,
          foodItemId: item.foodItemId,
        },
      },
      update: { price: rounded },
      create: {
        priceListId: priceList.id,
        supplierId: params.supplierId,
        foodItemId: item.foodItemId,
        price: rounded,
      },
    });
    updatedCount++;
  }

  await writeAudit({
    userId: params.userId,
    action: 'SUPPLIER_PRICES_UPDATED',
    entity: 'PriceList',
    entityId: priceList.id,
    after: {
      supplierId: params.supplierId,
      updatedCount,
      ...(params.source ? { source: params.source } : {}),
    },
    tx,
  });

  return { priceListId: priceList.id, updatedCount };
}
