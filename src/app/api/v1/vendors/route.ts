import { NextRequest, NextResponse } from 'next/server';
import { AgreementType, OrderChannel } from '@prisma/client';
import { z } from 'zod';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { AppError } from '@/lib/errors';
import { formatDesignation } from '@/lib/role-labels';
import { formatColomboDateDisplay, todayColomboDate } from '@/lib/time';
import { enumerateMonths, saveMonthlyLimit } from '@/server/services/limits.service';
import { upsertSupplierItemPrices } from '@/server/services/price-list.service';
import {
  AGREEMENT_TYPE_LABELS,
  checkAgreementOverlap,
  formatDateRangeDisplay,
  friendlyGroupName,
  getAgreementStatus,
  getUncoveredRequiredGroups,
} from '@/server/services/vendors.service';
import { buildReportPdf, buildReportXlsx, TabularReport } from '@/server/documents/builder';

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'vendor:view');

    const { searchParams } = new URL(req.url);
    const exportFmt = searchParams.get('export')?.toLowerCase();
    const today = todayColomboDate();

    const [agreements, suppliers, foodGroups, standbyArrangements, priceItems, hospital] = await Promise.all([
      prisma.supplierAgreement.findMany({
        include: {
          supplier: true,
          standbyArrangement: { select: { id: true, contractRef: true, validFrom: true, validTo: true } },
          addedBy: { select: { id: true, fullName: true, designation: true, roles: { select: { role: true } } } },
          scopes: {
            include: {
              foodGroup: { select: { no: true, name: true } },
              foodItem: { select: { id: true, serial: true, name: true, groupNo: true } },
            },
          },
          bills: { select: { id: true, billMonth: true, billAmount: true, shortageDeduction: true, amountPaid: true, paidDate: true } },
          reviews: { select: { id: true, type: true, rating: true, status: true } },
        },
        orderBy: [{ startDate: 'desc' }, { addedAt: 'desc' }],
      }),
      prisma.supplier.findMany({
        where: { active: true },
        include: { foodGroups: true },
        orderBy: { name: 'asc' },
      }),
      prisma.foodGroup.findMany({
        include: {
          items: {
            where: { active: true },
            select: { id: true, serial: true, name: true, groupNo: true, orderUnit: true, baseUnit: true },
            orderBy: { serial: 'asc' },
          },
        },
        orderBy: { no: 'asc' },
      }),
      prisma.standbyArrangement.findMany({
        where: { active: true },
        include: { vendorSupplier: { select: { id: true, name: true } } },
        orderBy: { validTo: 'desc' },
      }),
      prisma.priceListItem.findMany({
        where: { priceList: { active: true } },
        orderBy: { priceList: { createdAt: 'desc' } },
        select: { foodItemId: true, price: true },
      }),
      exportFmt ? prisma.hospital.findFirst({ select: { name: true } }) : Promise.resolve(null),
    ]);

    const priceByFoodId: Record<string, number> = {};
    for (const p of priceItems) {
      if (!(p.foodItemId in priceByFoodId)) {
        priceByFoodId[p.foodItemId] = Number(p.price);
      }
    }

    const enriched = agreements.map((ag) => {
      const st = getAgreementStatus(ag.startDate, ag.endDate, today);
      const includedGroups = ag.scopes
        .filter((s) => !s.excluded && s.groupNo && !s.foodItemId)
        .map((s) => ({
          groupNo: s.groupNo!,
          label: friendlyGroupName(s.groupNo!, s.foodGroup?.name),
        }));
      const excludedItems = ag.scopes
        .filter((s) => s.excluded && s.foodItem)
        .map((s) => ({ id: s.foodItem!.id, serial: s.foodItem!.serial, name: s.foodItem!.name }));

      const rated = ag.reviews.filter((r) => r.rating !== null);
      const avgRating =
        rated.length > 0
          ? Number((rated.reduce((s, r) => s + (r.rating ?? 0), 0) / rated.length).toFixed(1))
          : null;
      const openComplaints = ag.reviews.filter((r) => r.type === 'COMPLAINT' && r.status === 'OPEN').length;
      const paidSoFarRs = Number(
        ag.bills.reduce((s, b) => s + (b.amountPaid ? Number(b.amountPaid) : 0), 0).toFixed(2),
      );

      const addedByDesignation = formatDesignation(
        ag.addedBy.designation,
        ag.addedBy.roles.map((r) => r.role),
      );

      return {
        id: ag.id,
        supplierId: ag.supplierId,
        supplierName: ag.supplier.name,
        supplierEmail: ag.supplier.email,
        supplierPhone: ag.supplier.phone,
        supplierAddress: ag.supplier.address,
        type: ag.type,
        typeLabel: AGREEMENT_TYPE_LABELS[ag.type],
        standbyArrangementId: ag.standbyArrangementId,
        reference: ag.reference,
        startDate: ag.startDate,
        endDate: ag.endDate,
        agreedAmount: ag.agreedAmount !== null ? Number(ag.agreedAmount) : null,
        notes: ag.notes,
        endedEarlyAt: ag.endedEarlyAt?.toISOString() ?? null,
        endedReason: ag.endedReason,
        endedReasonOther: ag.endedReasonOther,
        status: st.status,
        daysLeft: st.daysLeft,
        isEnded: st.isEnded,
        includedGroups,
        excludedItems,
        groupSummary:
          ag.type === AgreementType.STANDBY
            ? 'Ready-made meals (standby)'
            : includedGroups.map((g) => g.label).join(', ') || 'Selected items',
        addedBy: {
          id: ag.addedBy.id,
          fullName: ag.addedBy.fullName,
          designation: addedByDesignation,
        },
        addedAt: ag.addedAt.toISOString(),
        avgRating,
        reviewCount: ag.reviews.length,
        openComplaints,
        paidSoFarRs,
      };
    });

    if (exportFmt === 'pdf' || exportFmt === 'xlsx') {
      const report: TabularReport = {
        reportKey: 'vendors-agreements',
        title: 'Vendors & Supplier Agreements',
        formNo: 'MOH Circular 01-21/2015',
        hospitalName: hospital?.name || 'Base Hospital',
        periodLabel: `As at ${formatColomboDateDisplay(today)}`,
        columns: [
          { key: 'supplier', header: 'Supplier' },
          { key: 'type', header: 'Type' },
          { key: 'groups', header: 'Food groups' },
          { key: 'reference', header: 'Reference' },
          { key: 'dates', header: 'Dates' },
          { key: 'status', header: 'Status' },
          { key: 'addedBy', header: 'Added by' },
          { key: 'paid', header: 'Paid so far (Rs.)', align: 'right' },
        ],
        rows: enriched.map((ag) => ({
          supplier: ag.supplierName,
          type: ag.typeLabel,
          groups: ag.groupSummary,
          reference: ag.reference,
          dates: formatDateRangeDisplay(ag.startDate, ag.endDate),
          status: ag.status === 'ENDING_SOON' ? `Ending soon (${ag.daysLeft}d)` : ag.status,
          addedBy: `${ag.addedBy.fullName} (${ag.addedBy.designation})`,
          paid: ag.paidSoFarRs.toFixed(2),
        })),
        footerNote: 'Prepared under MOH General Circular 01-21/2015 (Paras 3, 12.10, 12.11, 18.2).',
      };

      if (exportFmt === 'xlsx') {
        const buf = await buildReportXlsx(report, `${user.fullName} (${user.designation})`);
        return new NextResponse(new Uint8Array(buf), {
          headers: {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': `attachment; filename="vendors_agreements_${today}.xlsx"`,
          },
        });
      }

      const pdf = await buildReportPdf(report, `${user.fullName} (${user.designation})`);
      return new NextResponse(new Uint8Array(pdf), {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `inline; filename="vendors_agreements_${today}.pdf"`,
        },
      });
    }

    const activeProvisionAgreements = agreements.filter(
      (ag) =>
        (ag.type === AgreementType.TENDER || ag.type === AgreementType.GOVERNMENT) &&
        ag.startDate <= today &&
        ag.endDate >= today,
    );
    const uncoveredGroups = getUncoveredRequiredGroups(activeProvisionAgreements, foodGroups);
    const endingSoon = enriched.filter((ag) => ag.status === 'ENDING_SOON');

    return NextResponse.json({
      today,
      agreements: enriched,
      endingSoon,
      uncoveredGroups,
      suppliers: suppliers.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        email: s.email,
        phone: s.phone,
        address: s.address,
        orderChannel: s.orderChannel,
        groupNos: s.foodGroups.map((g) => g.groupNo),
      })),
      foodGroups: foodGroups.map((g) => ({
        no: g.no,
        name: g.name,
        friendlyName: friendlyGroupName(g.no, g.name),
        items: g.items.map((it) => ({
          ...it,
          unitPriceRs: priceByFoodId[it.id] ?? 0,
        })),
      })),
      standbyArrangements: standbyArrangements.map((sa) => ({
        id: sa.id,
        contractRef: sa.contractRef,
        vendorSupplierId: sa.vendorSupplierId,
        vendorName: sa.vendorSupplier.name,
        validFrom: sa.validFrom.toISOString().slice(0, 10),
        validTo: sa.validTo.toISOString().slice(0, 10),
      })),
    });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/vendors');
  }
}

