import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  DispatchStatus,
  OrderChannel,
  OrderStatus,
  OrderType,
  OrderWindow,
  ReturnReasonCategory,
  Role,
  Sex,
} from '@prisma/client';
import { prisma } from '@/server/db';
import { SESSION_COOKIE, hashPassword } from '@/server/auth/session';
import { generateSessionToken, sha256 } from '@/server/crypto';
import { GET as getNeeded } from '@/app/api/v1/needed/route';
import { GET as getWards } from '@/app/api/v1/wards/route';
import { GET as getOrders } from '@/app/api/v1/orders/route';
import { GET as getReport } from '@/app/api/v1/reports/[key]/route';

const RUN_INTEGRATION = Boolean(process.env.DATABASE_URL);
const ROOT = process.cwd();

let currentTestToken: string | null = null;
const createdSessionIds: string[] = [];
const createdOrderIds: string[] = [];
const createdUserIds: string[] = [];
const createdPatientIds: string[] = [];
const createdBedIds: string[] = [];

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === SESSION_COOKIE && currentTestToken ? { value: currentTestToken } : undefined,
  }),
  headers: async () => new Headers(),
}));

afterAll(async () => {
  if (!RUN_INTEGRATION) return;
  if (createdOrderIds.length > 0) {
    await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } });
  }
  if (createdPatientIds.length > 0) {
    await prisma.patient.deleteMany({ where: { id: { in: createdPatientIds } } });
  }
  if (createdBedIds.length > 0) {
    await prisma.bed.deleteMany({ where: { id: { in: createdBedIds } } });
  }
  if (createdSessionIds.length > 0) {
    await prisma.userSession.deleteMany({ where: { id: { in: createdSessionIds } } });
  }
  if (createdUserIds.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  }
});

