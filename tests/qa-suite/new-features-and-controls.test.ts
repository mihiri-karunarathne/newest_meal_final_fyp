import fs from 'node:fs';
import path from 'node:path';
import Decimal from 'decimal.js';
import { Role } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { calculateOrder } from '@/domain/calculate-order';
import { checkMonthlyLimit, validateOverLimitLines } from '@/domain/limits';
import {
  canApproveOrder,
  canConfirmDonationReceipt,
  canConfirmScaleStep2,
  canReceiveOrder,
} from '@/domain/separation';
import { assertCan, getAllowedWardFilter } from '@/server/rbac';
import { SessionUser } from '@/server/auth/session';
import { REPORT_CATALOG } from '@/server/services/reports.service';
import { buildReportCsv, buildReportPdf, buildReportXlsx, TabularReport } from '@/server/documents/builder';
import { assertInternalEmailsAllowed, renderEmailContent } from '@/server/email/mailer';
import { ItemOrderMeta, PatientDietInput, SpiceRule } from '@/domain/types';

const ROOT = process.cwd();

function makeUser(role: Role, wardIds: string[] = ['ward-1']): SessionUser {
  return {
    id: `user-${role.toLowerCase()}`,
    username: role.toLowerCase(),
    fullName: `Test ${role}`,
    designation: role,
    email: `${role.toLowerCase()}@hospital.local`,
    roles: [role],
    wardIds,
    mustChangePassword: false,
  };
}

async function loadItemAvailabilityModule(): Promise<null | {
  evaluateItemAvailability: (input: Record<string, unknown>) => {
    status: string;
    blocked: boolean;
    blockReason: string | null;
    monthlyRemainingRs: number | null;
    yearlyRemainingRs: number | null;
    monthlyBudgetUsedPct: number | null;
  };
  selectSuggestedSubstitutes: (
    originalUnitPriceRs: number,
    candidates: Array<Record<string, unknown>>,
  ) => Array<{ name: string; unitPriceRs: number | null; note: string }>;
}> {
  const filePath = path.join(ROOT, 'src', 'domain', 'item-availability.ts');
  if (!fs.existsSync(filePath)) return null;
  // Use dynamic import so baseline C1 (commit 7bbde68) fails each test honestly instead of aborting the file
  return (await import(filePath)) as never;
}

function readRepoFile(relPath: string): string | null {
  const full = path.join(ROOT, relPath);
  if (!fs.existsSync(full)) return null;
  return fs.readFileSync(full, 'utf-8');
}

