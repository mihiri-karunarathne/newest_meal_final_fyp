import { NextRequest, NextResponse } from 'next/server';
import { AgreementEndReason } from '@prisma/client';
import { z } from 'zod';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { AppError } from '@/lib/errors';
import { OTHER_REQUIRED_MESSAGE } from '@/domain/other-choice';
import { formatDesignation, formatRoleLabel } from '@/lib/role-labels';
import { todayColomboDate } from '@/lib/time';
import { enumerateMonths, saveMonthlyLimit } from '@/server/services/limits.service';
import { upsertSupplierItemPrices } from '@/server/services/price-list.service';
import {
  AGREEMENT_TYPE_LABELS,
  calculateMonthlyShortageDeduction,
  checkAgreementOverlap,
  COMPLAINT_REASON_LABELS,
  computeAgreementMoneySummary,
  computeBillBadges,
  END_REASON_LABELS,
  friendlyGroupName,
  getAgreementStatus,
} from '@/server/services/vendors.service';
import { agreementCoversItem } from '@/server/services/item-availability.service';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireSessionUser();
    assertCan(user, 'vendor:view');

    const today = todayColomboDate();
    const currentMonth = today.slice(0, 7);

    const agreement = await prisma.supplierAgreement.findUnique({
      where: { id },
      include: {
        supplier: true,
        standbyArrangement: { select: { id: true, contractRef: true, validFrom: true, validTo: true } },
        addedBy: { select: { id: true, fullName: true, designation: true, roles: { select: { role: true } } } },
        updatedBy: { select: { id: true, fullName: true, designation: true } },
        scopes: {
          include: {
            foodGroup: { select: { no: true, name: true } },
            foodItem: { select: { id: true, serial: true, name: true, groupNo: true, orderUnit: true } },
          },
        },
        bills: {
          include: { enteredBy: { select: { fullName: true } } },
          orderBy: { billMonth: 'desc' },
        },
        reviews: {
          include: {
            createdBy: { select: { id: true, fullName: true, designation: true, roles: { select: { role: true } } } },
            resolvedBy: { select: { id: true, fullName: true, designation: true } },
            order: { select: { id: true, docNo: true, dietDate: true } },
            receipt: { select: { id: true, at: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!agreement) throw new AppError('NOT_FOUND', 'Agreement not found.', 404);

    const includedGroupNos = agreement.scopes
      .filter((s) => !s.excluded && s.groupNo && !s.foodItemId)
      .map((s) => s.groupNo!);

    const [groupFoodItems, supplierHistory, priceItems] = await Promise.all([
      includedGroupNos.length > 0
        ? prisma.foodItem.findMany({
            where: { active: true, groupNo: { in: includedGroupNos } },
            include: { group: true },
            orderBy: [{ groupNo: 'asc' }, { serial: 'asc' }],
          })
        : Promise.resolve([]),
      prisma.supplierAgreement.findMany({
        where: { supplierId: agreement.supplierId },
        include: {
          addedBy: { select: { fullName: true } },
          scopes: { include: { foodGroup: true } },
        },
        orderBy: { startDate: 'desc' },
      }),
      prisma.priceListItem.findMany({
        where: { priceList: { active: true } },
        orderBy: { priceList: { createdAt: 'desc' } },
        select: { supplierId: true, foodItemId: true, price: true },
      }),
    ]);

    const priceMap = new Map<string, number>();
    for (const p of priceItems) {
      if (p.supplierId === agreement.supplierId && !priceMap.has(p.foodItemId)) {
        priceMap.set(p.foodItemId, Number(p.price));
      }
    }
    for (const p of priceItems) {
      if (!priceMap.has(p.foodItemId)) priceMap.set(p.foodItemId, Number(p.price));
    }

    const coveredItems = groupFoodItems.filter((fi) => agreementCoversItem(agreement, fi));
    const excludedItems = groupFoodItems.filter((fi) => !agreementCoversItem(agreement, fi));
    const coveredItemIds = coveredItems.map((fi) => fi.id);

    const [moneySummary, monthLimits] = await Promise.all([
      computeAgreementMoneySummary({
        id: agreement.id,
        supplierId: agreement.supplierId,
        startDate: agreement.startDate,
        endDate: agreement.endDate,
        agreedAmount: agreement.agreedAmount,
        bills: agreement.bills,
        coveredItemIds,
      }),
      coveredItemIds.length > 0
        ? prisma.monthlyLimit.findMany({
            where: {
              foodItemId: { in: coveredItemIds },
              month: {
                gte: agreement.startDate.slice(0, 7),
                lte: agreement.endDate.slice(0, 7),
              },
            },
            orderBy: { month: 'asc' },
          })
        : Promise.resolve([]),
    ]);

    // Group MonthlyLimit rows by foodItemId -> month map (reads directly from MonthlyLimit — single source of truth C-7.1!)
    const limitsByItem = new Map<
      string,
      Array<{
        month: string;
        qty: number;
        budgetRs: number | null;
        yearlyQty: number | null;
        yearlyBudgetRs: number | null;
        minRemainingRs: number | null;
      }>
    >();
    for (const r of monthLimits) {
      const list = limitsByItem.get(r.foodItemId) ?? [];
      list.push({
        month: r.month,
        qty: Number(r.qty),
        budgetRs: r.budgetRs !== null ? Number(r.budgetRs) : null,
        yearlyQty: r.yearlyQty !== null ? Number(r.yearlyQty) : null,
        yearlyBudgetRs: r.yearlyBudgetRs !== null ? Number(r.yearlyBudgetRs) : null,
        minRemainingRs: r.minRemainingRs !== null ? Number(r.minRemainingRs) : null,
      });
      limitsByItem.set(r.foodItemId, list);
    }

    // Enrich bills with Ordered this month (C-7.4), auto Health 945 deduction, payable, status & warning badges
    const enrichedBills = await Promise.all(
      agreement.bills.map(async (b) => {
        const orderedThisMonthRs = moneySummary.spendByMonth.get(b.billMonth) ?? 0;
        const { autoDeductionRs } = await calculateMonthlyShortageDeduction(agreement.supplierId, b.billMonth);
        const billAmount = Number(b.billAmount);
        const shortageDeduction = Number(b.shortageDeduction);
        const amountPayable = Number(Math.max(0, billAmount - shortageDeduction).toFixed(2));
        const amountPaid = b.amountPaid !== null ? Number(b.amountPaid) : null;
        const badgeInfo = computeBillBadges({
          billMonth: b.billMonth,
          billAmount,
          orderedThisMonthRs,
          amountPaid,
          paidDate: b.paidDate,
          enteredAt: b.enteredAt,
          receivedDate: b.receivedDate,
          today,
        });

        return {
          id: b.id,
          billMonth: b.billMonth,
          receivedDate: b.receivedDate,
          billAmount,
          orderedThisMonthRs,
          autoShortageDeductionRs: autoDeductionRs,
          shortageDeduction,
          deductionOverrideReason: b.deductionOverrideReason,
          amountPayable,
          amountPaid,
          paidDate: b.paidDate,
          voucherNo: b.voucherNo,
          status: badgeInfo.status,
          statusLabel: badgeInfo.statusLabel,
          badges: badgeInfo.badges,
          enteredByName: b.enteredBy.fullName,
          enteredAt: b.enteredAt.toISOString(),
        };
      }),
    );

    const st = getAgreementStatus(agreement.startDate, agreement.endDate, today);

    const itemAllowances = coveredItems.map((fi) => {
      const rows = limitsByItem.get(fi.id) ?? [];
      const currentRow = rows.find((r) => r.month === currentMonth) ?? rows[rows.length - 1] ?? null;
      const periodSpend = moneySummary.spendByItem.get(fi.id);
      return {
        foodItemId: fi.id,
        serial: fi.serial,
        name: fi.name,
        groupNo: fi.groupNo,
        groupLabel: friendlyGroupName(fi.groupNo, fi.group.name),
        orderUnit: fi.orderUnit,
        unitPriceRs: priceMap.get(fi.id) ?? 0,
        currentMonth: currentRow?.month ?? null,
        monthlyQty: currentRow?.qty ?? null,
        monthlyBudgetRs: currentRow?.budgetRs ?? null,
        yearlyQty: currentRow?.yearlyQty ?? null,
        yearlyBudgetRs: currentRow?.yearlyBudgetRs ?? null,
        minRemainingRs: currentRow?.minRemainingRs ?? null,
        months: rows,
        spentInAgreementPeriodRs: periodSpend?.spentRs ?? 0,
        qtyInAgreementPeriod: periodSpend?.qty ?? 0,
      };
    });

    return NextResponse.json({
      agreement: {
        id: agreement.id,
        supplierId: agreement.supplierId,
        supplier: {
          id: agreement.supplier.id,
          code: agreement.supplier.code,
          name: agreement.supplier.name,
          email: agreement.supplier.email,
          phone: agreement.supplier.phone,
          address: agreement.supplier.address,
          orderChannel: agreement.supplier.orderChannel,
        },
        type: agreement.type,
        typeLabel: AGREEMENT_TYPE_LABELS[agreement.type],
        standbyArrangement: agreement.standbyArrangement,
        reference: agreement.reference,
        startDate: agreement.startDate,
        endDate: agreement.endDate,
        agreedAmount: agreement.agreedAmount !== null ? Number(agreement.agreedAmount) : null,
        notes: agreement.notes,
        endedEarlyAt: agreement.endedEarlyAt?.toISOString() ?? null,
        endedReason: agreement.endedReason,
        endedReasonLabel: agreement.endedReason ? END_REASON_LABELS[agreement.endedReason] ?? agreement.endedReason : null,
        endedReasonOther: agreement.endedReasonOther,
        status: st.status,
        daysLeft: st.daysLeft,
        isEnded: st.isEnded,
        addedBy: {
          id: agreement.addedBy.id,
          fullName: agreement.addedBy.fullName,
          designation: formatDesignation(
            agreement.addedBy.designation,
            agreement.addedBy.roles.map((r) => r.role),
          ),
        },
        addedAt: agreement.addedAt.toISOString(),
        includedGroups: includedGroupNos.map((gNo) => ({
          groupNo: gNo,
          label: friendlyGroupName(gNo),
        })),
        excludedItems: excludedItems.map((fi) => ({
          id: fi.id,
          serial: fi.serial,
          name: fi.name,
          groupLabel: friendlyGroupName(fi.groupNo, fi.group.name),
        })),
      },
      itemAllowances,
      moneySummary: {
        agreedAmount: moneySummary.agreedAmount,
        allocatedRs: moneySummary.allocatedRs,
        allocatedExceedsAgreed: moneySummary.allocatedExceedsAgreed,
        orderedSoFarRs: moneySummary.orderedSoFarRs,
        paidSoFarRs: moneySummary.paidSoFarRs,
        remainingRs: moneySummary.remainingRs,
        pctUsed: moneySummary.pctUsed,
        usageTone: moneySummary.usageTone,
      },
      bills: enrichedBills,
      supplierHistory: supplierHistory.map((h) => ({
        id: h.id,
        reference: h.reference,
        type: h.type,
        typeLabel: AGREEMENT_TYPE_LABELS[h.type],
        startDate: h.startDate,
        endDate: h.endDate,
        status: getAgreementStatus(h.startDate, h.endDate, today).status,
        addedByName: h.addedBy.fullName,
        addedAt: h.addedAt.toISOString(),
        groups: h.scopes
          .filter((s) => !s.excluded && s.groupNo && !s.foodItemId)
          .map((s) => friendlyGroupName(s.groupNo!, s.foodGroup?.name)),
      })),
      reviews: agreement.reviews.map((rv) => ({
        id: rv.id,
        type: rv.type,
        rating: rv.rating,
        reason: rv.reason,
        reasonLabel: rv.reason ? COMPLAINT_REASON_LABELS[rv.reason] ?? rv.reason : null,
        reasonOther: rv.reasonOther,
        relatedDate: rv.relatedDate,
        orderDocNo: rv.order?.docNo ?? null,
        receiptId: rv.receipt?.id ?? null,
        comment: rv.comment,
        status: rv.status,
        resolvedByName: rv.resolvedBy?.fullName ?? null,
        resolvedAt: rv.resolvedAt?.toISOString() ?? null,
        resolutionNote: rv.resolutionNote,
        createdBy: {
          fullName: rv.createdBy.fullName,
          roleLabel: rv.createdBy.roles.map((r) => formatRoleLabel(r.role)).join(', '),
        },
        createdAt: rv.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/vendors/[id]');
  }
}

const patchAgreementSchema = z
  .discriminatedUnion('action', [
    z.object({
      action: z.literal('extend'),
      newEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      copyLastMonthLimits: z.boolean().default(true),
    }),
    z.object({
      action: z.literal('end_early'),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      reason: z.nativeEnum(AgreementEndReason),
      reasonOther: z.string().trim().max(240).optional().nullable(),
    }),
    z.object({
      action: z.literal('edit_contact'),
      email: z.string().email('Enter a valid email address').optional().or(z.literal('')),
      phone: z.string().trim().min(5, 'Enter a valid phone number').max(40),
      address: z.string().trim().max(240).optional().or(z.literal('')),
    }),
    z.object({
      action: z.literal('edit_dates'),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      agreedAmount: z.coerce.number().positive().nullable().optional(),
      notes: z.string().trim().max(600).optional().nullable(),
    }),
    z.object({
      action: z.literal('update_prices'),
      prices: z
        .array(
          z.object({
            foodItemId: z.string().min(1),
            unitPriceRs: z.coerce.number().positive(),
          }),
        )
        .default([]),
      allowances: z
        .array(
          z.object({
            foodItemId: z.string().min(1),
            budgetRs: z.coerce.number().min(0).nullable().optional(),
            yearlyBudgetRs: z.coerce.number().min(0).nullable().optional(),
            minRemainingRs: z.coerce.number().min(0).nullable().optional(),
          }),
        )
        .default([]),
    }),
  ])
  .superRefine((data, ctx) => {
    if (
      data.action === 'end_early' &&
      data.reason === AgreementEndReason.OTHER &&
      (!data.reasonOther || data.reasonOther.trim().length < 3)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['reasonOther'],
        message: OTHER_REQUIRED_MESSAGE,
        params: { appCode: 'OTHER_REQUIRED' },
      });
    }
  });

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireSessionUser();
    assertCan(user, 'vendor:manage');

    const body = parseBody(patchAgreementSchema, await req.json());
    const today = todayColomboDate();

    const existing = await prisma.supplierAgreement.findUnique({
      where: { id },
      include: { supplier: true, scopes: true },
    });
    if (!existing) throw new AppError('NOT_FOUND', 'Agreement not found.', 404);

    const statusInfo = getAgreementStatus(existing.startDate, existing.endDate, today);

    if (body.action === 'edit_contact') {
      const updatedSup = await prisma.$transaction(async (tx) => {
        const prev = {
          email: existing.supplier.email,
          phone: existing.supplier.phone,
          address: existing.supplier.address,
        };
        const sup = await tx.supplier.update({
          where: { id: existing.supplierId },
          data: {
            email: body.email ? body.email.trim() : null,
            phone: body.phone.trim(),
            address: body.address ? body.address.trim() : null,
          },
        });
        await writeAudit({
          userId: user.id,
          action: 'SUPPLIER_CONTACT_UPDATED',
          entity: 'Supplier',
          entityId: sup.id,
          before: prev,
          after: { email: sup.email, phone: sup.phone, address: sup.address },
          tx,
        });
        return sup;
      });
      return NextResponse.json({ supplier: updatedSup });
    }

    // Ended agreements are strictly read-only history (C-4.2, TC-AGR-07)
    if (statusInfo.isEnded) {
      throw new AppError('CONFLICT', 'Ended agreements are read-only history and cannot be edited.', 409);
    }

    const groupNos = existing.scopes.filter((s) => !s.excluded && s.groupNo && !s.foodItemId).map((s) => s.groupNo!);
    const excludedItemIds = existing.scopes.filter((s) => s.excluded && s.foodItemId).map((s) => s.foodItemId!);

    if (body.action === 'extend') {
      if (body.newEndDate <= existing.endDate) {
        throw new AppError('VALIDATION', 'New end date must be after the current end date.', 400, 'newEndDate');
      }

      const updated = await prisma.$transaction(async (tx) => {
        await checkAgreementOverlap(tx, {
          type: existing.type,
          startDate: existing.startDate,
          endDate: body.newEndDate,
          groupNos,
          excludedItemIds,
          excludeAgreementId: existing.id,
        });

        const row = await tx.supplierAgreement.update({
          where: { id: existing.id },
          data: { endDate: body.newEndDate, updatedById: user.id },
        });

        let copiedLimits = 0;
        if (body.copyLastMonthLimits && groupNos.length > 0) {
          const prevLastMonth = existing.endDate.slice(0, 7);
          const allNewMonths = enumerateMonths(existing.endDate, body.newEndDate).filter((m) => m > prevLastMonth);
          if (allNewMonths.length > 0) {
            const groupItems = await tx.foodItem.findMany({
              where: { active: true, groupNo: { in: groupNos } },
              select: { id: true, groupNo: true },
            });
            const coveredIds = groupItems.filter((fi) => agreementCoversItem(existing, fi)).map((fi) => fi.id);
            const lastLimits = await tx.monthlyLimit.findMany({
              where: { foodItemId: { in: coveredIds }, month: prevLastMonth },
            });
            for (const lim of lastLimits) {
              for (const m of allNewMonths) {
                const { skipped } = await saveMonthlyLimit(
                  tx,
                  user.id,
                  {
                    month: m,
                    foodItemId: lim.foodItemId,
                    qty: Number(lim.qty),
                    budgetRs: lim.budgetRs !== null ? Number(lim.budgetRs) : null,
                    yearlyQty: lim.yearlyQty !== null ? Number(lim.yearlyQty) : null,
                    yearlyBudgetRs: lim.yearlyBudgetRs !== null ? Number(lim.yearlyBudgetRs) : null,
                    minRemainingRs: lim.minRemainingRs !== null ? Number(lim.minRemainingRs) : null,
                  },
                  { overwriteExisting: false, source: `agreement-extend:${existing.id}` },
                );
                if (!skipped) copiedLimits++;
              }
            }
          }
        }

        await writeAudit({
          userId: user.id,
          action: 'AGREEMENT_EXTENDED',
          entity: 'SupplierAgreement',
          entityId: existing.id,
          before: { endDate: existing.endDate },
          after: { endDate: body.newEndDate, copyLastMonthLimits: body.copyLastMonthLimits, copiedLimits },
          tx,
        });

        return { row, copiedLimits };
      });

      return NextResponse.json({ agreement: updated.row, copiedLimits: updated.copiedLimits });
    }

    if (body.action === 'end_early') {
      if (body.endDate < existing.startDate || body.endDate > existing.endDate) {
        throw new AppError(
          'VALIDATION',
          'Early end date must fall between the agreement start date and current end date.',
          400,
          'endDate',
        );
      }

      // IMPORTANT (C-7.1): Ending early NEVER deletes MonthlyLimit rows.
      // C-7.2 automatically blocks items after the end date.
      const updated = await prisma.$transaction(async (tx) => {
        const row = await tx.supplierAgreement.update({
          where: { id: existing.id },
          data: {
            endDate: body.endDate,
            endedEarlyAt: new Date(),
            endedReason: body.reason,
            endedReasonOther: body.reason === AgreementEndReason.OTHER ? body.reasonOther!.trim() : null,
            updatedById: user.id,
          },
        });

        await writeAudit({
          userId: user.id,
          action: 'AGREEMENT_ENDED_EARLY',
          entity: 'SupplierAgreement',
          entityId: existing.id,
          before: { endDate: existing.endDate },
          after: {
            endDate: body.endDate,
            endedReason: body.reason,
            endedReasonOther: row.endedReasonOther,
          },
          tx,
        });

        return row;
      });

      return NextResponse.json({ agreement: updated });
    }

    if (body.action === 'update_prices') {
      if (body.prices.length === 0 && body.allowances.length === 0) {
        throw new AppError('VALIDATION', 'Provide at least one unit price or budget allowance to update.', 400);
      }

      const out = await prisma.$transaction(async (tx) => {
        let pricesUpdated = 0;
        if (body.prices.length > 0) {
          const r = await upsertSupplierItemPrices(tx, {
            userId: user.id,
            supplierId: existing.supplierId,
            items: body.prices,
            source: `agreement-csv:${existing.id}`,
            validFrom: existing.startDate,
            validTo: existing.endDate,
          });
          pricesUpdated = r.updatedCount;
        }

        let limitsUpdated = 0;
        if (body.allowances.length > 0) {
          const months = enumerateMonths(existing.startDate, existing.endDate);
          for (const al of body.allowances) {
            const hasAny =
              (al.budgetRs !== null && al.budgetRs !== undefined && al.budgetRs > 0) ||
              (al.yearlyBudgetRs !== null && al.yearlyBudgetRs !== undefined && al.yearlyBudgetRs > 0) ||
              (al.minRemainingRs !== null && al.minRemainingRs !== undefined && al.minRemainingRs > 0);
            if (!hasAny) continue;
            for (const m of months) {
              await saveMonthlyLimit(
                tx,
                user.id,
                {
                  month: m,
                  foodItemId: al.foodItemId,
                  qty: 0,
                  budgetRs: al.budgetRs ?? null,
                  yearlyQty: null,
                  yearlyBudgetRs: al.yearlyBudgetRs ?? null,
                  minRemainingRs: al.minRemainingRs ?? null,
                },
                { overwriteExisting: true, source: `agreement-csv:${existing.id}` },
              );
              limitsUpdated++;
            }
          }
        }

        return { pricesUpdated, limitsUpdated };
      });

      return NextResponse.json({
        pricesUpdated: out.pricesUpdated,
        limitsUpdated: out.limitsUpdated,
        message: `Updated ${out.pricesUpdated} agreed unit price(s)${out.limitsUpdated > 0 ? ` and ${out.limitsUpdated} monthly budget row(s)` : ''}.`,
      });
    }

    // edit_dates (e.g. Government supplier Ceylon Fisheries Corporation dates editable per TC-AGR-03)
    if (body.endDate <= body.startDate) {
      throw new AppError('VALIDATION', 'End date must be after start date.', 400, 'endDate');
    }

    const updated = await prisma.$transaction(async (tx) => {
      await checkAgreementOverlap(tx, {
        type: existing.type,
        startDate: body.startDate,
        endDate: body.endDate,
        groupNos,
        excludedItemIds,
        excludeAgreementId: existing.id,
      });

      const row = await tx.supplierAgreement.update({
        where: { id: existing.id },
        data: {
          startDate: body.startDate,
          endDate: body.endDate,
          agreedAmount: body.agreedAmount !== undefined ? body.agreedAmount : existing.agreedAmount,
          notes: body.notes !== undefined ? body.notes : existing.notes,
          updatedById: user.id,
        },
      });

      await writeAudit({
        userId: user.id,
        action: 'AGREEMENT_UPDATED',
        entity: 'SupplierAgreement',
        entityId: existing.id,
        before: {
          startDate: existing.startDate,
          endDate: existing.endDate,
          agreedAmount: existing.agreedAmount ? Number(existing.agreedAmount) : null,
        },
        after: {
          startDate: row.startDate,
          endDate: row.endDate,
          agreedAmount: row.agreedAmount ? Number(row.agreedAmount) : null,
        },
        tx,
      });

      return row;
    });

    return NextResponse.json({ agreement: updated });
  } catch (err) {
    return handleApiError(err, 'PATCH /api/v1/vendors/[id]');
  }
}
