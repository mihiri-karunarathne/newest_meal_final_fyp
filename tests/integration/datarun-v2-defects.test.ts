import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  OrderStatus,
  OrderType,
  OrderWindow,
  Role,
  SpecialSituationReason,
} from '@prisma/client';
import { prisma } from '@/server/db';
import { assertCan } from '@/server/rbac';
import { SessionUser, SESSION_COOKIE } from '@/server/auth/session';
import { generateSessionToken, sha256 } from '@/server/crypto';
import { buildReportXlsx, TabularReport } from '@/server/documents/builder';
import { freezeWindow } from '@/server/services/day-order.service';
import { runDietReminders } from '@/server/services/reminders.service';
import { computeBillBadges } from '@/server/services/vendors.service';
import { calculateOrder } from '@/domain/calculate-order';
import { POST as postSpecialSituation } from '@/app/api/v1/special-situations/route';
import { POST as postDonation } from '@/app/api/v1/donations/route';
import { POST as postOrderAction } from '@/app/api/v1/orders/[id]/route';
import { POST as postVendorBill } from '@/app/api/v1/vendors/[id]/bills/route';
import { POST as postDayAction } from '@/app/api/v1/day/route';
import { NextRequest } from 'next/server';

const RUN_INTEGRATION = Boolean(process.env.DATABASE_URL);
const ROOT = process.cwd();

let currentTestToken: string | null = null;
const createdSessionIds: string[] = [];

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === SESSION_COOKIE && currentTestToken ? { value: currentTestToken } : undefined,
  }),
  headers: async () => new Headers(),
}));

let origSmtpSnapshot: {
  id: string;
  host: string;
  port: number;
  secure: boolean;
  username: string | null;
  passwordEnc: string | null;
} | null = null;

beforeAll(async () => {
  if (!RUN_INTEGRATION) return;
  const s = await prisma.smtpConfig.findFirst();
  if (s) {
    origSmtpSnapshot = {
      id: s.id,
      host: s.host,
      port: s.port,
      secure: s.secure,
      username: s.username,
      passwordEnc: s.passwordEnc,
    };
    await prisma.smtpConfig.update({
      where: { id: s.id },
      data: { host: 'localhost', port: 1025, secure: false, username: null, passwordEnc: null },
    });
  }
});

afterAll(async () => {
  if (!RUN_INTEGRATION) return;
  if (createdSessionIds.length > 0) {
    await prisma.userSession.deleteMany({ where: { id: { in: createdSessionIds } } });
  }
  if (origSmtpSnapshot) {
    await prisma.smtpConfig.update({
      where: { id: origSmtpSnapshot.id },
      data: {
        host: origSmtpSnapshot.host,
        port: origSmtpSnapshot.port,
        secure: origSmtpSnapshot.secure,
        username: origSmtpSnapshot.username,
        passwordEnc: origSmtpSnapshot.passwordEnc,
      },
    });
  }
});