describe('RBAC, Reports, and Email Controls (v1.0.0 baseline & regression)', () => {
  it('TC-SEC-01: Only MO can execute diet:write; NO, ADMIN, CLERK, APPROVER, RECEIVING, MGMT, OVERSEER refused with 403', () => {
    expect(() => assertCan(makeUser(Role.MO), 'diet:write', { wardId: 'ward-1' })).not.toThrow();
    for (const role of [Role.NO, Role.ADMIN, Role.CLERK, Role.APPROVER, Role.RECEIVING, Role.MGMT, Role.OVERSEER]) {
      expect(() => assertCan(makeUser(role), 'diet:write', { wardId: 'ward-1' })).toThrow(/does not permit/i);
    }
  });

  it('TC-SEC-02: Ward scoping restricts MO/NO to assigned wards while hospital-wide CLERK is unrestricted', () => {
    const mo = makeUser(Role.MO, ['ward-1']);
    const no = makeUser(Role.NO, ['ward-1']);
    const clerk = makeUser(Role.CLERK, []);

    expect(() => assertCan(mo, 'diet:view', { wardId: 'ward-1' })).not.toThrow();
    expect(() => assertCan(mo, 'diet:view', { wardId: 'ward-2' })).toThrow(/assigned wards/i);
    expect(() => assertCan(no, 'patient:write', { wardId: 'ward-1' })).not.toThrow();
    expect(() => assertCan(no, 'patient:write', { wardId: 'ward-2' })).toThrow(/assigned wards/i);
    expect(() => assertCan(clerk, 'patient:view', { wardId: 'ward-99' })).not.toThrow();
    expect(getAllowedWardFilter(mo)).toEqual(['ward-1']);
    expect(getAllowedWardFilter(clerk)).toBeNull();
  });

  it('TC-SEC-03: Order management, approval, and receiving roles are strictly isolated', () => {
    expect(() => assertCan(makeUser(Role.CLERK), 'order:manage')).not.toThrow();
    expect(() => assertCan(makeUser(Role.APPROVER), 'order:manage')).toThrow();
    expect(() => assertCan(makeUser(Role.APPROVER), 'order:approve')).not.toThrow();
    expect(() => assertCan(makeUser(Role.CLERK), 'order:approve')).toThrow();
    expect(() => assertCan(makeUser(Role.RECEIVING), 'receiving:write')).not.toThrow();
    expect(() => assertCan(makeUser(Role.CLERK), 'receiving:write')).toThrow();
    expect(() => assertCan(makeUser(Role.APPROVER), 'receiving:write')).toThrow();
  });

  it('TC-RPT-01: REPORT_CATALOG registers all 15 circular reports with patient-name flags only on Health 31 and Health 32', () => {
    expect(REPORT_CATALOG).toHaveLength(15);
    const patientNamed = REPORT_CATALOG.filter((r) => r.containsPatientNames).map((r) => r.key).sort();
    expect(patientNamed).toEqual(['diet-sheet-h31', 'extras-h32']);
  });

  it('TC-RPT-02: buildReportPdf, buildReportXlsx, and buildReportCsv produce valid outputs', async () => {
    const sample: TabularReport = {
      reportKey: 'order-h730a',
      title: 'Order for Raw Provisions',
      formNo: 'Health 730 A',
      hospitalName: 'Base Hospital Gampola',
      periodLabel: '05 Dec 2026',
      columns: [
        { key: 'serial', header: 'Serial' },
        { key: 'item', header: 'Item' },
        { key: 'qty', header: 'Order Qty', align: 'right' },
      ],
      rows: [
        { serial: '4031', item: 'Red Raw Rice', qty: '3.18 kg' },
        { serial: '1040', item: 'Gotukola', qty: '1.50 kg' },
      ],
      signatureBlock: { approvedBy: 'Dr. Perera', approvedAt: '2026-12-05 12:05' },
    };

    const pdf = await buildReportPdf(sample, 'Diet Clerk');
    expect(pdf.subarray(0, 5).toString('utf-8')).toBe('%PDF-');

    const xlsx = await buildReportXlsx(sample, 'Diet Clerk');
    expect(xlsx.subarray(0, 2).toString('utf-8')).toBe('PK');
    expect(xlsx.length).toBeGreaterThan(2000);

    const csv = buildReportCsv(sample).toString('utf-8');
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('Red Raw Rice');
  });

  it('TC-EML-01: Supplier order email renders items and hospital footer without patient names', () => {
    const { html, text } = renderEmailContent(
      {
        emailCode: 'E-02',
        kind: 'SUPPLIER_ORDER',
        to: ['veg@supplier.example'],
        subject: 'DietDesk Order ORD-2026-001',
        titleLine: 'Approved Raw Provisions Order',
        introText: 'Please supply the following approved items by 06:00 tomorrow.',
        facts: [{ label: 'Order No.', value: 'ORD-2026-001' }],
        table: {
          headers: ['Serial', 'Item', 'Qty'],
          rows: [['1010', 'Pumpkin', '12.50 kg']],
        },
      },
      {
        hospitalName: 'Base Hospital Gampola',
        dietOfficeEmail: 'diet@hospital.local',
        dietOfficePhone: '081-2352261',
        refNo: 'ORD-2026-001',
      },
    );
    expect(html).toContain('ORD-2026-001');
    expect(html).toContain('Pumpkin');
    expect(text).toContain('Base Hospital Gampola');
    expect(html).not.toMatch(/BHT-|Patient Name/i);
  });

  it('TC-EML-02: assertInternalEmailsAllowed blocks external domains for patient-named reports', () => {
    expect(() => assertInternalEmailsAllowed(['supplier@external-vendor.com'], true)).toThrow(/internal hospital domains/i);
    expect(() => assertInternalEmailsAllowed(['mo@hospital.local'], true)).not.toThrow();
    expect(() => assertInternalEmailsAllowed(['supplier@external-vendor.com'], false)).not.toThrow();
  });

  it('TC-EML-03: renderEmailContent escapes HTML tags in user-supplied fields', () => {
    const { html } = renderEmailContent(
      {
        emailCode: 'E-01',
        kind: 'REMINDER',
        to: ['mo@hospital.local'],
        subject: 'Reminder',
        titleLine: 'Missing diets',
        introText: 'Check <script>alert(1)</script> beds.',
      },
      {
        hospitalName: 'Base Hospital',
        dietOfficeEmail: 'diet@hospital.local',
        dietOfficePhone: '011-0000000',
        refNo: 'REM-1',
      },
    );
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });
});

