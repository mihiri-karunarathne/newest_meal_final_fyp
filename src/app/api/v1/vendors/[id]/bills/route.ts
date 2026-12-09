import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { AppError } from '@/lib/errors';
import { todayColomboDate } from '@/lib/time';
import { aggregateCommittedSpend } from '@/server/services/item-availability.service';
import { calculateMonthlyShortageDeduction, computeBillBadges } from '@/server/services/vendors.service';

/**
 * GET /api/v1/vendors/[id]/bills?month=YYYY-MM
 * Previews Ordered this month (C-7.4) and Health 945 Shortage Deduction (C-6.1) for a bill month,
 * or returns all bills for this agreement.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireSessionUser();
    assertCan(user, 'vendor-bill:view');

    const agreement = await prisma.supplierAgreement.findUnique({ where: { id } });
    if (!agreement) throw new AppError('NOT_FOUND', 'Agreement not found.', 404);

    const { searchParams } = new URL(req.url);
    const month = searchParams.get('month');

    if (month && /^\d{4}-\d{2}$/.test(month)) {
      const [spend, shortage] = await Promise.all([
        aggregateCommittedSpend({
          supplierId: agreement.supplierId,
          startDate: `${month}-01`,
          endDate: `${month}-31`,
        }),
        calculateMonthlyShortageDeduction(agreement.supplierId, month),
      ]);

      return NextResponse.json({
        billMonth: month,
        orderedThisMonthRs: spend.totalSpentRs,
        autoShortageDeductionRs: shortage.autoDeductionRs,
        shortageCount: shortage.shortageCount,
      });
    }

    const bills = await prisma.supplierBill.findMany({
      where: { agreementId: id },
      orderBy: { billMonth: 'desc' },
    });
    return NextResponse.json({ bills });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/vendors/[id]/bills');
  }
}

const createBillSchema = z.object({
  billMonth: z.string().regex(/^\d{4}-\d{2}$/, 'Choose a valid bill month (YYYY-MM)'),
  receivedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid bill received date (YYYY-MM-DD)').optional(),
  billAmount: z.coerce.number().positive('Enter the supplier bill amount (Rs.)'),
  shortageDeduction: z.coerce.number().min(0).optional(),
  deductionOverrideReason: z.string().trim().max(300).optional().nullable(),
  amountPaid: z.coerce.number().min(0).nullable().optional(),
  paidDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().or(z.literal('')),
  voucherNo: z.string().trim().max(80).nullable().optional().or(z.literal('')),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireSessionUser();
    assertCan(user, 'vendor-bill:manage');

    const body = parseBody(createBillSchema, await req.json());
    const today = todayColomboDate();
    const receivedDate = body.receivedDate || today;
    if (receivedDate > today) {
      throw new AppError('VALIDATION', 'Bill received date cannot be in the future.', 422, 'receivedDate');
    }
    const agreement = await prisma.supplierAgreement.findUnique({ where: { id } });
    if (!agreement) throw new AppError('NOT_FOUND', 'Agreement not found.', 404);

    const existingMonthBill = await prisma.supplierBill.findUnique({
      where: { agreementId_billMonth: { agreementId: id, billMonth: body.billMonth } },
    });
    if (existingMonthBill) {
      throw new AppError(
        'CONFLICT',
        `A bill for ${body.billMonth} already exists for this agreement. Edit the existing bill to record payment.`,
        409,
        'billMonth',
      );
    }

    const [spend, shortage] = await Promise.all([
      aggregateCommittedSpend({
        supplierId: agreement.supplierId,
        startDate: `${body.billMonth}-01`,
        endDate: `${body.billMonth}-31`,
      }),
      calculateMonthlyShortageDeduction(agreement.supplierId, body.billMonth),
    ]);

    const deduction =
      body.shortageDeduction !== undefined ? Number(body.shortageDeduction.toFixed(2)) : shortage.autoDeductionRs;
    const overridden = Math.abs(deduction - shortage.autoDeductionRs) > 0.009;
    if (overridden && (!body.deductionOverrideReason || body.deductionOverrideReason.trim().length < 3)) {
      throw new AppError(
        'VALIDATION',
        'A reason is required when changing the automatic Health 945 shortage deduction.',
        422,
        'deductionOverrideReason',
      );
    }

    const bill = await prisma.$transaction(async (tx) => {
      const created = await tx.supplierBill.create({
        data: {
          agreementId: id,
          billMonth: body.billMonth,
          receivedDate,
          billAmount: body.billAmount,
          shortageDeduction: deduction,
          deductionOverrideReason: overridden ? body.deductionOverrideReason!.trim() : null,
          amountPaid: body.amountPaid && body.amountPaid > 0 ? body.amountPaid : null,
          paidDate: body.paidDate ? body.paidDate : null,
          voucherNo: body.voucherNo ? body.voucherNo.trim() : null,
          enteredById: user.id,
        },
      });

      await writeAudit({
        userId: user.id,
        action: 'SUPPLIER_BILL_SAVED',
        entity: 'SupplierBill',
        entityId: created.id,
        after: {
          agreementId: id,
          billMonth: created.billMonth,
          receivedDate: created.receivedDate,
          billAmount: Number(created.billAmount),
          shortageDeduction: Number(created.shortageDeduction),
          autoShortageDeduction: shortage.autoDeductionRs,
          amountPaid: created.amountPaid ? Number(created.amountPaid) : null,
          paidDate: created.paidDate,
          voucherNo: created.voucherNo,
        },
        tx,
      });

      return created;
    });

    const badgeInfo = computeBillBadges({
      billMonth: bill.billMonth,
      billAmount: Number(bill.billAmount),
      orderedThisMonthRs: spend.totalSpentRs,
      amountPaid: bill.amountPaid ? Number(bill.amountPaid) : null,
      paidDate: bill.paidDate,
      enteredAt: bill.enteredAt,
      receivedDate: bill.receivedDate,
      today,
    });

    return NextResponse.json(
      {
        bill: {
          ...bill,
          orderedThisMonthRs: spend.totalSpentRs,
          autoShortageDeductionRs: shortage.autoDeductionRs,
          amountPayable: Number(Math.max(0, Number(bill.billAmount) - Number(bill.shortageDeduction)).toFixed(2)),
          ...badgeInfo,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/vendors/[id]/bills');
  }
}

const patchBillSchema = z.object({
  billId: z.string().min(1),
  billAmount: z.coerce.number().positive().optional(),
  shortageDeduction: z.coerce.number().min(0).optional(),
  deductionOverrideReason: z.string().trim().max(300).optional().nullable(),
  amountPaid: z.coerce.number().positive('Enter amount paid (Rs.)').nullable().optional(),
  paidDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter paid date').nullable().optional(),
  voucherNo: z.string().trim().min(1, 'Enter voucher number').max(80).nullable().optional(),
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireSessionUser();
    assertCan(user, 'vendor-bill:manage');

    const body = parseBody(patchBillSchema, await req.json());
    const existing = await prisma.supplierBill.findFirst({
      where: { id: body.billId, agreementId: id },
      include: { agreement: true },
    });
    if (!existing) throw new AppError('NOT_FOUND', 'Bill not found.', 404);

    let overrideReason = existing.deductionOverrideReason;
    if (body.shortageDeduction !== undefined) {
      const { autoDeductionRs } = await calculateMonthlyShortageDeduction(
        existing.agreement.supplierId,
        existing.billMonth,
      );
      const overridden = Math.abs(body.shortageDeduction - autoDeductionRs) > 0.009;
      if (overridden && (!body.deductionOverrideReason || body.deductionOverrideReason.trim().length < 3)) {
        throw new AppError(
          'VALIDATION',
          'A reason is required when changing the automatic Health 945 shortage deduction.',
          422,
          'deductionOverrideReason',
        );
      }
      overrideReason = overridden ? body.deductionOverrideReason!.trim() : null;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.supplierBill.update({
        where: { id: existing.id },
        data: {
          billAmount: body.billAmount ?? existing.billAmount,
          shortageDeduction: body.shortageDeduction ?? existing.shortageDeduction,
          deductionOverrideReason: overrideReason,
          amountPaid: body.amountPaid !== undefined ? body.amountPaid : existing.amountPaid,
          paidDate: body.paidDate !== undefined ? body.paidDate : existing.paidDate,
          voucherNo: body.voucherNo !== undefined ? body.voucherNo : existing.voucherNo,
        },
      });

      await writeAudit({
        userId: user.id,
        action: row.amountPaid && row.paidDate ? 'SUPPLIER_BILL_PAID' : 'SUPPLIER_BILL_UPDATED',
        entity: 'SupplierBill',
        entityId: row.id,
        before: {
          billAmount: Number(existing.billAmount),
          shortageDeduction: Number(existing.shortageDeduction),
          amountPaid: existing.amountPaid ? Number(existing.amountPaid) : null,
          paidDate: existing.paidDate,
          voucherNo: existing.voucherNo,
        },
        after: {
          billAmount: Number(row.billAmount),
          shortageDeduction: Number(row.shortageDeduction),
          amountPaid: row.amountPaid ? Number(row.amountPaid) : null,
          paidDate: row.paidDate,
          voucherNo: row.voucherNo,
        },
        tx,
      });

      return row;
    });

    return NextResponse.json({ bill: updated });
  } catch (err) {
    return handleApiError(err, 'PATCH /api/v1/vendors/[id]/bills');
  }
}
