import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { writeAudit } from '../audit';

export const monthlyLimitUpsertSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  foodItemId: z.string().min(1),
  qty: z.coerce.number().min(0).default(0),
  budgetRs: z.coerce.number().min(0).nullable().optional(),
  yearlyQty: z.coerce.number().min(0).nullable().optional(),
  yearlyBudgetRs: z.coerce.number().min(0).nullable().optional(),
  minRemainingRs: z.coerce.number().min(0).nullable().optional(),
  unitPriceRs: z.coerce.number().min(0).nullable().optional(),
});

export type MonthlyLimitUpsertInput = z.infer<typeof monthlyLimitUpsertSchema>;

function normalizeOpt(v: number | null | undefined): number | null {
  return v === undefined || v === null || v === 0 ? null : v;
}

/**
 * Shared validation + save + AuditLog helper used by BOTH `PUT /api/v1/limits`
 * and Supplier Agreement Step 4 / Extend (v3 C-7.1 — single write path).
 */
export async function saveMonthlyLimit(
  tx: Prisma.TransactionClient,
  userId: string,
  input: {
    month: string;
    foodItemId: string;
    qty: number;
    budgetRs?: number | null;
    yearlyQty?: number | null;
    yearlyBudgetRs?: number | null;
    minRemainingRs?: number | null;
  },
  options?: { overwriteExisting?: boolean; source?: string },
) {
  const parsed = monthlyLimitUpsertSchema.parse(input);
  const month = parsed.month!;
  const overwriteExisting = options?.overwriteExisting ?? true;

  const prev = await tx.monthlyLimit.findUnique({
    where: { month_foodItemId: { month, foodItemId: parsed.foodItemId } },
  });

  if (prev && !overwriteExisting) {
    return { row: prev, skipped: true };
  }

  const row = await tx.monthlyLimit.upsert({
    where: { month_foodItemId: { month, foodItemId: parsed.foodItemId } },
    update: {
      qty: parsed.qty,
      budgetRs: normalizeOpt(parsed.budgetRs),
      yearlyQty: normalizeOpt(parsed.yearlyQty),
      yearlyBudgetRs: normalizeOpt(parsed.yearlyBudgetRs),
      minRemainingRs: normalizeOpt(parsed.minRemainingRs),
    },
    create: {
      month,
      foodItemId: parsed.foodItemId,
      qty: parsed.qty,
      budgetRs: normalizeOpt(parsed.budgetRs),
      yearlyQty: normalizeOpt(parsed.yearlyQty),
      yearlyBudgetRs: normalizeOpt(parsed.yearlyBudgetRs),
      minRemainingRs: normalizeOpt(parsed.minRemainingRs),
    },
  });

  await writeAudit({
    userId,
    action: 'ITEM_BUDGET_LIMIT_SAVED',
    entity: 'MonthlyLimit',
    entityId: row.id,
    before: prev
      ? {
          qty: Number(prev.qty),
          budgetRs: prev.budgetRs ? Number(prev.budgetRs) : null,
          yearlyQty: prev.yearlyQty ? Number(prev.yearlyQty) : null,
          yearlyBudgetRs: prev.yearlyBudgetRs ? Number(prev.yearlyBudgetRs) : null,
          minRemainingRs: prev.minRemainingRs ? Number(prev.minRemainingRs) : null,
        }
      : null,
    after: {
      month,
      foodItemId: parsed.foodItemId,
      qty: Number(row.qty),
      budgetRs: row.budgetRs ? Number(row.budgetRs) : null,
      yearlyQty: row.yearlyQty ? Number(row.yearlyQty) : null,
      yearlyBudgetRs: row.yearlyBudgetRs ? Number(row.yearlyBudgetRs) : null,
      minRemainingRs: row.minRemainingRs ? Number(row.minRemainingRs) : null,
      ...(options?.source ? { source: options.source } : {}),
    },
    tx,
  });

  return { row, skipped: false };
}

/**
 * Generates inclusive YYYY-MM list between two YYYY-MM-DD dates.
 */
export function enumerateMonths(startDate: string, endDate: string): string[] {
  const [sy, sm] = startDate.slice(0, 7).split('-').map(Number);
  const [ey, em] = endDate.slice(0, 7).split('-').map(Number);
  if (!sy || !sm || !ey || !em) return [];

  const months: string[] = [];
  let y = sy;
  let m = sm;
  while (y < ey || (y === ey && m <= em)) {
    months.push(`${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
    if (months.length > 120) break; // safety guard
  }
  return months;
}