describe('New Feature 1: Budget Limits & Item Availability (v1.1.0)', () => {
  it('NEW-LIM-01: Monthly Rs. budget 10,000 with MTD spent 5,000 returns AVAILABLE with remaining 5,000.00', async () => {
    const mod = await loadItemAvailabilityModule();
    expect(mod, 'Missing v1.1.0 module src/domain/item-availability.ts').not.toBeNull();
    const res = mod!.evaluateItemAvailability({
      foodItemId: 'apple', serial: '2010', name: 'Apple', orderUnit: 'kg', unitPriceRs: 1200,
      monthlyQtyLimit: null, monthlyBudgetRs: 10000, yearlyQtyLimit: null, yearlyBudgetRs: null,
      minRemainingRs: 500, mtdQtyUsed: 4, mtdSpentRs: 5000, ytdQtyUsed: 4, ytdSpentRs: 5000,
    });
    expect(res.status).toBe('AVAILABLE');
    expect(res.blocked).toBe(false);
    expect(res.monthlyRemainingRs).toBe(5000);
  });

  it('NEW-LIM-02: MTD spent 9,000 of 10,000 triggers LOW (>= 90%)', async () => {
    const mod = await loadItemAvailabilityModule();
    expect(mod, 'Missing v1.1.0 module src/domain/item-availability.ts').not.toBeNull();
    const res = mod!.evaluateItemAvailability({
      foodItemId: 'apple', serial: '2010', name: 'Apple', orderUnit: 'kg', unitPriceRs: 1200,
      monthlyQtyLimit: null, monthlyBudgetRs: 10000, yearlyQtyLimit: null, yearlyBudgetRs: null,
      minRemainingRs: 500, mtdQtyUsed: 7.5, mtdSpentRs: 9000, ytdQtyUsed: 7.5, ytdSpentRs: 9000,
    });
    expect(res.status).toBe('LOW');
    expect(res.blocked).toBe(false);
    expect(res.monthlyBudgetUsedPct).toBe(90);
  });

  it('NEW-LIM-03: MTD spent 10,000 of 10,000 hard-blocks item (BLOCKED >= 100%)', async () => {
    const mod = await loadItemAvailabilityModule();
    expect(mod, 'Missing v1.1.0 module src/domain/item-availability.ts').not.toBeNull();
    const res = mod!.evaluateItemAvailability({
      foodItemId: 'apple', serial: '2010', name: 'Apple', orderUnit: 'kg', unitPriceRs: 1200,
      monthlyQtyLimit: null, monthlyBudgetRs: 10000, yearlyQtyLimit: null, yearlyBudgetRs: null,
      minRemainingRs: 500, mtdQtyUsed: 8.33, mtdSpentRs: 10000, ytdQtyUsed: 8.33, ytdSpentRs: 10000,
    });
    expect(res.status).toBe('BLOCKED');
    expect(res.blocked).toBe(true);
    expect(res.monthlyRemainingRs).toBe(0);
    expect(res.blockReason).toMatch(/exhausted/i);
  });

  it('NEW-LIM-04: Monthly budget 450 with block threshold 500 and 0 spent hard-blocks item', async () => {
    const mod = await loadItemAvailabilityModule();
    expect(mod, 'Missing v1.1.0 module src/domain/item-availability.ts').not.toBeNull();
    const res = mod!.evaluateItemAvailability({
      foodItemId: 'apple', serial: '2010', name: 'Apple', orderUnit: 'kg', unitPriceRs: 1200,
      monthlyQtyLimit: null, monthlyBudgetRs: 450, yearlyQtyLimit: null, yearlyBudgetRs: null,
      minRemainingRs: 500, mtdQtyUsed: 0, mtdSpentRs: 0, ytdQtyUsed: 0, ytdSpentRs: 0,
    });
    expect(res.status).toBe('BLOCKED');
    expect(res.blocked).toBe(true);
    expect(res.monthlyRemainingRs).toBe(450);
    expect(res.blockReason).toContain('Rs. 450.00');
    expect(res.blockReason).toContain('Rs. 500.00');
  });

  it('NEW-LIM-05: Exhausted yearly budget hard-blocks item even while monthly budget has funds', async () => {
    const mod = await loadItemAvailabilityModule();
    expect(mod, 'Missing v1.1.0 module src/domain/item-availability.ts').not.toBeNull();
    const res = mod!.evaluateItemAvailability({
      foodItemId: 'apple', serial: '2010', name: 'Apple', orderUnit: 'kg', unitPriceRs: 1200,
      monthlyQtyLimit: null, monthlyBudgetRs: 5000, yearlyQtyLimit: null, yearlyBudgetRs: 20000,
      minRemainingRs: 500, mtdQtyUsed: 0, mtdSpentRs: 0, ytdQtyUsed: 17, ytdSpentRs: 20000,
    });
    expect(res.status).toBe('BLOCKED');
    expect(res.yearlyRemainingRs).toBe(0);
    expect(res.blockReason).toMatch(/Yearly allocation/i);
  });

  it('NEW-LIM-06: Null budget caps keep item AVAILABLE without affecting existing behaviour', async () => {
    const mod = await loadItemAvailabilityModule();
    expect(mod, 'Missing v1.1.0 module src/domain/item-availability.ts').not.toBeNull();
    const res = mod!.evaluateItemAvailability({
      foodItemId: 'rice', serial: '4031', name: 'Red Raw Rice', orderUnit: 'kg', unitPriceRs: 185,
      monthlyQtyLimit: null, monthlyBudgetRs: null, yearlyQtyLimit: null, yearlyBudgetRs: null,
      minRemainingRs: null, mtdQtyUsed: 100, mtdSpentRs: 18500, ytdQtyUsed: 100, ytdSpentRs: 18500,
    });
    expect(res.status).toBe('AVAILABLE');
    expect(res.blocked).toBe(false);
    expect(res.monthlyRemainingRs).toBeNull();
  });

  it('NEW-LIM-07: Decimal precision across 1,500 lines at Rs. 33.33 produces exact remaining Rs. 5.00', async () => {
    const mod = await loadItemAvailabilityModule();
    expect(mod, 'Missing v1.1.0 module src/domain/item-availability.ts').not.toBeNull();
    let totalSpent = new Decimal(0);
    for (let i = 0; i < 1500; i++) {
      totalSpent = totalSpent.plus('33.33');
    }
    expect(totalSpent.toFixed(2)).toBe('49995.00');
    const res = mod!.evaluateItemAvailability({
      foodItemId: 'apple', serial: '2010', name: 'Apple', orderUnit: 'kg', unitPriceRs: 33.33,
      monthlyQtyLimit: null, monthlyBudgetRs: 50000, yearlyQtyLimit: null, yearlyBudgetRs: null,
      minRemainingRs: 500, mtdQtyUsed: 1500, mtdSpentRs: totalSpent.toNumber(), ytdQtyUsed: 1500, ytdSpentRs: totalSpent.toNumber(),
    });
    expect(res.monthlyRemainingRs).toBe(5);
    expect(res.status).toBe('BLOCKED');
  });

  it('NEW-LIM-08: MTD spend service filters strictly to committed order statuses (excluding DRAFT and RETURNED)', () => {
    const src = readRepoFile('src/server/services/item-availability.service.ts');
    expect(src, 'Missing src/server/services/item-availability.service.ts').not.toBeNull();
    expect(src).toContain('OrderStatus.APPROVED');
    expect(src).toContain('OrderStatus.SENT');
    expect(src).toContain('OrderStatus.RECEIVING');
    expect(src).toContain('OrderStatus.CLOSED');
    expect(src).not.toContain('OrderStatus.DRAFT');
    expect(src).not.toContain('OrderStatus.RETURNED');
  });

  it('NEW-LIM-09: CLERK and ADMIN permitted limit:manage and PUT /api/v1/limits records AuditLog', () => {
    const routeSrc = readRepoFile('src/app/api/v1/limits/route.ts');
    expect(routeSrc, 'Missing src/app/api/v1/limits/route.ts').not.toBeNull();
    expect(routeSrc).toContain("assertCan(user, 'limit:manage')");
    expect(routeSrc).toContain('writeAudit');
    expect(() => assertCan(makeUser(Role.CLERK), 'limit:manage' as never)).not.toThrow();
    expect(() => assertCan(makeUser(Role.ADMIN), 'limit:manage' as never)).not.toThrow();
  });

  it('NEW-LIM-10: MO, NO, RECEIVING, APPROVER, MGMT refused limit:manage with 403', () => {
    const rbacSrc = readRepoFile('src/server/rbac.ts');
    expect(rbacSrc).toContain("'limit:manage'");
    for (const role of [Role.MO, Role.NO, Role.RECEIVING, Role.APPROVER, Role.MGMT]) {
      expect(() => assertCan(makeUser(role), 'limit:manage' as never)).toThrow(/does not permit/i);
    }
  });

  it('NEW-LIM-11: MGMT, CLERK, ADMIN, APPROVER, MO permitted limit:view (GET /api/v1/limits)', () => {
    const routeSrc = readRepoFile('src/app/api/v1/limits/route.ts');
    expect(routeSrc, 'Missing src/app/api/v1/limits/route.ts').not.toBeNull();
    expect(routeSrc).toContain("assertCan(user, 'limit:view')");
    for (const role of [Role.MGMT, Role.CLERK, Role.ADMIN, Role.APPROVER, Role.MO]) {
      expect(() => assertCan(makeUser(role), 'limit:view' as never)).not.toThrow();
    }
    expect(() => assertCan(makeUser(Role.NO), 'limit:view' as never)).toThrow();
  });

  it('NEW-LIM-12: /limits page exists for Diet Clerk with editable Rs. caps, threshold, Blocked badge, and substitutes', () => {
    const pageSrc = readRepoFile('src/app/(app)/limits/page.tsx');
    expect(pageSrc, 'Missing src/app/(app)/limits/page.tsx').not.toBeNull();
    expect(pageSrc).toContain('/api/v1/limits');
    expect(pageSrc).toContain('minRemainingRs');
    expect(pageSrc).toContain('suggestedSubstitutes');
  });

  it('NEW-LIM-13: Existing monthly quantity limit check and Procurement Board ref validation remain unchanged', () => {
    expect(
      checkMonthlyLimit({
        monthToDateOrdered: new Decimal(85),
        thisOrderQty: new Decimal(10),
        monthlyLimit: new Decimal(100),
      }).status,
    ).toBe('WARN');
    expect(
      validateOverLimitLines([{ foodItemName: 'Coconuts', limitPct: new Decimal(105) }]).valid,
    ).toBe(false);
    expect(
      validateOverLimitLines([
        { foodItemName: 'Coconuts', limitPct: new Decimal(105), overLimitReason: 'Surge', procurementBoardRef: 'PB/2026/12' },
      ]).valid,
    ).toBe(true);
  });

  it('NEW-LIM-14: Configurable per-item block threshold flips item from AVAILABLE (Rs. 500) to BLOCKED (Rs. 1,000)', async () => {
    const mod = await loadItemAvailabilityModule();
    expect(mod, 'Missing v1.1.0 module src/domain/item-availability.ts').not.toBeNull();
    const base = {
      foodItemId: 'apple', serial: '2010', name: 'Apple', orderUnit: 'kg', unitPriceRs: 1200,
      monthlyQtyLimit: null, monthlyBudgetRs: 900, yearlyQtyLimit: null, yearlyBudgetRs: null,
      mtdQtyUsed: 0, mtdSpentRs: 0, ytdQtyUsed: 0, ytdSpentRs: 0,
    };
    const at500 = mod!.evaluateItemAvailability({ ...base, minRemainingRs: 500 });
    expect(at500.status).toBe('AVAILABLE');
    expect(at500.blocked).toBe(false);

    const at1000 = mod!.evaluateItemAvailability({ ...base, minRemainingRs: 1000 });
    expect(at1000.status).toBe('BLOCKED');
    expect(at1000.blocked).toBe(true);
    expect(at1000.blockReason).toContain('Rs. 900.00');
    expect(at1000.blockReason).toContain('Rs. 1000.00');
  });
});

