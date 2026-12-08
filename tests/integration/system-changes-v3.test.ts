import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import {
  AgreementEndReason,
  AgreementType,
  ComplaintReason,
  OrderStatus,
  OrderType,
  OrderWindow,
  Role,
  VendorComplaintStatus,
  VendorReviewType,
} from '@prisma/client';
import { prisma } from '@/server/db';
import { assertCan } from '@/server/rbac';
import { SessionUser } from '@/server/auth/session';
import { formatDesignation, formatRoleLabel } from '@/lib/role-labels';
import { evaluateItemAvailability, NO_AGREEMENT_BLOCK_REASON } from '@/domain/item-availability';
import {
  aggregateCommittedSpend,
  getFoodItemAvailabilities,
} from '@/server/services/item-availability.service';
import { enumerateMonths, saveMonthlyLimit } from '@/server/services/limits.service';
import {
  calculateMonthlyShortageDeduction,
  checkAgreementOverlap,
  computeAgreementMoneySummary,
  computeBillBadges,
  getAgreementStatus,
} from '@/server/services/vendors.service';

const RUN_INTEGRATION = Boolean(process.env.DATABASE_URL);

function makeUser(roles: Role[], wardIds: string[] = []): SessionUser {
  return {
    id: 'test-user',
    username: 'test',
    fullName: 'Test User',
    designation: 'Test',
    email: null,
    roles,
    wardIds,
    mustChangePassword: false,
  };
}