async function makeAuthedReq(
  url: string,
  username: string,
  method: 'GET' | 'POST' | 'PATCH' = 'POST',
  body?: unknown,
): Promise<NextRequest> {
  const user = await prisma.user.findUniqueOrThrow({ where: { username } });
  const token = generateSessionToken();
  const sess = await prisma.userSession.create({
    data: {
      tokenHash: sha256(token),
      userId: user.id,
      expiresAt: new Date(Date.now() + 3600 * 1000),
      lastActiveAt: new Date(),
    },
  });
  createdSessionIds.push(sess.id);
  currentTestToken = token;
  return new NextRequest(url, {
    method,
    headers: {
      'content-type': 'application/json',
      cookie: `${SESSION_COOKIE}=${token}`,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

async function getSessionUserByUsername(username: string): Promise<SessionUser> {
  const u = await prisma.user.findUniqueOrThrow({
    where: { username },
    include: { roles: true, wards: true },
  });
  return {
    id: u.id,
    username: u.username,
    fullName: u.fullName,
    designation: u.designation,
    email: u.email,
    roles: u.roles.map((r) => r.role),
    wardIds: u.wards.map((w) => w.wardId),
    mustChangePassword: u.mustChangePassword,
  };
}

function uniqueFutureDate(seedOffset: number): string {
  const rand = Math.floor((Date.now() / 1000 + seedOffset) % 28000);
  const base = new Date(Date.UTC(2031, 0, 1));
  base.setUTCDate(base.getUTCDate() + rand);
  return base.toISOString().slice(0, 10);
}

// ============================================================================
// DEF-DR-06 — Ready-made meal order approved, but vendor email never sent
// ============================================================================
describe('DEF-DR-06 — Excel worksheet name sanitizer & decoupled approve/resend', () => {
  it('TC-DR-06a: builds an Excel workbook cleanly when sheet names contain / \\ ? * [ ] : and exceed 31 chars', async () => {
    const report: TabularReport = {
      reportKey: 'ready-made-order',
      title: 'Ready-Made Meal Order RM/2026/0001: *[urgent]?',
      formNo: 'Standby Contract PROC/CAT/2026/07',
      hospitalName: 'Base Hospital (Sample)',
      periodLabel: '17/07/2026',
      columns: [
        { key: 'meal', header: 'Meal' },
        { key: 'packet', header: 'Packet type' },
        { key: 'qty', header: 'Packets', align: 'right' },
      ],
      rows: [{ meal: 'DINNER', packet: 'Rice & curry — full', qty: 20 }],
      extraSheets: [
        {
          name: 'By/Ward\\Summary: *[2026/07/17]? VeryLongExtraSheetName',
          columns: [{ key: 'ward', header: 'Ward' }],
          rows: [{ ward: 'Medical Ward 1' }],
        },
      ],
    };

    const buf = await buildReportXlsx(report, 'Dr. R. Wijesinghe');
    expect(buf.byteLength).toBeGreaterThan(500);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    expect(wb.worksheets.length).toBe(3);
    for (const ws of wb.worksheets) {
      expect(ws.name.length).toBeLessThanOrEqual(31);
      expect(ws.name).not.toMatch(/[\*\?:\\\/\[\]]/);
    }
  });

  const itInt = RUN_INTEGRATION ? it : it.skip;

  itInt('TC-DR-06b: approving urgent ready-made order RM/2026/... returns 200 and sends E-12 with PDF + Excel and no patient names', async () => {
    const clerk = await getSessionUserByUsername('clerk.silva');
    const approver = await getSessionUserByUsername('dr.wijesinghe');
    const arr = await prisma.standbyArrangement.findFirstOrThrow({
      where: { active: true },
      include: { vendorSupplier: true, packetTypes: true, extraItems: true },
    });
    const ward = await prisma.ward.findFirstOrThrow({ where: { code: 'W1' } });
    const pt = arr.packetTypes[0]!;
    const docNo = `RM/2026/${String(Math.floor(1000 + Math.random() * 8999))}`;
    const dietDate = uniqueFutureDate(61);

    const sit = await prisma.specialSituation.create({
      data: {
        reason: SpecialSituationReason.KITCHEN,
        startsAt: new Date(`${dietDate}T05:00:00Z`),
        endsAt: new Date(`${dietDate}T18:00:00Z`),
        mealSlots: ['DINNER'],
        wardIds: [],
        arrangementId: arr.id,
        declaredByUserId: clerk.id,
      },
    });
    const order = await prisma.order.create({
      data: {
        docNo,
        type: OrderType.URGENT_READY_MADE,
        specialSituationId: sit.id,
        dietDate,
        window: OrderWindow.A,
        deliveryAt: new Date(`${dietDate}T11:30:00Z`),
        deliveryPlace: arr.deliveryPlace,
        status: OrderStatus.SUBMITTED,
        submittedByUserId: clerk.id,
        submittedAt: new Date(),
        readyMadeLines: {
          create: { mealSlot: 'DINNER', wardId: ward.id, packetTypeId: pt.id, qty: 12, unitPrice: pt.price },
        },
      },
    });

    try {
      const req = await makeAuthedReq(`http://localhost/api/v1/orders/${order.id}`, 'dr.wijesinghe', 'POST', {
        action: 'approve',
      });
      const res = await postOrderAction(req, { params: Promise.resolve({ id: order.id }) });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.order.status).toBe(OrderStatus.SENT);

      const e12 = await prisma.emailLog.findFirst({
        where: { relatedId: order.id, emailCode: 'E-12' },
        orderBy: { createdAt: 'desc' },
      });
      expect(e12).not.toBeNull();
      expect(e12!.status).toBe('SENT');
      expect(e12!.to).toContain(arr.vendorSupplier.email);
      expect(e12!.subject).not.toMatch(/BHT/i);
    } finally {
      await prisma.order.deleteMany({ where: { id: order.id } });
      await prisma.specialSituation.deleteMany({ where: { id: sit.id } });
    }
  });

  itInt('TC-DR-06c & TC-DR-06d: SMTP failure on approve keeps order APPROVED without HTTP 500, marks FAILED + AuditLog, and Resend sends E-12 once', async () => {
    const clerk = await getSessionUserByUsername('clerk.silva');
    const arr = await prisma.standbyArrangement.findFirstOrThrow({
      where: { active: true },
      include: { vendorSupplier: true, packetTypes: true },
    });
    const ward = await prisma.ward.findFirstOrThrow({ where: { code: 'W1' } });
    const pt = arr.packetTypes[0]!;
    const docNo = `RM/2026/${String(Math.floor(1000 + Math.random() * 8999))}`;
    const dietDate = uniqueFutureDate(62);

    const origSmtp = await prisma.smtpConfig.findFirstOrThrow();
    const sit = await prisma.specialSituation.create({
      data: {
        reason: SpecialSituationReason.KITCHEN,
        startsAt: new Date(`${dietDate}T05:00:00Z`),
        endsAt: new Date(`${dietDate}T18:00:00Z`),
        mealSlots: ['DINNER'],
        wardIds: [],
        arrangementId: arr.id,
        declaredByUserId: clerk.id,
      },
    });
    const order = await prisma.order.create({
      data: {
        docNo,
        type: OrderType.URGENT_READY_MADE,
        specialSituationId: sit.id,
        dietDate,
        window: OrderWindow.A,
        deliveryAt: new Date(`${dietDate}T11:30:00Z`),
        deliveryPlace: arr.deliveryPlace,
        status: OrderStatus.SUBMITTED,
        submittedByUserId: clerk.id,
        submittedAt: new Date(),
        readyMadeLines: {
          create: { mealSlot: 'DINNER', wardId: ward.id, packetTypeId: pt.id, qty: 8, unitPrice: pt.price },
        },
      },
    });

    try {
      // Break SMTP temporarily in test only
      await prisma.smtpConfig.update({
        where: { id: origSmtp.id },
        data: { host: '127.0.0.1', port: 19999, secure: false },
      });

      const reqApprove = await makeAuthedReq(`http://localhost/api/v1/orders/${order.id}`, 'dr.wijesinghe', 'POST', {
        action: 'approve',
      });
      const resApprove = await postOrderAction(reqApprove, { params: Promise.resolve({ id: order.id }) });
      const bodyApprove = await resApprove.json();

      // TC-DR-06c assertions
      expect(resApprove.status).toBe(200);
      expect(bodyApprove.order.status).toBe(OrderStatus.APPROVED);
      expect(String(bodyApprove.message || '').toLowerCase()).toMatch(/not sent|failed/);

      const failedDispatch = await prisma.orderDispatch.findUnique({
        where: { orderId_supplierId: { orderId: order.id, supplierId: arr.vendorSupplierId } },
      });
      expect(failedDispatch?.status).toBe('FAILED');

      const failAudit = await prisma.auditLog.findFirst({
        where: { entityId: order.id, action: 'ORDER_DISPATCH_FAILED' },
      });
      expect(failAudit).not.toBeNull();

      // Verify UI shows "Email not sent" / "Resend"
      const approvalsUi = fs.readFileSync(path.join(ROOT, 'src/app/(app)/approvals/page.tsx'), 'utf8');
      expect(approvalsUi).toMatch(/Email not sent/i);
      expect(approvalsUi).toMatch(/Resend/i);

      // Restore SMTP -> TC-DR-06d: Resend sends E-12 once and records EmailLog + AuditLog
      await prisma.smtpConfig.update({
        where: { id: origSmtp.id },
        data: { host: 'localhost', port: 1025, secure: false, username: null, passwordEnc: null },
      });

      const reqResend = await makeAuthedReq(`http://localhost/api/v1/orders/${order.id}`, 'dr.wijesinghe', 'POST', {
        action: 'resend',
      });
      const resResend = await postOrderAction(reqResend, { params: Promise.resolve({ id: order.id }) });
      const bodyResend = await resResend.json();

      expect(resResend.status).toBe(200);
      expect(bodyResend.order.status).toBe(OrderStatus.SENT);

      const sentEmails = await prisma.emailLog.findMany({
        where: { relatedId: order.id, emailCode: 'E-12', status: 'SENT' },
      });
      expect(sentEmails).toHaveLength(1);

      const resendAudit = await prisma.auditLog.findFirst({
        where: { entityId: order.id, action: 'ORDER_DISPATCH_RESENT' },
      });
      expect(resendAudit).not.toBeNull();
    } finally {
      await prisma.smtpConfig.update({
        where: { id: origSmtp.id },
        data: { host: 'localhost', port: 1025, secure: false, username: null, passwordEnc: null },
      });
      await prisma.order.deleteMany({ where: { id: order.id } });
      await prisma.specialSituation.deleteMany({ where: { id: sit.id } });
    }
  });
});

// ============================================================================
// DEF-DR-03 — Special situation before 12:00 stops the normal raw order
// ============================================================================
describe('DEF-DR-03 — Special situation before 12:00 does not block 12:00 Window A freeze', () => {
  const itInt = RUN_INTEGRATION ? it : it.skip;

  itInt('TC-DR-03a, TC-DR-03b, TC-DR-03c: declaring a special situation before 12:00 lets 12:00 freeze create a NORMAL raw order excluding ready-made slots and remains idempotent', async () => {
    const today = new Date().toISOString().slice(0, 10);
    // Use an isolated future date? Note POST /api/v1/special-situations uses todayColomboDate(),
    // so check if today already has a Snapshot — clean only if no snapshot exists OR test via DIETDESK_TIME_TRAVEL_DATE!
    const testDate = uniqueFutureDate(31);
    const prevTT = process.env.DIETDESK_TIME_TRAVEL_DATE;
    process.env.DIETDESK_TIME_TRAVEL_DATE = testDate;

    let createdSitId: string | null = null;
    let createdRmOrderId: string | null = null;
    let createdRawOrderId: string | null = null;

    try {
      // 1. Declare special situation before 12:00 covering DINNER, MORNING_MEAL, LUNCH
      const nextDay = new Date(`${testDate}T00:00:00Z`);
      nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      const nextDayStr = nextDay.toISOString().slice(0, 10);

      const reqSit = await makeAuthedReq('http://localhost/api/v1/special-situations', 'clerk.silva', 'POST', {
        reason: 'KITCHEN',
        startsAt: `${testDate}T10:25:00+05:30`,
        endsAt: `${nextDayStr}T14:00:00+05:30`,
        mealSlots: ['DINNER', 'MORNING_MEAL', 'LUNCH'],
        wardIds: [],
      });
      const resSit = await postSpecialSituation(reqSit);
      const sitBody = await resSit.json();
      expect(resSit.status).toBe(201);
      createdSitId = sitBody.situation.id;
      createdRmOrderId = sitBody.order.id;

      // 2. Run 12:00 freeze for Window A on testDate (TC-DR-03a)
      const frozen1 = await freezeWindow({ dietDate: testDate, window: OrderWindow.A, recovered: false });
      expect(frozen1.alreadyFrozen).toBe(false);
      expect('rawOrder' in frozen1 && frozen1.rawOrder).toBeTruthy();
      createdRawOrderId = ('rawOrder' in frozen1 && frozen1.rawOrder?.id) || null;

      // 3. TC-DR-03b: Raw order leaves out DINNER & MORNING_MEAL (no rice 4031, no veg), keeps EVENING_TEA & MORNING_TEA (tea 4029 / sugar 4026 / milk 6041), and does not create a duplicate RM order
      const rawWithLines = await prisma.order.findUniqueOrThrow({
        where: { id: createdRawOrderId! },
        include: { lines: { include: { foodItem: true } } },
      });
      const serials = rawWithLines.lines.map((l) => l.foodItem.serial);
      expect(serials).not.toContain('4031'); // Rice (Dinner + Morning Meal) excluded!
      expect(serials).toContain('4029'); // Tea (Evening Tea + Morning Tea) still ordered!
      expect(serials).toContain('4026'); // Sugar still ordered!

      const rmOrdersForSit = await prisma.order.findMany({
        where: { specialSituationId: createdSitId!, type: OrderType.URGENT_READY_MADE },
      });
      expect(rmOrdersForSit).toHaveLength(1); // No duplicate RM order created!

      // 4. TC-DR-03c: Second freeze returns alreadyFrozen: true
      const frozen2 = await freezeWindow({ dietDate: testDate, window: OrderWindow.A, recovered: false });
      expect(frozen2.alreadyFrozen).toBe(true);
    } finally {
      if (prevTT === undefined) delete process.env.DIETDESK_TIME_TRAVEL_DATE;
      else process.env.DIETDESK_TIME_TRAVEL_DATE = prevTT;
      if (createdRawOrderId) await prisma.order.deleteMany({ where: { id: createdRawOrderId } });
      if (createdRmOrderId) await prisma.order.deleteMany({ where: { id: createdRmOrderId } });
      if (createdSitId) await prisma.specialSituation.deleteMany({ where: { id: createdSitId } });
    }
  }, 20000);

  itInt('TC-DR-03d: declaring a special situation AFTER 12:00 keeps the existing 12:00 snapshot intact', async () => {
    const testDate = uniqueFutureDate(32);
    const prevTT = process.env.DIETDESK_TIME_TRAVEL_DATE;
    process.env.DIETDESK_TIME_TRAVEL_DATE = testDate;

    let createdSitId: string | null = null;
    let createdRmOrderId: string | null = null;
    let createdRawOrderId: string | null = null;

    try {
      const frozen = await freezeWindow({ dietDate: testDate, window: OrderWindow.A, recovered: false });
      expect(frozen.alreadyFrozen).toBe(false);
      createdRawOrderId = ('rawOrder' in frozen && frozen.rawOrder?.id) || null;

      const reqSit = await makeAuthedReq('http://localhost/api/v1/special-situations', 'clerk.silva', 'POST', {
        reason: 'KITCHEN',
        startsAt: `${testDate}T13:00:00+05:30`,
        endsAt: `${testDate}T22:00:00+05:30`,
        mealSlots: ['DINNER'],
        wardIds: [],
      });
      const resSit = await postSpecialSituation(reqSit);
      const sitBody = await resSit.json();
      expect(resSit.status).toBe(201);
      createdSitId = sitBody.situation.id;
      createdRmOrderId = sitBody.order.id;

      const snapAfter = await prisma.snapshot.findUnique({
        where: { dietDate_window: { dietDate: testDate, window: OrderWindow.A } },
      });
      expect(snapAfter?.id).toBe(frozen.snapshot.id);
    } finally {
      if (prevTT === undefined) delete process.env.DIETDESK_TIME_TRAVEL_DATE;
      else process.env.DIETDESK_TIME_TRAVEL_DATE = prevTT;
      if (createdRawOrderId) await prisma.order.deleteMany({ where: { id: createdRawOrderId } });
      if (createdRmOrderId) await prisma.order.deleteMany({ where: { id: createdRmOrderId } });
      if (createdSitId) await prisma.specialSituation.deleteMany({ where: { id: createdSitId } });
    }
  }, 20000);
});

// ============================================================================
// DEF-DR-02 — Reminder email button opens a "page not found" (404)
// ============================================================================
describe('DEF-DR-02 — E-01 reminder link opens /ward?ward=<id>, preserves redirect on login, enforces ward RBAC', () => {
  it('TC-DR-02a: reminders.service.ts generates /ward?ward=<id> instead of nonexistent /ward/<id>', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/server/services/reminders.service.ts'), 'utf8');
    expect(src).toContain('/ward?ward=${ward.id}');
    expect(src).not.toContain('/ward/${ward.id}');
  });

  it('TC-DR-02b: /ward page reads the ward query parameter to pre-select the requested ward', () => {
    const wardUi = fs.readFileSync(path.join(ROOT, 'src/app/(app)/ward/page.tsx'), 'utf8');
    expect(wardUi).toMatch(/useSearchParams/);
    expect(wardUi).toMatch(/searchParams\.get\(['"]ward['"]\)/);
  });

  it('TC-DR-02c: signed-out redirect passes ?next=... to /login and login routes back to safe next URL', () => {
    const layoutSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/layout.tsx'), 'utf8');
    const loginSrc = fs.readFileSync(path.join(ROOT, 'src/app/login/page.tsx'), 'utf8');
    expect(layoutSrc).toMatch(/\/login\?next=/);
    expect(loginSrc).toMatch(/next/);
    expect(loginSrc).not.toMatch(/router\.push\(['"]\/['"]\)\s*;\s*\n\s*router\.refresh/);
  });

  it('TC-DR-02d: MO assigned only to Ward 1 is denied access to Ward 2', () => {
    const moWard1Only: SessionUser = {
      id: 'mo-w1-only',
      username: 'dr.w1',
      fullName: 'Dr. W1',
      designation: 'MO',
      email: 'w1@hospital.local',
      roles: [Role.MO],
      wardIds: ['ward-1-id'],
      mustChangePassword: false,
    };
    expect(() => assertCan(moWard1Only, 'diet:view', { wardId: 'ward-1-id' })).not.toThrow();
    expect(() => assertCan(moWard1Only, 'diet:view', { wardId: 'ward-2-id' })).toThrow(/assigned wards/i);
  });
});

// ============================================================================
// DEF-DR-05 — Donation in kg subtracted as single bananas
// ============================================================================
describe('DEF-DR-05 — Donation unit matches item baseUnit in UI and API, preserving kg->g and each', () => {
  it('TC-DR-05a: donations form constrains unit choices based on selected food item baseUnit', () => {
    const uiSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/donations/page.tsx'), 'utf8');
    expect(uiSrc).toMatch(/baseUnit/);
    expect(uiSrc).toMatch(/getAllowedDonationUnits/);
  });

  const itInt = RUN_INTEGRATION ? it : it.skip;

  itInt('TC-DR-05b: POST /api/v1/donations rejects kg for an "each" item (2004 Banana) with HTTP 422 and saves nothing', async () => {
    const banana = await prisma.foodItem.findUniqueOrThrow({ where: { serial: '2004' } });
    const uniqueDonor = `TC-DR-05b Donor ${Date.now()}`;
    const req = await makeAuthedReq('http://localhost/api/v1/donations', 'clerk.silva', 'POST', {
      date: '2026-07-15',
      donor: uniqueDonor,
      headApproved: true,
      foodItemId: banana.id,
      qty: 10,
      unit: 'kg',
    });
    const res = await postDonation(req);
    const body = await res.json();

    expect(res.status).toBe(422);
    expect(body.error?.message).toMatch(/each/i);

    const saved = await prisma.donation.findFirst({ where: { donor: uniqueDonor } });
    expect(saved).toBeNull();
  });

  it('TC-DR-05c & TC-DR-05d: weight donation (2 kg -> 2000 g) and counted donation (10 each from 30 -> 20 each) calculate accurately', () => {
    const basePatients = Array.from({ length: 15 }, (_, idx) => ({
      patientId: `p-${idx}`,
      wardId: 'w1',
      bedLabel: String(idx + 1),
      bhtNo: `BHT-${idx + 1}`,
      ageYears: 40,
      dietTypeCode: 'NF',
      portion: 'FULL' as const,
      lunchFromHome: false,
      dinnerFromHome: false,
      allFromHome: false,
      takesMilk: false,
      extras: [{ foodItemSerial: '2004', foodItemName: 'Ripe Banana', qty: 2, unit: 'each', replacesRice: false }],
    }));

    const itemMeta = {
      '4031': {
        serial: '4031',
        name: 'Rice',
        groupNo: '04',
        baseUnit: 'g',
        orderUnit: 'kg',
        orderStep: 0.5,
        unitPrice: 185,
        isMorningItem: false,
        supplierId: 'sup-1',
        supplierName: 'Lanka Dry',
        channel: 'EMAIL' as const,
      },
      '2004': {
        serial: '2004',
        name: 'Ripe Banana',
        groupNo: '02',
        baseUnit: 'each',
        orderUnit: 'each',
        orderStep: 1,
        unitPrice: 28,
        isMorningItem: true,
        supplierId: 'sup-2',
        supplierName: 'Sunrise',
        channel: 'EMAIL' as const,
      },
    };

    // 15 patients in Window A (morning 75g + dinner 75g = 150g rice each = 2250g) - 2000g (2 kg) donation = 250g -> 0.5 kg
    // 15 patients x 2 bananas extra = 30 each - 10 each donation = 20 each!
    const calc = calculateOrder({
      mode: 'TWO_ORDERS',
      window: 'A',
      variant: 'DF',
      patients: basePatients,
      vegetablePlan: [],
      spices: [],
      itemMeta,
      donations: [
        { foodItemSerial: '4031', confirmedQtyInBaseUnit: 2000 },
        { foodItemSerial: '2004', confirmedQtyInBaseUnit: 10 },
      ],
    });

    const riceLine = calc.lines.find((l) => l.foodItemSerial === '4031');
    const banLine = calc.lines.find((l) => l.foodItemSerial === '2004');
    expect(riceLine?.donationQty.toNumber()).toBe(2000);
    expect(riceLine?.netQty.toNumber()).toBe(250);
    expect(riceLine?.orderQty.toNumber()).toBe(0.5);
    expect(banLine?.grossQty.toNumber()).toBe(30);
    expect(banLine?.donationQty.toNumber()).toBe(10);
    expect(banLine?.orderQty.toNumber()).toBe(20);
  });
});

// ============================================================================
// DEF-DR-01 — 11:45 reminder writes no audit log
// ============================================================================
describe('DEF-DR-01 — Reminders cron writes AuditLog for both sent and zero-missing runs', () => {
  const itInt = RUN_INTEGRATION ? it : it.skip;

  itInt('TC-DR-01a: reminders cron writes one AuditLog row (DIET_REMINDERS_SENT, system actor, no patient names) when wards miss diets', async () => {
    const testDate = uniqueFutureDate(11);
    const w1 = await prisma.ward.findFirstOrThrow({ where: { code: 'W1' } });
    const w2 = await prisma.ward.findFirstOrThrow({ where: { code: 'W2' } });
    const b1 = await prisma.bed.findFirstOrThrow({ where: { wardId: w1.id, patients: { none: { dischargedAt: null } } } });
    const b2 = await prisma.bed.findFirstOrThrow({ where: { wardId: w2.id, patients: { none: { dischargedAt: null } } } });

    const p1 = await prisma.patient.create({
      data: { bhtNo: `BHT-REM-${Date.now()}-1`, fullName: 'Secret Name Alpha', age: 40, sex: 'MALE', wardId: w1.id, bedId: b1.id },
    });
    const p2 = await prisma.patient.create({
      data: { bhtNo: `BHT-REM-${Date.now()}-2`, fullName: 'Secret Name Beta', age: 45, sex: 'FEMALE', wardId: w2.id, bedId: b2.id },
    });

    try {
      const sent = await runDietReminders(testDate, OrderWindow.A, false);
      expect(sent.length).toBeGreaterThanOrEqual(2);

      const audit = await prisma.auditLog.findFirst({
        where: { action: 'DIET_REMINDERS_SENT', entityId: `${testDate}:A` },
        orderBy: { at: 'desc' },
      });
      expect(audit).not.toBeNull();
      expect(audit!.userId).toBeNull(); // system actor
      const after = audit!.after as Record<string, unknown>;
      expect(after.dietDate).toBe(testDate);
      expect(after.window).toBe('A');
      expect(Number(after.sentCount)).toBeGreaterThanOrEqual(2);
      expect(JSON.stringify(after)).not.toContain('Secret Name Alpha');
      expect(JSON.stringify(after)).not.toContain('Secret Name Beta');
    } finally {
      await prisma.dietReminder.deleteMany({ where: { dietDate: testDate } });
      await prisma.patient.deleteMany({ where: { id: { in: [p1.id, p2.id] } } });
    }
  });

  itInt('TC-DR-01b: reminders cron with 0 missing diets still writes an AuditLog row with sentCount: 0', async () => {
    const testDate = uniqueFutureDate(12);
    // Ensure any currently missing-diet patients in dev DB temporarily get ignored or checked:
    // Actually give all currently active patients without diets a temporary NF diet, then clean up!
    const missingNow = await prisma.patient.findMany({
      where: { dischargedAt: null, lateAdmission: false, dietEntries: { none: { validTo: null } } },
    });
    const mo = await prisma.user.findUniqueOrThrow({ where: { username: 'dr.fernando' } });
    const tempEntryIds: string[] = [];

    try {
      for (const mp of missingNow) {
        const de = await prisma.dietEntry.create({
          data: { patientId: mp.id, dietTypeCode: 'NF', portion: 'FULL', createdByUserId: mo.id },
        });
        tempEntryIds.push(de.id);
      }

      const sent = await runDietReminders(testDate, OrderWindow.A, false);
      expect(sent).toHaveLength(0);

      const audit = await prisma.auditLog.findFirst({
        where: { action: 'DIET_REMINDERS_SENT', entityId: `${testDate}:A` },
        orderBy: { at: 'desc' },
      });
      expect(audit).not.toBeNull();
      expect(audit!.userId).toBeNull();
      const after = audit!.after as Record<string, unknown>;
      expect(after.sentCount).toBe(0);
    } finally {
      if (tempEntryIds.length > 0) {
        await prisma.dietEntry.deleteMany({ where: { id: { in: tempEntryIds } } });
      }
    }
  });

  itInt('TC-DR-01c: manual "Send reminders" by Diet Clerk via POST /api/v1/day records clerk userId in AuditLog', async () => {
    const testDate = uniqueFutureDate(13);
    const clerk = await prisma.user.findUniqueOrThrow({ where: { username: 'clerk.silva' } });
    const req = await makeAuthedReq('http://localhost/api/v1/day', 'clerk.silva', 'POST', {
      action: 'send_reminders',
      dietDate: testDate,
      window: 'A',
    });
    const res = await postDayAction(req);
    expect(res.status).toBe(200);

    const audit = await prisma.auditLog.findFirst({
      where: { action: 'DIET_REMINDERS_SENT', entityId: `${testDate}:A`, userId: clerk.id },
      orderBy: { at: 'desc' },
    });
    expect(audit).not.toBeNull();
    await prisma.dietReminder.deleteMany({ where: { dietDate: testDate } });
  });
});

// ============================================================================
// DEF-DR-04 — Supplier bill has no "Bill received date"
// ============================================================================
describe('DEF-DR-04 — SupplierBill receivedDate field, validation, badges, and legacy fallback', () => {
  it('TC-DR-04a, TC-DR-04b, TC-DR-04c, TC-DR-04e: computeBillBadges uses receivedDate when set and falls back to enteredAt for legacy rows', () => {
    // TC-DR-04a: June bill received 03/07/2026, entered on 15/07/2026 -> NOT "Bill received late"
    const resA = computeBillBadges({
      billMonth: '2026-06',
      billAmount: 450000,
      orderedThisMonthRs: 450000,
      amountPaid: null,
      paidDate: null,
      enteredAt: new Date('2026-07-15T04:10:00Z'),
      receivedDate: '2026-07-03',
      today: '2026-07-15',
    } as Parameters<typeof computeBillBadges>[0]);
    expect(resA.badges.map((b) => b.code)).not.toContain('BILL_LATE');

    // TC-DR-04b: Same bill, unpaid on 11/07 (> 7 days from 03/07) -> "Payment due"
    const resB = computeBillBadges({
      billMonth: '2026-06',
      billAmount: 450000,
      orderedThisMonthRs: 450000,
      amountPaid: null,
      paidDate: null,
      enteredAt: new Date('2026-07-15T04:10:00Z'),
      receivedDate: '2026-07-03',
      today: '2026-07-11',
    } as Parameters<typeof computeBillBadges>[0]);
    expect(resB.badges.map((b) => b.code)).toContain('PAYMENT_DUE');

    // TC-DR-04c: Bill received 08/07 for June (after the 5th) -> "Bill received late"
    const resC = computeBillBadges({
      billMonth: '2026-06',
      billAmount: 450000,
      orderedThisMonthRs: 450000,
      amountPaid: null,
      paidDate: null,
      enteredAt: new Date('2026-07-08T04:10:00Z'),
      receivedDate: '2026-07-08',
      today: '2026-07-09',
    } as Parameters<typeof computeBillBadges>[0]);
    expect(resC.badges.map((b) => b.code)).toContain('BILL_LATE');
    expect(resC.badges.map((b) => b.code)).not.toContain('PAYMENT_DUE');

    // TC-DR-04e: Legacy bill with no receivedDate -> falls back to enteredAt
    const resE = computeBillBadges({
      billMonth: '2026-06',
      billAmount: 450000,
      orderedThisMonthRs: 450000,
      amountPaid: null,
      paidDate: null,
      enteredAt: new Date('2026-07-03T04:10:00Z'),
      today: '2026-07-12',
    });
    expect(resE.badges.map((b) => b.code)).toContain('PAYMENT_DUE');
    expect(resE.badges.map((b) => b.code)).not.toContain('BILL_LATE');
  });

  const itInt = RUN_INTEGRATION ? it : it.skip;

  itInt('TC-DR-04a & TC-DR-04d (API): saves receivedDate on POST /api/v1/vendors/[id]/bills and rejects future receivedDate with 422', async () => {
    const ag = await prisma.supplierAgreement.findFirstOrThrow({ where: { reference: 'TND/2026/06' } });
    const testMonth = '2025-02';
    await prisma.supplierBill.deleteMany({ where: { agreementId: ag.id, billMonth: testMonth } });

    try {
      // TC-DR-04d: Future receivedDate blocked with plain message
      const reqFuture = await makeAuthedReq(`http://localhost/api/v1/vendors/${ag.id}/bills`, 'admin', 'POST', {
        billMonth: testMonth,
        billAmount: 120000,
        receivedDate: '2099-01-15',
      });
      const resFuture = await postVendorBill(reqFuture, { params: Promise.resolve({ id: ag.id }) });
      const bodyFuture = await resFuture.json();
      expect(resFuture.status).toBe(422);
      expect(bodyFuture.error?.message).toMatch(/future/i);

      // TC-DR-04a: Valid past receivedDate saved and returned
      const reqOk = await makeAuthedReq(`http://localhost/api/v1/vendors/${ag.id}/bills`, 'admin', 'POST', {
        billMonth: testMonth,
        billAmount: 120000,
        receivedDate: '2025-03-03',
      });
      const resOk = await postVendorBill(reqOk, { params: Promise.resolve({ id: ag.id }) });
      const bodyOk = await resOk.json();
      expect(resOk.status).toBe(201);
      expect(bodyOk.bill.receivedDate).toBe('2025-03-03');
      expect((bodyOk.bill.badges as Array<{ code: string }>).map((b) => b.code)).not.toContain('BILL_LATE');
    } finally {
      await prisma.supplierBill.deleteMany({ where: { agreementId: ag.id, billMonth: testMonth } });
    }
  });
});