async function makeAuthedReq(
  url: string,
  username: string,
  method: 'GET' | 'POST' = 'GET',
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

// ============================================================================
// C-11 — "Diet needed" page (/needed) & API performance/timeout safeguards
// ============================================================================
describe.skipIf(!RUN_INTEGRATION)('C-11 — Diet needed (/needed) reliability and speed', () => {
  it('TC-V5-11a: MO with 2 patients needing diets gets both from GET /api/v1/needed within 2 s', async () => {
    const ward1 = await prisma.ward.findFirstOrThrow({ where: { code: 'W1' } });
    const beds = await Promise.all([
      prisma.bed.create({ data: { wardId: ward1.id, label: `V5T-A-${Date.now()}` } }),
      prisma.bed.create({ data: { wardId: ward1.id, label: `V5T-B-${Date.now()}` } }),
    ]);
    beds.forEach((b) => createdBedIds.push(b.id));

    const ts = Date.now();
    const [p1, p2] = await Promise.all([
      prisma.patient.create({
        data: {
          bhtNo: `BHT-V5-11A1-${ts}`,
          fullName: 'V5 Needed Patient One',
          age: 42,
          sex: Sex.MALE,
          wardId: ward1.id,
          bedId: beds[0]!.id,
        },
      }),
      prisma.patient.create({
        data: {
          bhtNo: `BHT-V5-11A2-${ts}`,
          fullName: 'V5 Needed Patient Two',
          age: 35,
          sex: Sex.FEMALE,
          wardId: ward1.id,
          bedId: beds[1]!.id,
        },
      }),
    ]);
    createdPatientIds.push(p1.id, p2.id);

    await makeAuthedReq('http://localhost/api/v1/needed', 'dr.fernando', 'GET');
    const t0 = Date.now();
    const res = await getNeeded();
    const elapsedMs = Date.now() - t0;

    expect(res.status).toBe(200);
    expect(elapsedMs).toBeLessThan(2000);
    const json = await res.json();
    const ids = (json.items as Array<{ id: string }>).map((i) => i.id);
    expect(ids).toContain(p1.id);
    expect(ids).toContain(p2.id);
  });

  it('TC-V5-11b: MO whose wards all have diets receives empty items array (UI shows empty state)', async () => {
    // Create an MO assigned to a ward where every active patient has an active diet, or an empty ward
    const wEmpty = await prisma.ward.create({
      data: { code: `W-V5E-${Date.now().toString().slice(-5)}`, name: 'V5 Empty Test Ward' },
    });
    const pwHash = await hashPassword('DietDesk2026!');
    const moEmpty = await prisma.user.create({
      data: {
        username: `mo.v5empty.${Date.now()}`,
        fullName: 'Dr. V5 Empty Ward',
        designation: 'Medical Officer',
        email: 'v5empty@hospital.local',
        passwordHash: pwHash,
        roles: { create: [{ role: Role.MO }] },
        wards: { create: [{ wardId: wEmpty.id }] },
      },
    });
    createdUserIds.push(moEmpty.id);

    try {
      await makeAuthedReq('http://localhost/api/v1/needed', moEmpty.username, 'GET');
      const res = await getNeeded();
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.items).toEqual([]);

      const pageSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/needed/page.tsx'), 'utf8');
      expect(pageSrc).toContain('All patients in your wards have a diet.');
    } finally {
      await prisma.userWard.deleteMany({ where: { wardId: wEmpty.id } });
      await prisma.ward.delete({ where: { id: wEmpty.id } }).catch(() => {});
    }
  });

  it('TC-V5-11c: /needed page enforces a <=10s AbortController timeout with error + Retry (never stuck on Loading)', () => {
    const pageSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/needed/page.tsx'), 'utf8');
    // Must use AbortController + timeout <= 10000 ms and pass signal to fetch
    expect(pageSrc).toMatch(/new AbortController\(\)/);
    expect(pageSrc).toMatch(/signal\s*:\s*controller\.signal|signal\s*:\s*ctrl\.signal/);
    expect(pageSrc).toMatch(/setTimeout\([\s\S]*?10_?000/);
    expect(pageSrc).toContain('Retry');
    expect(pageSrc).toContain('finally');
  });

  it('TC-V5-11d: MO assigned to Ward 1 only receives only Ward 1 patients, never Ward 2', async () => {
    const [w1, w2] = await Promise.all([
      prisma.ward.findFirstOrThrow({ where: { code: 'W1' } }),
      prisma.ward.findFirstOrThrow({ where: { code: 'W2' } }),
    ]);
    const ts = Date.now();
    const [b1, b2] = await Promise.all([
      prisma.bed.create({ data: { wardId: w1.id, label: `V5S1-${ts}` } }),
      prisma.bed.create({ data: { wardId: w2.id, label: `V5S2-${ts}` } }),
    ]);
    createdBedIds.push(b1.id, b2.id);

    const [p1, p2] = await Promise.all([
      prisma.patient.create({
        data: { bhtNo: `BHT-V5-W1-${ts}`, fullName: 'Ward1 Scope Patient', age: 50, sex: Sex.MALE, wardId: w1.id, bedId: b1.id },
      }),
      prisma.patient.create({
        data: { bhtNo: `BHT-V5-W2-${ts}`, fullName: 'Ward2 Scope Patient', age: 51, sex: Sex.FEMALE, wardId: w2.id, bedId: b2.id },
      }),
    ]);
    createdPatientIds.push(p1.id, p2.id);

    const pwHash = await hashPassword('DietDesk2026!');
    const moW1Only = await prisma.user.create({
      data: {
        username: `mo.v5w1only.${ts}`,
        fullName: 'Dr. Ward1 Only',
        designation: 'Medical Officer',
        email: 'w1only@hospital.local',
        passwordHash: pwHash,
        roles: { create: [{ role: Role.MO }] },
        wards: { create: [{ wardId: w1.id }] },
      },
    });
    createdUserIds.push(moW1Only.id);

    await makeAuthedReq('http://localhost/api/v1/needed', moW1Only.username, 'GET');
    const res = await getNeeded();
    expect(res.status).toBe(200);
    const json = await res.json();
    const wardIds = new Set((json.items as Array<{ wardId: string }>).map((i) => i.wardId));
    expect(wardIds.has(w1.id)).toBe(true);
    expect(wardIds.has(w2.id)).toBe(false);
    const ids = (json.items as Array<{ id: string }>).map((i) => i.id);
    expect(ids).toContain(p1.id);
    expect(ids).not.toContain(p2.id);
  });

  it('TC-V5-11e: Load test with 1,500 patients in DB responds under 1 s for MO with 2 wards', async () => {
    const wards = await prisma.ward.findMany({ where: { active: true }, orderBy: { code: 'asc' } });
    const doctor = await prisma.user.findUniqueOrThrow({ where: { username: 'dr.fernando' } });
    const ts = Date.now();
    const loadBedIds: string[] = [];
    const loadPatientIds: string[] = [];

    // Create 1,500 synthetic beds + 1,500 active patients (1,485 with active diets, 15 needing diets)
    try {
      const bedRows = Array.from({ length: 1500 }, (_, i) => ({
        wardId: wards[i % wards.length]!.id,
        label: `LOAD-${ts}-${i}`,
      }));
      await prisma.bed.createMany({ data: bedRows });
      const createdBeds = await prisma.bed.findMany({
        where: { label: { startsWith: `LOAD-${ts}-` } },
        select: { id: true, wardId: true, label: true },
      });
      createdBeds.forEach((b) => loadBedIds.push(b.id));

      const patientData = createdBeds.map((b, i) => ({
        bhtNo: `BHT-LOAD-${ts}-${i}`,
        fullName: `Load Patient ${i}`,
        age: 20 + (i % 60),
        sex: i % 2 === 0 ? Sex.MALE : Sex.FEMALE,
        wardId: b.wardId,
        bedId: b.id,
      }));
      await prisma.patient.createMany({ data: patientData });
      const inserted = await prisma.patient.findMany({
        where: { bhtNo: { startsWith: `BHT-LOAD-${ts}-` } },
        select: { id: true },
      });
      inserted.forEach((p) => loadPatientIds.push(p.id));

      // Give active diets to 1,485 of them so 15 need diets across wards
      const patientDietType = await prisma.dietType.findFirstOrThrow({ where: { audience: 'PATIENT' } });
      await prisma.dietEntry.createMany({
        data: inserted.slice(15).map((p) => ({
          patientId: p.id,
          dietTypeCode: patientDietType.code,
          createdByUserId: doctor.id,
        })),
      });

      await makeAuthedReq('http://localhost/api/v1/needed', 'dr.fernando', 'GET');
      // Warm query check
      const t0 = Date.now();
      const res = await getNeeded();
      const elapsedMs = Date.now() - t0;

      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.items.length).toBeGreaterThanOrEqual(1);
      expect(elapsedMs).toBeLessThan(1000);
    } finally {
      if (loadPatientIds.length > 0) {
        await prisma.patient.deleteMany({ where: { id: { in: loadPatientIds } } });
      }
      if (loadBedIds.length > 0) {
        await prisma.bed.deleteMany({ where: { id: { in: loadBedIds } } });
      }
    }
  }, 30000);
});