describe('System Changes v3 — Unit & Pure Rules (C-3, C-4, C-5, C-6, C-7)', () => {
  it('TC-REN-01: displays Hospital Administrator for ADMIN while keeping role key ADMIN intact', () => {
    expect(Role.ADMIN).toBe('ADMIN');
    expect(formatRoleLabel(Role.ADMIN)).toBe('Hospital Administrator');
    expect(formatDesignation('System Administrator', [Role.ADMIN])).toBe('Hospital Administrator');
    expect(formatDesignation('Administrator', [Role.ADMIN])).toBe('Hospital Administrator');
    expect(formatDesignation('IT Admin', [Role.ADMIN])).toBe('Hospital Administrator');
    expect(formatDesignation('Approving Officer', [Role.APPROVER])).toBe('Approving Officer');
  });

  it('TC-VEN-02 & TC-PAY-06 & TC-REV-05: RBAC strictly enforces /vendors, bills, and /vendor-reviews access', () => {
    // /vendors view & manage
    expect(() => assertCan(makeUser([Role.ADMIN]), 'vendor:view')).not.toThrow();
    expect(() => assertCan(makeUser([Role.ADMIN]), 'vendor:manage')).not.toThrow();
    expect(() => assertCan(makeUser([Role.MGMT]), 'vendor:view')).not.toThrow();
    expect(() => assertCan(makeUser([Role.APPROVER]), 'vendor:view')).not.toThrow();
    expect(() => assertCan(makeUser([Role.MGMT]), 'vendor:manage')).toThrow(/does not permit/i);
    expect(() => assertCan(makeUser([Role.CLERK]), 'vendor:view')).toThrow(/does not permit/i);
    expect(() => assertCan(makeUser([Role.RECEIVING]), 'vendor:view')).toThrow(/does not permit/i);
    expect(() => assertCan(makeUser([Role.MO]), 'vendor:view')).toThrow(/does not permit/i);
    expect(() => assertCan(makeUser([Role.NO]), 'vendor:view')).toThrow(/does not permit/i);
    expect(() => assertCan(makeUser([Role.OVERSEER]), 'vendor:view')).toThrow(/does not permit/i);

    // Bills & payments money access
    expect(() => assertCan(makeUser([Role.ADMIN]), 'vendor-bill:manage')).not.toThrow();
    expect(() => assertCan(makeUser([Role.MGMT]), 'vendor-bill:view')).not.toThrow();
    expect(() => assertCan(makeUser([Role.CLERK]), 'vendor-bill:view')).toThrow(/does not permit/i);
    expect(() => assertCan(makeUser([Role.RECEIVING]), 'vendor-bill:view')).toThrow(/does not permit/i);

    // Vendor reviews
    expect(() => assertCan(makeUser([Role.CLERK]), 'vendor-review:write')).not.toThrow();
    expect(() => assertCan(makeUser([Role.RECEIVING]), 'vendor-review:write')).not.toThrow();
    expect(() => assertCan(makeUser([Role.APPROVER]), 'vendor-review:write')).not.toThrow();
    expect(() => assertCan(makeUser([Role.ADMIN]), 'vendor-review:resolve')).not.toThrow();
    expect(() => assertCan(makeUser([Role.CLERK]), 'vendor-review:resolve')).toThrow(/does not permit/i);
    expect(() => assertCan(makeUser([Role.MO]), 'vendor-review:write')).toThrow(/does not permit/i);
    expect(() => assertCan(makeUser([Role.NO]), 'vendor-review:write')).toThrow(/does not permit/i);
    expect(() => assertCan(makeUser([Role.OVERSEER]), 'vendor-review:write')).toThrow(/does not permit/i);
  });

  it('TC-AGR-06: flags agreements ending within 60 days as ENDING_SOON', () => {
    const soon = getAgreementStatus('2026-01-01', '2026-12-31', '2026-12-08');
    expect(soon.status).toBe('ENDING_SOON');
    expect(soon.daysLeft).toBe(23);
    expect(soon.isEnded).toBe(false);

    const ended = getAgreementStatus('2025-01-01', '2025-12-31', '2026-12-08');
    expect(ended.status).toBe('ENDED');
    expect(ended.isEnded).toBe(true);
  });

  it('TC-PAY-02 & TC-PAY-03: computes Payment due, Bill received late, and Check bill against orders badges', () => {
    const res = computeBillBadges({
      billMonth: '2026-07',
      billAmount: 400000,
      orderedThisMonthRs: 350000, // > 5% diff
      amountPaid: null,
      paidDate: null,
      enteredAt: new Date('2026-08-07T06:00:00Z'), // after 5th of Aug, and > 7 days before 2026-08-20
      today: '2026-08-20',
    });
    expect(res.status).toBe('BILL_RECEIVED');
    const codes = res.badges.map((b) => b.code);
    expect(codes).toContain('PAYMENT_DUE');
    expect(codes).toContain('BILL_LATE');
    expect(codes).toContain('CHECK_AGAINST_ORDERS');
  });

  it('TC-LNK-07: evaluateItemAvailability() without hasActiveAgreement matches legacy behaviour, and blocks when false', () => {
    const base = {
      foodItemId: 'item-1',
      serial: '2002',
      name: 'Papaw',
      orderUnit: 'kg',
      unitPriceRs: 260,
      monthlyQtyLimit: 100,
      monthlyBudgetRs: 26000,
      yearlyQtyLimit: null,
      yearlyBudgetRs: 300000,
      minRemainingRs: 500,
      mtdQtyUsed: 10,
      mtdSpentRs: 2600,
      ytdQtyUsed: 10,
      ytdSpentRs: 2600,
    };

    const legacy = evaluateItemAvailability(base);
    expect(legacy.status).toBe('AVAILABLE');
    expect(legacy.blocked).toBe(false);

    const noAg = evaluateItemAvailability({ ...base, hasActiveAgreement: false });
    expect(noAg.status).toBe('BLOCKED');
    expect(noAg.blocked).toBe(true);
    expect(noAg.blockReason).toBe(NO_AGREEMENT_BLOCK_REASON);
  });
});