describe('New Feature 2: Schedule 1 Substitutes & MO Hard-Blocking (v1.1.0)', () => {
  it('NEW-SUB-01: Suggests available cheaper Schedule 1 substitutes in circular rank order', async () => {
    const mod = await loadItemAvailabilityModule();
    expect(mod, 'Missing v1.1.0 module src/domain/item-availability.ts').not.toBeNull();
    const subs = mod!.selectSuggestedSubstitutes(1200, [
      { substituteName: 'Pears', substituteFoodItemId: null, substituteSerial: null, rank: 2, unitPriceRs: 950, availabilityStatus: 'AVAILABLE', remainingRs: 4000 },
      { substituteName: 'Guava', substituteFoodItemId: null, substituteSerial: null, rank: 1, unitPriceRs: 650, availabilityStatus: 'AVAILABLE', remainingRs: 5000 },
    ]);
    expect(subs.map((s) => s.name)).toEqual(['Guava', 'Pears']);
  });

  it('NEW-SUB-02: Excludes candidate substitute that is itself BLOCKED', async () => {
    const mod = await loadItemAvailabilityModule();
    expect(mod, 'Missing v1.1.0 module src/domain/item-availability.ts').not.toBeNull();
    const subs = mod!.selectSuggestedSubstitutes(1200, [
      { substituteName: 'Guava', substituteFoodItemId: null, substituteSerial: null, rank: 1, unitPriceRs: 650, availabilityStatus: 'BLOCKED', remainingRs: 0 },
      { substituteName: 'Pears', substituteFoodItemId: null, substituteSerial: null, rank: 2, unitPriceRs: 950, availabilityStatus: 'AVAILABLE', remainingRs: 4000 },
    ]);
    expect(subs.map((s) => s.name)).toEqual(['Pears']);
  });

  it('NEW-SUB-03: Excludes candidate substitute priced higher than original blocked item', async () => {
    const mod = await loadItemAvailabilityModule();
    expect(mod, 'Missing v1.1.0 module src/domain/item-availability.ts').not.toBeNull();
    const subs = mod!.selectSuggestedSubstitutes(1200, [
      { substituteName: 'Imported Grapes', substituteFoodItemId: null, substituteSerial: null, rank: 1, unitPriceRs: 1800, availabilityStatus: 'AVAILABLE', remainingRs: 9000 },
      { substituteName: 'Guava', substituteFoodItemId: null, substituteSerial: null, rank: 2, unitPriceRs: 650, availabilityStatus: 'AVAILABLE', remainingRs: 5000 },
    ]);
    expect(subs.map((s) => s.name)).toEqual(['Guava']);
  });

  it('NEW-SUB-04: Returns empty list cleanly when item has no nominated substitutes', async () => {
    const mod = await loadItemAvailabilityModule();
    expect(mod, 'Missing v1.1.0 module src/domain/item-availability.ts').not.toBeNull();
    expect(mod!.selectSuggestedSubstitutes(1200, [])).toEqual([]);
  });

  it('NEW-SUB-05: PUT /api/v1/patients/[id]/diet enforces 422 ITEM_UNAVAILABLE hard block with substitutes', () => {
    const dietRoute = readRepoFile('src/app/api/v1/patients/[id]/diet/route.ts');
    expect(dietRoute).not.toBeNull();
    expect(dietRoute).toContain('getFoodItemAvailabilities');
    expect(dietRoute).toContain("'ITEM_UNAVAILABLE'");
    expect(dietRoute).toContain('422');
    expect(dietRoute).toContain('suggestedSubstitutes');
  });

  it('NEW-SUB-09: GET /api/v1/wards/[id]/board enriches extraFoodItems with live availability and suggestedSubstitutes', () => {
    const boardRoute = readRepoFile('src/app/api/v1/wards/[id]/board/route.ts');
    expect(boardRoute).not.toBeNull();
    expect(boardRoute).toContain('getFoodItemAvailabilities');
    expect(boardRoute).toContain('suggestedSubstitutes');
    expect(boardRoute).toContain('blockReason');
  });
});