// ============================================================================
// C-12 — Speed fixes in code (lazy PDF/Excel imports, /ward single call, indexes)
// ============================================================================
describe.skipIf(!RUN_INTEGRATION)('C-12 — Performance optimizations (lazy exports, no /ward waterfall)', () => {
  it('TC-V5-12b-1: PDF/Excel builders dynamically import @react-pdf/renderer and exceljs; layout avoids day-order.service', () => {
    const builderSrc = fs.readFileSync(path.join(ROOT, 'src/server/documents/builder.ts'), 'utf8');
    expect(builderSrc).not.toMatch(/^import\s+ExcelJS\s+from\s+['"]exceljs['"]/m);
    expect(builderSrc).not.toMatch(/^import\s+\{[^}]*\}\s+from\s+['"]@react-pdf\/renderer['"]/m);
    expect(builderSrc).toMatch(/await\s+import\(['"]exceljs['"]\)/);
    expect(builderSrc).toMatch(/await\s+import\(['"]@react-pdf\/renderer['"]\)/);

    const layoutSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/layout.tsx'), 'utf8');
    expect(layoutSrc).not.toContain('day-order.service');
  });

  it('TC-V5-12b-2: GET /api/v1/wards?withBoard=true returns wards + default ward board in 1 API call (eliminates /ward waterfall)', async () => {
    const req = await makeAuthedReq('http://localhost/api/v1/wards?withBoard=true', 'dr.fernando', 'GET');
    const t0 = Date.now();
    const res = await getWards(req);
    const elapsedMs = Date.now() - t0;

    expect(res.status).toBe(200);
    expect(elapsedMs).toBeLessThan(1000);
    const json = await res.json();
    expect(Array.isArray(json.wards)).toBe(true);
    expect(json.wards.length).toBeGreaterThan(0);
    expect(json.board).toBeTruthy();
    expect(json.board.ward.id).toBe(json.wards[0].id);
    expect(Array.isArray(json.board.patients)).toBe(true);
    expect(Array.isArray(json.board.extraFoodItems)).toBe(true);
  });
});

// ============================================================================
// C-10 — Approved history table (/approvals + GET /api/v1/orders?view=history)
// ============================================================================
describe.skipIf(!RUN_INTEGRATION)('C-10 — Approved history on /approvals', () => {
  it('TC-V5-10a..g: Approved history API, filters, return count/reason, failed-email Resend, exports, RBAC, waiting list unchanged', async () => {
    const [clerk, approver, nurse, supplier, foodItem, standby] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { username: 'clerk.silva' } }),
      prisma.user.findUniqueOrThrow({ where: { username: 'dr.wijesinghe' } }),
      prisma.user.findUniqueOrThrow({ where: { username: 'no.kumari' } }),
      prisma.supplier.findFirstOrThrow({ where: { active: true } }),
      prisma.foodItem.findFirstOrThrow({ where: { active: true } }),
      prisma.standbyArrangement.findFirstOrThrow({
        where: { active: true },
        include: { packetTypes: true, vendorSupplier: true },
      }),
    ]);
    const ward1 = await prisma.ward.findFirstOrThrow({ where: { code: 'W1' } });
    const ts = Date.now();
    const today = new Date().toISOString().slice(0, 10);

    // 1. Create an approved NORMAL order that was returned once before approval
    const normalOrder = await prisma.order.create({
      data: {
        docNo: `730A/V5/${String(ts).slice(-5)}`,
        type: OrderType.NORMAL,
        dietDate: today,
        window: OrderWindow.A,
        deliveryAt: new Date(),
        status: OrderStatus.SENT,
        submittedByUserId: clerk.id,
        submittedAt: new Date(Date.now() - 3600_000),
        approvedByUserId: approver.id,
        approvedAt: new Date(Date.now() - 1800_000),
        lines: {
          create: [
            {
              foodItemId: foodItem.id,
              supplierId: supplier.id,
              dietsQty: 10,
              extrasQty: 0,
              grossQty: 10,
              donationQty: 0,
              cutPct: 0,
              netQty: 10,
              orderQty: 10,
              orderUnit: foodItem.orderUnit,
              unitPrice: 250,
              channel: OrderChannel.EMAIL,
              calcTrace: { sourceRef: 'v5 test' },
            },
          ],
        },
        dispatches: {
          create: [
            {
              supplierId: supplier.id,
              channel: OrderChannel.EMAIL,
              status: DispatchStatus.SENT,
              attempts: 1,
              sentAt: new Date(Date.now() - 1700_000),
            },
          ],
        },
      },
    });
    createdOrderIds.push(normalOrder.id);

    // Log a prior ORDER_RETURNED audit event for this order
    await prisma.auditLog.create({
      data: {
        userId: approver.id,
        action: 'ORDER_RETURNED',
        entity: 'Order',
        entityId: normalOrder.id,
        after: {
          category: ReturnReasonCategory.OVER_LIMIT_NO_REASON,
          details: 'Procurement Board reference missing for over-limit item',
        },
      },
    });

    // 2. Create a newer approved URGENT_READY_MADE order with FAILED email dispatch (TC-V5-10a, 10c, 10d)
    const rmOrder = await prisma.order.create({
      data: {
        docNo: `RM/V5/${String(ts).slice(-5)}`,
        type: OrderType.URGENT_READY_MADE,
        dietDate: today,
        window: OrderWindow.A,
        deliveryAt: new Date(),
        status: OrderStatus.APPROVED,
        submittedByUserId: clerk.id,
        submittedAt: new Date(Date.now() - 900_000),
        approvedByUserId: approver.id,
        approvedAt: new Date(Date.now() - 600_000),
        readyMadeLines: {
          create: [
            {
              mealSlot: 'DINNER',
              wardId: ward1.id,
              packetTypeId: standby.packetTypes[0]!.id,
              qty: 12,
              unitPrice: 450,
            },
          ],
        },
        dispatches: {
          create: [
            {
              supplierId: standby.vendorSupplierId,
              channel: OrderChannel.EMAIL,
              status: DispatchStatus.FAILED,
              attempts: 1,
              lastError: 'SMTP test failure',
            },
          ],
        },
      },
    });
    createdOrderIds.push(rmOrder.id);

    // 3. Create 1 SUBMITTED normal + 1 SUBMITTED urgent order to verify TC-V5-10g waiting list unchanged
    const waitNormal = await prisma.order.create({
      data: {
        docNo: `730A/V5W/${String(ts).slice(-5)}`,
        type: OrderType.NORMAL,
        dietDate: today,
        window: OrderWindow.A,
        deliveryAt: new Date(),
        status: OrderStatus.SUBMITTED,
        submittedByUserId: clerk.id,
        submittedAt: new Date(),
      },
    });
    const waitUrgent = await prisma.order.create({
      data: {
        docNo: `RM/V5W/${String(ts).slice(-5)}`,
        type: OrderType.URGENT_READY_MADE,
        dietDate: today,
        window: OrderWindow.A,
        deliveryAt: new Date(),
        status: OrderStatus.SUBMITTED,
        submittedByUserId: clerk.id,
        submittedAt: new Date(Date.now() - 60_000),
      },
    });
    createdOrderIds.push(waitNormal.id, waitUrgent.id);

    // TC-V5-10a & 10b & 10c: Query history as Approving Officer
    const histReq = await makeAuthedReq(
      `http://localhost/api/v1/orders?view=history&from=2020-01-01&to=2030-12-31&page=1&pageSize=20`,
      'dr.wijesinghe',
      'GET',
    );
    const histRes = await getOrders(histReq);
    expect(histRes.status).toBe(200);
    const histJson = await histRes.json();

    expect(Array.isArray(histJson.orders)).toBe(true);
    expect(typeof histJson.total).toBe('number');
    expect(histJson.page).toBe(1);
    expect(histJson.pageSize).toBe(20);
    expect(Array.isArray(histJson.approvers)).toBe(true);

    const foundRM = histJson.orders.find((o: { id: string }) => o.id === rmOrder.id);
    const foundNormal = histJson.orders.find((o: { id: string }) => o.id === normalOrder.id);
    expect(foundRM).toBeTruthy();
    expect(foundNormal).toBeTruthy();

    // Newest first (rmOrder approved more recently than normalOrder)
    const idxRM = histJson.orders.findIndex((o: { id: string }) => o.id === rmOrder.id);
    const idxNormal = histJson.orders.findIndex((o: { id: string }) => o.id === normalOrder.id);
    expect(idxRM).toBeLessThan(idxNormal);

    // Approver name + designation + totalRs present
    expect(foundNormal.approvedBy.fullName).toContain('Wijesinghe');
    expect(foundNormal.totalRs).toBeCloseTo(2500, 1);
    expect(foundRM.totalRs).toBeCloseTo(5400, 1);

    // TC-V5-10b: Returned before approval count + reason
    expect(foundNormal.returnCount).toBe(1);
    expect(foundNormal.returnReasons[0]).toContain('Procurement Board reference missing');
    expect(foundRM.returnCount).toBe(0);

    // TC-V5-10c: Failed email status visible on RM order
    expect(foundRM.emailSummary.failedCount).toBe(1);
    expect(foundNormal.emailSummary.sentCount).toBe(1);

    // TC-V5-10d: Filter by type = URGENT_READY_MADE
    const rmFilterReq = await makeAuthedReq(
      `http://localhost/api/v1/orders?view=history&from=2020-01-01&to=2030-12-31&type=URGENT_READY_MADE`,
      'dr.wijesinghe',
      'GET',
    );
    const rmFilterJson = await (await getOrders(rmFilterReq)).json();
    expect(rmFilterJson.orders.every((o: { type: string }) => o.type === 'URGENT_READY_MADE')).toBe(true);
    expect(rmFilterJson.orders.some((o: { id: string }) => o.id === rmOrder.id)).toBe(true);
    expect(rmFilterJson.orders.some((o: { id: string }) => o.id === normalOrder.id)).toBe(false);

    // Export PDF & XLSX of filtered history
    const pdfReq = await makeAuthedReq(
      `http://localhost/api/v1/orders?view=history&from=2020-01-01&to=2030-12-31&type=URGENT_READY_MADE&export=pdf`,
      'dr.wijesinghe',
      'GET',
    );
    const pdfRes = await getOrders(pdfReq);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get('content-type')).toContain('application/pdf');

    const xlsxReq = await makeAuthedReq(
      `http://localhost/api/v1/orders?view=history&from=2020-01-01&to=2030-12-31&type=URGENT_READY_MADE&export=xlsx`,
      'dr.wijesinghe',
      'GET',
    );
    const xlsxRes = await getOrders(xlsxReq);
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers.get('content-type')).toContain('spreadsheetml');

    // Individual PDF for RM order (no patient names)
    const rmPdfReq = await makeAuthedReq(
      `http://localhost/api/v1/reports/order-h730a?orderId=${rmOrder.id}&format=pdf`,
      'dr.wijesinghe',
      'GET',
    );
    const rmPdfRes = await getReport(rmPdfReq, { params: Promise.resolve({ key: 'order-h730a' }) });
    expect(rmPdfRes.status).toBe(200);
    expect(rmPdfRes.headers.get('content-type')).toContain('application/pdf');

    // TC-V5-10e: Empty date range returns 0 orders
    const emptyReq = await makeAuthedReq(
      `http://localhost/api/v1/orders?view=history&from=2010-01-01&to=2010-01-31`,
      'dr.wijesinghe',
      'GET',
    );
    const emptyJson = await (await getOrders(emptyReq)).json();
    expect(emptyJson.orders).toEqual([]);
    expect(emptyJson.total).toBe(0);

    // TC-V5-10f: Diet Clerk has order:view (200), Nurse does NOT (403)
    const clerkReq = await makeAuthedReq(
      `http://localhost/api/v1/orders?view=history&from=2020-01-01&to=2030-12-31`,
      'clerk.silva',
      'GET',
    );
    expect((await getOrders(clerkReq)).status).toBe(200);

    const nurseReq = await makeAuthedReq(
      `http://localhost/api/v1/orders?view=history&from=2020-01-01&to=2030-12-31`,
      nurse.username,
      'GET',
    );
    expect((await getOrders(nurseReq)).status).toBe(403);

    // TC-V5-10g: Waiting list still sorts URGENT_READY_MADE before NORMAL
    const waitReq = await makeAuthedReq(
      `http://localhost/api/v1/orders?status=SUBMITTED&includeAvailability=false`,
      'dr.wijesinghe',
      'GET',
    );
    const waitJson = await (await getOrders(waitReq)).json();
    const wIdxUrgent = waitJson.orders.findIndex((o: { id: string }) => o.id === waitUrgent.id);
    const wIdxNormal = waitJson.orders.findIndex((o: { id: string }) => o.id === waitNormal.id);
    expect(wIdxUrgent).toBeGreaterThanOrEqual(0);
    expect(wIdxNormal).toBeGreaterThanOrEqual(0);
    expect(wIdxUrgent).toBeLessThan(wIdxNormal);
  });
});