const createAgreementSchema = z.object({
  supplierId: z.string().min(1).optional(),
  newSupplier: z
    .object({
      name: z.string().trim().min(2, 'Enter supplier name').max(140),
      email: z.string().email('Enter a valid email').optional().or(z.literal('')),
      phone: z.string().trim().min(5, 'Enter phone number').max(40),
      address: z.string().trim().max(240).optional().or(z.literal('')),
    })
    .optional(),
  type: z.nativeEnum(AgreementType),
  standbyArrangementId: z.string().optional().nullable(),
  reference: z.string().trim().min(2, 'Enter tender or approval letter reference').max(120),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter start date (YYYY-MM-DD)'),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter end date (YYYY-MM-DD)'),
  agreedAmount: z.coerce.number().positive().nullable().optional(),
  notes: z.string().trim().max(600).optional().nullable(),
  groupNos: z.array(z.string()).default([]),
  excludedItemIds: z.array(z.string()).default([]),
  overwriteExistingLimits: z.boolean().default(false),
  allowances: z
    .array(
      z.object({
        foodItemId: z.string().min(1),
        qty: z.coerce.number().min(0).default(0),
        budgetRs: z.coerce.number().min(0).nullable().optional(),
        yearlyQty: z.coerce.number().min(0).nullable().optional(),
        yearlyBudgetRs: z.coerce.number().min(0).nullable().optional(),
        minRemainingRs: z.coerce.number().min(0).nullable().optional(),
        unitPriceRs: z.coerce.number().positive().nullable().optional(),
      }),
    )
    .default([]),
  prices: z
    .array(
      z.object({
        foodItemId: z.string().min(1),
        unitPriceRs: z.coerce.number().positive(),
      }),
    )
    .default([]),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'vendor:manage');

    const body = parseBody(createAgreementSchema, await req.json());

    if (!body.supplierId && !body.newSupplier) {
      throw new AppError('VALIDATION', 'Choose an existing supplier or add a new supplier.', 400, 'supplierId');
    }
    if (body.endDate <= body.startDate) {
      throw new AppError('VALIDATION', 'End date must be after start date.', 400, 'endDate');
    }
    if (body.type !== AgreementType.STANDBY && body.groupNos.length === 0) {
      throw new AppError('VALIDATION', 'Select at least one food group for this agreement.', 400, 'groupNos');
    }

    const result = await prisma.$transaction(async (tx) => {
      // 1. Non-overlap enforcement
      await checkAgreementOverlap(tx, {
        type: body.type,
        startDate: body.startDate,
        endDate: body.endDate,
        groupNos: body.groupNos,
        excludedItemIds: body.excludedItemIds,
      });

      // 2. Resolve or create Supplier
      let supplierId = body.supplierId;
      let supplierName = '';
      if (!supplierId && body.newSupplier) {
        const slug = body.newSupplier.name
          .toUpperCase()
          .replace(/[^A-Z0-9]+/g, '')
          .slice(0, 8);
        const code = `${slug || 'SUP'}${String(Date.now()).slice(-4)}`;
        const createdSup = await tx.supplier.create({
          data: {
            code,
            name: body.newSupplier.name,
            email: body.newSupplier.email ? body.newSupplier.email.trim() : null,
            phone: body.newSupplier.phone.trim(),
            address: body.newSupplier.address ? body.newSupplier.address.trim() : null,
            orderChannel: body.newSupplier.email ? OrderChannel.EMAIL : OrderChannel.PHONE,
          },
        });
        supplierId = createdSup.id;
        supplierName = createdSup.name;

        for (const gNo of body.groupNos) {
          await tx.supplierFoodGroup.upsert({
            where: { supplierId_groupNo: { supplierId, groupNo: gNo } },
            update: {},
            create: { supplierId, groupNo: gNo },
          });
        }
      } else {
        const sup = await tx.supplier.findUnique({ where: { id: supplierId! } });
        if (!sup) throw new AppError('NOT_FOUND', 'Selected supplier not found.', 404, 'supplierId');
        supplierName = sup.name;
      }

      // 3. Create SupplierAgreement + AgreementScopes
      const scopesData: Array<{ groupNo?: string | null; foodItemId?: string | null; excluded: boolean }> = [
        ...body.groupNos.map((gNo) => ({ groupNo: gNo, foodItemId: null, excluded: false })),
        ...body.excludedItemIds.map((fid) => ({ groupNo: null, foodItemId: fid, excluded: true })),
      ];

      const agreement = await tx.supplierAgreement.create({
        data: {
          supplierId: supplierId!,
          type: body.type,
          standbyArrangementId: body.type === AgreementType.STANDBY ? body.standbyArrangementId ?? null : null,
          reference: body.reference,
          startDate: body.startDate,
          endDate: body.endDate,
          agreedAmount: body.agreedAmount ?? null,
          notes: body.notes ?? null,
          addedById: user.id,
          scopes: { create: scopesData },
        },
        include: { supplier: true, scopes: true },
      });

      // 4. Write Step 4 MonthlyLimit rows + agreed unit prices
      //    through the shared helpers (C-7.1).
      const months = enumerateMonths(body.startDate, body.endDate);
      let limitsWritten = 0;
      let limitsSkipped = 0;

      const priceMap = new Map<string, number>();
      for (const p of body.prices) {
        if (p.unitPriceRs > 0) priceMap.set(p.foodItemId, p.unitPriceRs);
      }

      for (const al of body.allowances) {
        if (al.unitPriceRs !== null && al.unitPriceRs !== undefined && al.unitPriceRs > 0) {
          priceMap.set(al.foodItemId, al.unitPriceRs);
        }
        const hasAnyValue =
          (al.qty && al.qty > 0) ||
          (al.budgetRs !== null && al.budgetRs !== undefined && al.budgetRs > 0) ||
          (al.yearlyQty !== null && al.yearlyQty !== undefined && al.yearlyQty > 0) ||
          (al.yearlyBudgetRs !== null && al.yearlyBudgetRs !== undefined && al.yearlyBudgetRs > 0) ||
          (al.minRemainingRs !== null && al.minRemainingRs !== undefined && al.minRemainingRs > 0);
        if (!hasAnyValue) continue;

        for (const m of months) {
          const { skipped } = await saveMonthlyLimit(
            tx,
            user.id,
            {
              month: m,
              foodItemId: al.foodItemId,
              qty: al.qty ?? 0,
              budgetRs: al.budgetRs ?? null,
              yearlyQty: al.yearlyQty ?? null,
              yearlyBudgetRs: al.yearlyBudgetRs ?? null,
              minRemainingRs: al.minRemainingRs ?? null,
            },
            {
              overwriteExisting: body.overwriteExistingLimits,
              source: `agreement:${agreement.id}`,
            },
          );
          if (skipped) limitsSkipped++;
          else limitsWritten++;
        }
      }

      let pricesUpdated = 0;
      if (priceMap.size > 0) {
        const resPrices = await upsertSupplierItemPrices(tx, {
          userId: user.id,
          supplierId: supplierId!,
          items: [...priceMap.entries()].map(([foodItemId, unitPriceRs]) => ({ foodItemId, unitPriceRs })),
          source: `agreement:${agreement.id}`,
          validFrom: body.startDate,
          validTo: body.endDate,
        });
        pricesUpdated = resPrices.updatedCount;
      }

      await writeAudit({
        userId: user.id,
        action: 'AGREEMENT_CREATED',
        entity: 'SupplierAgreement',
        entityId: agreement.id,
        after: {
          supplierId: agreement.supplierId,
          supplierName,
          type: agreement.type,
          reference: agreement.reference,
          startDate: agreement.startDate,
          endDate: agreement.endDate,
          agreedAmount: agreement.agreedAmount ? Number(agreement.agreedAmount) : null,
          groupNos: body.groupNos,
          excludedItemIds: body.excludedItemIds,
          limitsWritten,
          limitsSkipped,
          pricesUpdated,
        },
        tx,
      });

      return { agreement, supplierName, limitsWritten, limitsSkipped, pricesUpdated };
    });

    const scopeLabel =
      body.type === AgreementType.STANDBY
        ? 'Standby meals'
        : body.groupNos.map((g) => friendlyGroupName(g)).join(', ');

    return NextResponse.json(
      {
        agreement: result.agreement,
        limitsWritten: result.limitsWritten,
        limitsSkipped: result.limitsSkipped,
        message: `${result.supplierName} agreement for ${scopeLabel} saved (${formatDateRangeDisplay(body.startDate, body.endDate)}).`,
      },
      { status: 201 },
    );
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/vendors');
  }
}