describe('New Feature 3: Read-Only Kitchen Status View (v1.1.0)', () => {
  it('NEW-KIT-01: GET /api/v1/kitchen-status exists and permits CLERK, RECEIVING, APPROVER, MGMT, ADMIN', () => {
    const routeSrc = readRepoFile('src/app/api/v1/kitchen-status/route.ts');
    expect(routeSrc, 'Missing src/app/api/v1/kitchen-status/route.ts').not.toBeNull();
    expect(routeSrc).toContain('export async function GET');
    expect(routeSrc).not.toMatch(/export async function (POST|PUT|PATCH|DELETE)/);
    for (const role of [Role.CLERK, Role.RECEIVING, Role.APPROVER, Role.MGMT, Role.ADMIN]) {
      expect(() => assertCan(makeUser(role), 'kitchen-status:view' as never)).not.toThrow();
    }
  });

  it('NEW-KIT-02: GET /api/v1/kitchen-status refuses MO, NO, and OVERSEER with 403', () => {
    const rbacSrc = readRepoFile('src/server/rbac.ts');
    expect(rbacSrc).toContain("'kitchen-status:view'");
    for (const role of [Role.MO, Role.NO, Role.OVERSEER]) {
      expect(() => assertCan(makeUser(role), 'kitchen-status:view' as never)).toThrow(/does not permit/i);
    }
  });

  it('NEW-KIT-03: CLERK still refused receiving:write (POST /orders/[id]/receipts) preserving Circ. para 11.1', () => {
    expect(() => assertCan(makeUser(Role.CLERK), 'receiving:write')).toThrow(/does not permit/i);
  });

  it('NEW-KIT-04: Kitchen status API exposes received vs ordered ingredients and Health 945 shortages', () => {
    const routeSrc = readRepoFile('src/app/api/v1/kitchen-status/route.ts');
    expect(routeSrc, 'Missing src/app/api/v1/kitchen-status/route.ts').not.toBeNull();
    expect(routeSrc).toContain('shortageEntry.findMany');
    expect(routeSrc).toContain('receiptLines');
  });

  it('NEW-KIT-05: Kitchen status API exposes nurse ward meal receipt checks', () => {
    const routeSrc = readRepoFile('src/app/api/v1/kitchen-status/route.ts');
    expect(routeSrc, 'Missing src/app/api/v1/kitchen-status/route.ts').not.toBeNull();
    expect(routeSrc).toContain('wardMealCheck.findMany');
  });

  it('NEW-KIT-06: Kitchen status API exposes active special situation and ready-made packet lines', () => {
    const routeSrc = readRepoFile('src/app/api/v1/kitchen-status/route.ts');
    expect(routeSrc, 'Missing src/app/api/v1/kitchen-status/route.ts').not.toBeNull();
    expect(routeSrc).toContain('getActiveSpecialSituation');
    expect(routeSrc).toContain('readyMadeLines');
  });

  it('NEW-KIT-07: /kitchen-status page renders read-only tabs without mutation requests', () => {
    const pageSrc = readRepoFile('src/app/(app)/kitchen-status/page.tsx');
    expect(pageSrc, 'Missing src/app/(app)/kitchen-status/page.tsx').not.toBeNull();
    expect(pageSrc).toContain('/api/v1/kitchen-status');
    expect(pageSrc).not.toMatch(/method:\s*['"](POST|PUT|PATCH|DELETE)['"]/i);
  });
});

describe('New Feature 4: Installable App / PWA (Deferred in v1.1.0 per owner decision)', () => {
  it('NEW-PWA-01: Web app manifest exists with DietDesk metadata', () => {
    const hasAppManifest = fs.existsSync(path.join(ROOT, 'src', 'app', 'manifest.ts'));
    const hasPublicManifest = fs.existsSync(path.join(ROOT, 'public', 'manifest.webmanifest'));
    expect(
      hasAppManifest || hasPublicManifest,
      'PWA manifest not present (deferred in v1.1.0 per owner decision)',
    ).toBe(true);
  });

  it('NEW-PWA-02: Service worker exists at public/sw.js', () => {
    const hasSw = fs.existsSync(path.join(ROOT, 'public', 'sw.js'));
    expect(hasSw, 'Service worker public/sw.js not present (deferred in v1.1.0 per owner decision)').toBe(true);
  });
});

describe('Additive Regression Checks (NEW-REG-01 .. NEW-REG-06)', () => {
  it('NEW-REG-01: Pre-existing domain unit test file exists intact', () => {
    const domainTests = readRepoFile('src/domain/__tests__/domain.test.ts');
    expect(domainTests).not.toBeNull();
    expect(domainTests).toContain('TC-CAL-01');
    expect(domainTests).toContain('TC-OTH-01');
  });

  it('NEW-REG-02: BR-5 worked example yields identical rice (3.18 kg), milk (378 g), and coconut (3)', () => {
    const spices: SpiceRule[] = [
      { foodItemSerial: '4020', foodItemName: 'Red Onions', gramsPerPortion: 8 },
      { foodItemSerial: '4008', foodItemName: 'Dried Chilies', gramsPerPortion: 4 },
      { foodItemSerial: '4012', foodItemName: 'Coriander', gramsPerPortion: 2 },
    ];
    const meta: Record<string, ItemOrderMeta> = {
      '4031': { serial: '4031', name: 'Red Raw Rice', groupNo: '04', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.01, unitPrice: 185, isMorningItem: false, supplierId: 's1', supplierName: 'S1', channel: 'EMAIL' },
      '1040': { serial: '1040', name: 'Gotukola', groupNo: '01', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.1, unitPrice: 420, isMorningItem: false, supplierId: 's2', supplierName: 'S2', channel: 'EMAIL' },
      '1010': { serial: '1010', name: 'Pumpkin', groupNo: '01', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.05, unitPrice: 160, isMorningItem: false, supplierId: 's2', supplierName: 'S2', channel: 'EMAIL' },
      '1012': { serial: '1012', name: 'Beans', groupNo: '01', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.05, unitPrice: 520, isMorningItem: false, supplierId: 's2', supplierName: 'S2', channel: 'EMAIL' },
      '6041': { serial: '6041', name: 'Milk powder', groupNo: '06', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.01, unitPrice: 2450, isMorningItem: true, supplierId: 's1', supplierName: 'S1', channel: 'EMAIL' },
      '4029': { serial: '4029', name: 'Tea', groupNo: '04', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.01, unitPrice: 1900, isMorningItem: true, supplierId: 's1', supplierName: 'S1', channel: 'EMAIL' },
      '4026': { serial: '4026', name: 'Sugar', groupNo: '04', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.1, unitPrice: 265, isMorningItem: true, supplierId: 's1', supplierName: 'S1', channel: 'EMAIL' },
      '4045': { serial: '4045', name: 'Coconuts', groupNo: '04', baseUnit: 'each', orderUnit: 'each', orderStep: 1, unitPrice: 95, isMorningItem: false, supplierId: 's1', supplierName: 'S1', channel: 'EMAIL' },
      '4044': { serial: '4044', name: 'Coconut Oil', groupNo: '04', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.05, unitPrice: 780, isMorningItem: false, supplierId: 's1', supplierName: 'S1', channel: 'EMAIL' },
      '1032': { serial: '1032', name: 'Limes', groupNo: '01', baseUnit: 'each', orderUnit: 'each', orderStep: 1, unitPrice: 35, isMorningItem: false, supplierId: 's2', supplierName: 'S2', channel: 'EMAIL' },
      '1033': { serial: '1033', name: 'Green Chilies', groupNo: '01', baseUnit: 'pods', orderUnit: 'pods', orderStep: 1, unitPrice: 2, isMorningItem: false, supplierId: 's2', supplierName: 'S2', channel: 'EMAIL' },
      '4030': { serial: '4030', name: 'Salt', groupNo: '04', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.05, unitPrice: 160, isMorningItem: false, supplierId: 's1', supplierName: 'S1', channel: 'EMAIL' },
      '2004': { serial: '2004', name: 'Banana', groupNo: '02', baseUnit: 'each', orderUnit: 'each', orderStep: 1, unitPrice: 28, isMorningItem: true, supplierId: 's2', supplierName: 'S2', channel: 'EMAIL' },
      '4020': { serial: '4020', name: 'Red Onions', groupNo: '04', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.01, unitPrice: 520, isMorningItem: false, supplierId: 's1', supplierName: 'S1', channel: 'EMAIL' },
      '4008': { serial: '4008', name: 'Dried Chilies', groupNo: '04', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.01, unitPrice: 1350, isMorningItem: false, supplierId: 's1', supplierName: 'S1', channel: 'EMAIL' },
      '4012': { serial: '4012', name: 'Coriander', groupNo: '04', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.01, unitPrice: 900, isMorningItem: false, supplierId: 's1', supplierName: 'S1', channel: 'EMAIL' },
    };
    const pts: PatientDietInput[] = [
      ...Array.from({ length: 10 }, (_, i) => ({
        patientId: `p-${i}`, wardId: 'W1', bedLabel: `${i + 1}`, bhtNo: `B-${i}`, ageYears: 35,
        dietTypeCode: 'NF', portion: 'FULL' as const, lunchFromHome: false, dinnerFromHome: false, allFromHome: false, takesMilk: true,
      })),
      ...Array.from({ length: 3 }, (_, i) => ({
        patientId: `h-${i}`, wardId: 'W1', bedLabel: `${11 + i}`, bhtNo: `H-${i}`, ageYears: 8,
        dietTypeCode: 'NF', portion: 'HALF' as const, lunchFromHome: false, dinnerFromHome: false, allFromHome: false, takesMilk: true,
      })),
      ...Array.from({ length: 2 }, (_, i) => ({
        patientId: `l-${i}`, wardId: 'W1', bedLabel: `${14 + i}`, bhtNo: `L-${i}`, ageYears: 40,
        dietTypeCode: 'NF', portion: 'FULL' as const, lunchFromHome: true, dinnerFromHome: false, allFromHome: false, takesMilk: true,
      })),
      {
        patientId: 'nd-1', wardId: 'W1', bedLabel: '16', bhtNo: 'ND-1', ageYears: 50,
        dietTypeCode: 'NF', portion: 'FULL' as const, lunchFromHome: false, dinnerFromHome: false, allFromHome: true, takesMilk: true,
      },
    ];
    const res = calculateOrder({ mode: 'ONE_ORDER', window: 'SINGLE', variant: 'V', patients: pts, vegetablePlan: [], spices, itemMeta: meta });
    expect(res.lines.find((l) => l.foodItemSerial === '4031')?.orderQty.toNumber()).toBe(3.18);
    expect(res.milkSummary.totalPowderGrams.toNumber()).toBe(378);
    expect(res.lines.find((l) => l.foodItemSerial === '4045')?.orderQty.toNumber()).toBe(3);
  });

  it('NEW-REG-03: Separation of duties (BR-6.4, BR-7.1, BR-8.3, BR-10.2) remains strictly enforced', () => {
    expect(canApproveOrder('u1', 'u1').allowed).toBe(false);
    expect(canReceiveOrder('u1', 'u1', 'u2').allowed).toBe(false);
    expect(canReceiveOrder('u2', 'u1', 'u2').allowed).toBe(false);
    expect(canConfirmScaleStep2('u1', 'u1').allowed).toBe(false);
    expect(canConfirmDonationReceipt('u1', 'u1').allowed).toBe(false);
  });

  it('NEW-REG-04: All 15 circular reports remain registered and CSV/XLSX/PDF builders intact', () => {
    expect(REPORT_CATALOG).toHaveLength(15);
    expect(typeof buildReportPdf).toBe('function');
    expect(typeof buildReportXlsx).toBe('function');
    expect(typeof buildReportCsv).toBe('function');
  });

  it('NEW-REG-05: Email rendering and internal-domain privacy rules remain unchanged', () => {
    expect(() => assertInternalEmailsAllowed(['outside@vendor.lk'], true)).toThrow();
    expect(() => assertInternalEmailsAllowed(['diet@hospital.local'], true)).not.toThrow();
  });

  it('NEW-REG-06: Prisma schema preserves all core models and adds only nullable budget columns', () => {
    const schema = readRepoFile('prisma/schema.prisma');
    expect(schema).not.toBeNull();
    for (const model of ['model User', 'model Ward', 'model Patient', 'model DietEntry', 'model Order', 'model MonthlyLimit', 'model AuditLog']) {
      expect(schema).toContain(model);
    }
    // In v1.1.0, budget columns on MonthlyLimit are optional (nullable) so migrations are strictly additive
    if (schema!.includes('budgetRs')) {
      expect(schema).toMatch(/budgetRs\s+Decimal\?/);
      expect(schema).toMatch(/yearlyBudgetRs\s+Decimal\?/);
      expect(schema).toMatch(/minRemainingRs\s+Decimal\?/);
    }
  });
});