describe.skipIf(!RUN_INTEGRATION)('System Changes v3 — PostgreSQL Integration Tests', () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('TC-LNK-08 & TC-AGR-03: seeded agreements keep all 163 item statuses intact and include Ceylon Fisheries Corporation', async () => {
    const cfc = await prisma.supplierAgreement.findFirst({
      where: { type: AgreementType.GOVERNMENT },
      include: { supplier: true, scopes: true },
    });
    expect(cfc).not.toBeNull();
    expect(cfc!.supplier.name).toBe('Ceylon Fisheries Corporation');
    expect(cfc!.scopes.some((s) => s.groupNo === '07' && !s.excluded)).toBe(true);

    const avail = await getFoodItemAvailabilities({ evalDate: '2026-12-08', month: '2026-12' });
    const noAgBlocked = [...avail.values()].filter((v) => v.noAgreementBlocked);
    expect(noAgBlocked.length).toBe(0);

    const apple = [...avail.values()].find((v) => v.serial === '2010')!;
    expect(apple.availability.blocked).toBe(true);
    expect(apple.availability.blockReason).toContain('Rs. 450.00');
    expect(apple.availability.blockReason).toContain('Rs. 500.00');
    expect(apple.activeAgreement?.supplierName).toBe('Sunrise Vegetable Suppliers');
  });

  it('TC-AGR-02: blocks overlapping Dry foods agreement with 422 AGREEMENT_OVERLAP', async () => {
    await expect(
      checkAgreementOverlap(prisma, {
        type: AgreementType.TENDER,
        startDate: '2026-06-01',
        endDate: '2026-12-31',
        groupNos: ['04'],
      }),
    ).rejects.toThrow(/Another supplier already supplies Dry foods for these dates\./i);
  });

  it('TC-LNK-01, TC-LNK-02, TC-LNK-03: shared saveMonthlyLimit writes YYYY-MM rows and respects Keep Existing', async () => {
    const admin = await prisma.user.findUniqueOrThrow({ where: { username: 'admin' } });
    const apple = await prisma.foodItem.findUniqueOrThrow({ where: { serial: '2010' } });
    const testMonths = enumerateMonths('2027-07-01', '2027-08-31');
    expect(testMonths).toEqual(['2027-07', '2027-08']);

    try {
      // Write 2027-07 and 2027-08 via shared helper
      await prisma.$transaction(async (tx) => {
        for (const m of testMonths) {
          await saveMonthlyLimit(tx, admin.id, {
            month: m,
            foodItemId: apple.id,
            qty: 10,
            budgetRs: 900,
            yearlyBudgetRs: 10800,
            minRemainingRs: 1000,
          });
        }
      });

      // TC-LNK-03: overwriteExisting = false leaves existing 2027-08 unchanged
      const keepRes = await prisma.$transaction((tx) =>
        saveMonthlyLimit(
          tx,
          admin.id,
          { month: '2027-08', foodItemId: apple.id, qty: 99, budgetRs: 99999 },
          { overwriteExisting: false },
        ),
      );
      expect(keepRes.skipped).toBe(true);
      expect(Number(keepRes.row.budgetRs)).toBe(900);

      // TC-LNK-02: editing 2027-08 to Rs. 5000 updates the exact same MonthlyLimit row
      await prisma.$transaction((tx) =>
        saveMonthlyLimit(tx, admin.id, {
          month: '2027-08',
          foodItemId: apple.id,
          qty: 10,
          budgetRs: 5000,
          yearlyBudgetRs: 10800,
          minRemainingRs: 1000,
        }),
      );
      const updated = await prisma.monthlyLimit.findUnique({
        where: { month_foodItemId: { month: '2027-08', foodItemId: apple.id } },
      });
      expect(Number(updated!.budgetRs)).toBe(5000);
    } finally {
      await prisma.monthlyLimit.deleteMany({
        where: { foodItemId: apple.id, month: { in: testMonths } },
      });
    }
  });

  it('TC-LNK-04, TC-LNK-05, TC-LNK-06, TC-LNK-12, TC-LNK-13: no-agreement block, substitute skip, time-travel lift, and firewood exempt', async () => {
    // Evaluate on 2028-06-15 where NO agreements exist yet
    const futureAvail = await getFoodItemAvailabilities({ evalDate: '2028-06-15', month: '2028-06' });
    const apple = [...futureAvail.values()].find((v) => v.serial === '2010')!;
    const rice = [...futureAvail.values()].find((v) => v.serial === '4031')!;
    const firewood = [...futureAvail.values()].find((v) => v.serial === 'FUEL-FW')!;

    // TC-LNK-04: Apple blocked with no-agreement reason
    expect(apple.noAgreementBlocked).toBe(true);
    expect(apple.availability.blocked).toBe(true);
    expect(apple.availability.blockReason).toBe(NO_AGREEMENT_BLOCK_REASON);

    // TC-LNK-05: Linked blocked substitutes are skipped (no Guava/Pears if they are linked & blocked)
    for (const sub of apple.suggestedSubstitutes) {
      if (sub.foodItemId) {
        const subRow = futureAvail.get(sub.foodItemId);
        expect(subRow?.availability.status).not.toBe('BLOCKED');
      }
    }

    // TC-LNK-12: Rice shows noAgreementBlocked metadata (never blocks order calculation)
    expect(rice.noAgreementBlocked).toBe(true);

    // TC-LNK-13: Firewood (group 08) is NEVER blocked by missing agreement
    expect(firewood.noAgreementBlocked).toBe(false);
    expect(firewood.availability.blocked).toBe(false);

    // TC-LNK-06: Create a Fruits agreement starting 2028-06-16 and check time-travel lift
    const admin = await prisma.user.findUniqueOrThrow({ where: { username: 'admin' } });
    const sunrise = await prisma.supplier.findUniqueOrThrow({ where: { code: 'SUNRISE' } });
    const tempAg = await prisma.supplierAgreement.create({
      data: {
        supplierId: sunrise.id,
        type: AgreementType.TENDER,
        reference: 'TEST-TT-2028',
        startDate: '2028-06-16',
        endDate: '2028-12-31',
        addedById: admin.id,
        scopes: { create: [{ groupNo: '02', excluded: false }] },
      },
    });
    try {
      const nextDayAvail = await getFoodItemAvailabilities({
        evalDate: '2028-06-16',
        month: '2028-06',
        foodItemIds: [apple.foodItemId],
      });
      const appleNextDay = nextDayAvail.get(apple.foodItemId)!;
      expect(appleNextDay.noAgreementBlocked).toBe(false);
      expect(appleNextDay.availability.blocked).toBe(false);
    } finally {
      await prisma.supplierAgreement.delete({ where: { id: tempAg.id } });
    }
  });

  it('TC-LNK-09, TC-LNK-10, TC-PAY-01, TC-PAY-04, TC-PAY-05: committed-order spend excludes DRAFT/CANCELLED & calculates Health 945 shortage deduction', async () => {
    const supplier = await prisma.supplier.findUniqueOrThrow({ where: { code: 'LANKADRY' } });
    const rice = await prisma.foodItem.findUniqueOrThrow({ where: { serial: '4031' } });
    const kitchen = await prisma.user.findUniqueOrThrow({ where: { username: 'kitchen.herath' } });

    const draftOrder = await prisma.order.create({
      data: {
        docNo: 'TEST/DRAFT/2029/01',
        type: OrderType.NORMAL,
        dietDate: '2029-07-10',
        window: OrderWindow.A,
        deliveryAt: new Date('2029-07-10T08:00:00Z'),
        status: OrderStatus.DRAFT,
        lines: {
          create: {
            foodItemId: rice.id,
            supplierId: supplier.id,
            dietsQty: 100,
            grossQty: 100,
            netQty: 100,
            orderQty: 100,
            orderUnit: 'kg',
            unitPrice: 200,
            calcTrace: {},
          },
        },
      },
    });

    const approvedOrder = await prisma.order.create({
      data: {
        docNo: 'TEST/APP/2029/01',
        type: OrderType.NORMAL,
        dietDate: '2029-07-12',
        window: OrderWindow.A,
        deliveryAt: new Date('2029-07-12T08:00:00Z'),
        status: OrderStatus.APPROVED,
        lines: {
          create: {
            foodItemId: rice.id,
            supplierId: supplier.id,
            dietsQty: 200,
            grossQty: 200,
            netQty: 200,
            orderQty: 200,
            orderUnit: 'kg',
            unitPrice: 200, // Rs. 40,000 committed
            calcTrace: {},
          },
        },
      },
      include: { lines: true },
    });

    const receipt = await prisma.receipt.create({
      data: {
        orderId: approvedOrder.id,
        receivedByUserId: kitchen.id,
        lines: {
          create: {
            orderLineId: approvedOrder.lines[0]!.id,
            orderedQty: 200,
            receivedQty: 140,
            status: 'SHORT',
            shortage: {
              create: {
                shortQty: 60, // 60 kg * Rs. 200 = Rs. 12,000 shortage deduction!
                reason: 'SUPPLIER_SHORT',
              },
            },
          },
        },
      },
    });

    try {
      // TC-LNK-09: Only APPROVED (Rs. 40,000) counted; DRAFT (Rs. 20,000) excluded!
      const spend = await aggregateCommittedSpend({
        supplierId: supplier.id,
        startDate: '2029-07-01',
        endDate: '2029-07-31',
      });
      expect(spend.totalSpentRs).toBe(40000);

      // TC-PAY-01: Health 945 shortage deduction = Rs. 12,000
      const shortage = await calculateMonthlyShortageDeduction(supplier.id, '2029-07');
      expect(shortage.autoDeductionRs).toBe(12000);

      // TC-PAY-04 & TC-PAY-05: 80% amber badge and no-agreed-amount behaviour
      const summaryAmber = await computeAgreementMoneySummary({
        id: 'fake',
        supplierId: supplier.id,
        startDate: '2029-07-01',
        endDate: '2029-07-31',
        agreedAmount: 100000,
        bills: [{ amountPaid: 82000 }],
        coveredItemIds: [],
      });
      expect(summaryAmber.pctUsed).toBe(82);
      expect(summaryAmber.usageTone).toBe('amber');
      expect(summaryAmber.remainingRs).toBe(18000);

      const summaryNoAgreed = await computeAgreementMoneySummary({
        id: 'fake-2',
        supplierId: supplier.id,
        startDate: '2029-07-01',
        endDate: '2029-07-31',
        agreedAmount: null,
        bills: [{ amountPaid: 50000 }],
        coveredItemIds: [],
      });
      expect(summaryNoAgreed.remainingRs).toBeNull();
      expect(summaryNoAgreed.pctUsed).toBeNull();
      expect(summaryNoAgreed.paidSoFarRs).toBe(50000);
    } finally {
      await prisma.receipt.delete({ where: { id: receipt.id } });
      await prisma.order.deleteMany({ where: { id: { in: [draftOrder.id, approvedOrder.id] } } });
    }
  });

  it('TC-REV-02 & TC-AGR-05: DB constraints reject OTHER without 3+ char description on VendorReview & SupplierAgreement', async () => {
    const admin = await prisma.user.findUniqueOrThrow({ where: { username: 'admin' } });
    const ag = await prisma.supplierAgreement.findFirstOrThrow({ where: { reference: 'TND/2026/03-05' } });

    await expect(
      prisma.vendorReview.create({
        data: {
          supplierId: ag.supplierId,
          agreementId: ag.id,
          type: VendorReviewType.COMPLAINT,
          reason: ComplaintReason.OTHER,
          reasonOther: 'ab',
          comment: 'Test',
          status: VendorComplaintStatus.OPEN,
          createdById: admin.id,
        },
      }),
    ).rejects.toThrow(/chk_vendor_review_reason_other/i);

    await expect(
      prisma.supplierAgreement.create({
        data: {
          supplierId: ag.supplierId,
          type: AgreementType.TENDER,
          reference: 'BAD-OTHER-END',
          startDate: '2030-01-01',
          endDate: '2030-06-01',
          endedReason: AgreementEndReason.OTHER,
          endedReasonOther: '',
          addedById: admin.id,
        },
      }),
    ).rejects.toThrow(/chk_agreement_ended_reason_other/i);
  });
});
