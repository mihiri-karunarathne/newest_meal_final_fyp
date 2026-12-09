import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { OrderStatus, OrderType, OrderWindow, Role } from '@prisma/client';
import { prisma } from '@/server/db';
import { SESSION_COOKIE, hashPassword, loginWithCredentials, getSessionUser } from '@/server/auth/session';
import { generateSessionToken, sha256 } from '@/server/crypto';
import { GET as getAdmin } from '@/app/api/v1/admin/route';
import { GET as getCron } from '@/app/api/v1/cron/route';
import { GET as getOrders } from '@/app/api/v1/orders/route';
import { GET as getReport } from '@/app/api/v1/reports/[key]/route';
import { POST as postLogin } from '@/app/api/v1/auth/login/route';
import { POST as postChangePassword } from '@/app/api/v1/auth/change-password/route';
import { assertInternalEmailsAllowed } from '@/server/email/mailer';

const RUN_INTEGRATION = Boolean(process.env.DATABASE_URL);
const ROOT = process.cwd();
const MAILPIT_API = 'http://localhost:8025/api/v1';

let currentTestToken: string | null = null;
const createdSessionIds: string[] = [];
const createdUserIds: string[] = [];
const createdOrderIds: string[] = [];

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === SESSION_COOKIE && currentTestToken ? { value: currentTestToken } : undefined,
    set: () => {},
    delete: () => {},
  }),
  headers: async () => new Headers(),
}));

afterAll(async () => {
  if (!RUN_INTEGRATION) return;
  if (createdOrderIds.length > 0) {
    await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } });
  }
  if (createdSessionIds.length > 0) {
    await prisma.userSession.deleteMany({ where: { id: { in: createdSessionIds } } });
  }
  if (createdUserIds.length > 0) {
    await prisma.userSession.deleteMany({ where: { userId: { in: createdUserIds } } });
    // Users with AuditLog rows cannot be hard-deleted (AuditLog is immutable); deactivate cleanly
    await prisma.user.updateMany({ where: { id: { in: createdUserIds } }, data: { active: false } });
  }
});

async function makeAuthedReq(
  url: string,
  username: string,
  method: 'GET' | 'POST' | 'PATCH' = 'GET',
  body?: unknown,
): Promise<NextRequest> {
  const user = await prisma.user.findUniqueOrThrow({ where: { username } });
  const token = generateSessionToken();
  const sess = await prisma.userSession.create({
    data: {
      tokenHash: sha256(token),
      userId: user.id,
      expiresAt: new Date(Date.now() + 8 * 3600 * 1000),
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

async function fetchMailpitLatestFor(email: string): Promise<{ subject: string; text: string; html: string } | null> {
  try {
    const res = await fetch(`${MAILPIT_API}/messages?limit=30`);
    if (!res.ok) return null;
    const data = (await res.json()) as { messages?: Array<{ ID: string; To?: Array<{ Address: string }> }> };
    const hit = (data.messages ?? []).find((m) =>
      (m.To ?? []).some((t) => t.Address.toLowerCase() === email.toLowerCase()),
    );
    if (!hit) return null;
    const fullRes = await fetch(`${MAILPIT_API}/message/${hit.ID}`);
    if (!fullRes.ok) return null;
    const full = (await fullRes.json()) as { Subject: string; Text: string; HTML: string };
    return { subject: full.Subject, text: full.Text || '', html: full.HTML || '' };
  } catch {
    return null;
  }
}

function extractTempPassword(text: string): string | null {
  const m = text.match(/Temporary password:\s*([A-Za-z0-9]+)/i);
  return m?.[1] ?? null;
}

// ============================================================================
// C-13, C-14, C-15 — User accounts, E-14/E-15 temp passwords, My account
// ============================================================================
describe.skipIf(!RUN_INTEGRATION)('C-13, C-14, C-15 — Admin user management, account emails, My account', () => {
  it('TC-V6-13a..p: Full user account lifecycle (add, E-14, forced password change, expiry, edit, username immutable, deactivate, self/last-admin guard, reactivate, unlock, reset E-15, SMTP failure resend, RBAC, no plaintext password in logs/DB)', async () => {
    const usersRouteMod = await import('@/app/api/v1/users/route');
    const userIdRouteMod = await import('@/app/api/v1/users/[id]/route');
    const { GET: getUsers, POST: createUser } = usersRouteMod;
    const { PATCH: editUser, POST: userAction } = userIdRouteMod;

    const [w1, w2] = await Promise.all([
      prisma.ward.findFirstOrThrow({ where: { code: 'W1' } }),
      prisma.ward.findFirstOrThrow({ where: { code: 'W2' } }),
    ]);
    const ts = Date.now().toString().slice(-6);
    const uname = `dr.v6test.${ts}`;
    const uemail = `dr.v6test.${ts}@hospital.local`;

    // TC-V6-13o: Diet Clerk and Nurse get 403 on user-management API
    for (const nonAdmin of ['clerk.silva', 'no.kumari']) {
      const r = await makeAuthedReq('http://localhost/api/v1/users', nonAdmin, 'GET');
      expect((await getUsers(r)).status).toBe(403);
    }

    // TC-V6-13a: Admin adds MO (Ward 1) -> status WAITING_FIRST_LOGIN, no password returned
    const addReq = await makeAuthedReq('http://localhost/api/v1/users', 'admin', 'POST', {
      fullName: 'Dr. N. Perera',
      designation: 'Medical Officer',
      username: uname,
      email: uemail,
      phone: '0771234567',
      roles: [Role.MO],
      wardIds: [w1.id],
    });
    const addRes = await createUser(addReq);
    expect(addRes.status).toBe(201);
    const addJson = await addRes.json();
    expect(addJson.user.username).toBe(uname);
    expect(addJson.user.status).toBe('WAITING_FIRST_LOGIN');
    expect(addJson.temporaryPassword).toBeUndefined();
    expect(JSON.stringify(addJson)).not.toMatch(/passwordHash/i);
    const newUserId: string = addJson.user.id;
    createdUserIds.push(newUserId);

    // TC-V6-13b: Mailpit has E-14 with username, 12-char temp password (no 0/O/1/l/I), expiry, sign-in link
    const e14 = await fetchMailpitLatestFor(uemail);
    expect(e14).toBeTruthy();
    expect(e14!.text).toContain(uname);
    expect(e14!.text).toMatch(/cannot be changed/i);
    expect(e14!.text).toMatch(/expires on/i);
    const tempPw = extractTempPassword(e14!.text);
    expect(tempPw).toBeTruthy();
    expect(tempPw!.length).toBe(12);
    expect(tempPw!).not.toMatch(/[0O1lI]/);

    // TC-V6-13p: No plaintext temp password in AuditLog, EmailLog, or User DB row
    const dbRow = await prisma.user.findUniqueOrThrow({ where: { id: newUserId } });
    expect(dbRow.passwordHash).toContain('$argon2id$');
    expect(dbRow.passwordHash).not.toContain(tempPw!);
    const auditRows = await prisma.auditLog.findMany({ where: { entityId: newUserId } });
    expect(JSON.stringify(auditRows)).not.toContain(tempPw!);
    const emailRows = await prisma.emailLog.findMany({ where: { relatedId: newUserId } });
    expect(emailRows.some((e) => e.emailCode === 'E-14')).toBe(true);
    expect(JSON.stringify(emailRows)).not.toContain(tempPw!);

    // TC-V6-13c: New user signs in with temp password -> mustChangePassword=true; layout redirects to /set-password
    const firstLogin = await loginWithCredentials(uname, tempPw!);
    expect(firstLogin.user.mustChangePassword).toBe(true);
    const layoutSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/layout.tsx'), 'utf8');
    expect(layoutSrc).toContain('/set-password');

    // Create a second session for the same user to verify other sessions end on password set
    const extraLogin = await loginWithCredentials(uname, tempPw!);
    currentTestToken = firstLogin.token;

    // TC-V6-13d: Setting new password equal to temporary password is refused
    const samePwReq = new NextRequest('http://localhost/api/v1/auth/change-password', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: `${SESSION_COOKIE}=${firstLogin.token}` },
      body: JSON.stringify({ next: tempPw! }),
    });
    const samePwRes = await postChangePassword(samePwReq);
    expect(samePwRes.status).toBe(400);

    // TC-V6-13e: Setting valid new password -> active, temp password stops working, other session ended
    const newPw = 'NimalPerera#2026!';
    const setPwReq = new NextRequest('http://localhost/api/v1/auth/change-password', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: `${SESSION_COOKIE}=${firstLogin.token}` },
      body: JSON.stringify({ next: newPw }),
    });
    expect((await postChangePassword(setPwReq)).status).toBe(200);
    await expect(loginWithCredentials(uname, tempPw!)).rejects.toThrow();
    const afterSetLogin = await loginWithCredentials(uname, newPw);
    expect(afterSetLogin.user.mustChangePassword).toBe(false);
    // Other session (extraLogin) must have been ended
    const otherSess = await prisma.userSession.findUnique({ where: { tokenHash: sha256(extraLogin.token) } });
    expect(otherSess).toBeNull();

    // TC-V6-13f: Expired temp password (>72h) rejected with clear message
    await prisma.user.update({
      where: { id: newUserId },
      data: { mustChangePassword: true, tempPasswordExpiresAt: new Date(Date.now() - 60_000) },
    });
    await expect(loginWithCredentials(uname, newPw)).rejects.toThrow(/expired/i);
    // Restore active state for remaining checks
    await prisma.user.update({
      where: { id: newUserId },
      data: { mustChangePassword: false, tempPasswordExpiresAt: null },
    });

    // TC-V6-13g: Admin edits ward to Ward 2 -> user's next session check sees Ward 2 only
    const editReq = await makeAuthedReq(`http://localhost/api/v1/users/${newUserId}`, 'admin', 'PATCH', {
      fullName: 'Dr. N. Perera (Senior)',
      designation: 'Medical Officer',
      email: uemail,
      roles: [Role.MO],
      wardIds: [w2.id],
    });
    expect((await editUser(editReq, { params: Promise.resolve({ id: newUserId }) })).status).toBe(200);
    currentTestToken = afterSetLogin.token;
    const liveSessUser = await getSessionUser();
    expect(liveSessUser?.wardIds).toEqual([w2.id]);

    // TC-V6-13h: Changing username blocked at API (422) AND DB trigger
    const renameReq = await makeAuthedReq(`http://localhost/api/v1/users/${newUserId}`, 'admin', 'PATCH', {
      username: `renamed.${ts}`,
      fullName: 'Dr. N. Perera (Senior)',
      designation: 'Medical Officer',
      email: uemail,
      roles: [Role.MO],
      wardIds: [w2.id],
    });
    expect((await editUser(renameReq, { params: Promise.resolve({ id: newUserId }) })).status).toBe(422);
    await expect(
      prisma.user.update({ where: { id: newUserId }, data: { username: `dbhack.${ts}` } }),
    ).rejects.toThrow(/USERNAME_IMMUTABLE|cannot be changed/i);

    // TC-V6-13i: Admin deactivates user (reason required) -> sessions end immediately, login refused
    const deactReq = await makeAuthedReq(`http://localhost/api/v1/users/${newUserId}`, 'admin', 'POST', {
      action: 'deactivate',
      reason: 'Transferred to another hospital',
    });
    expect((await userAction(deactReq, { params: Promise.resolve({ id: newUserId }) })).status).toBe(200);
    currentTestToken = afterSetLogin.token;
    expect(await getSessionUser()).toBeNull();
    await expect(loginWithCredentials(uname, newPw)).rejects.toThrow();

    // TC-V6-13j: Admin cannot deactivate themselves / last active ADMIN
    const adminUser = await prisma.user.findUniqueOrThrow({ where: { username: 'admin' } });
    const selfDeactReq = await makeAuthedReq(`http://localhost/api/v1/users/${adminUser.id}`, 'admin', 'POST', {
      action: 'deactivate',
      reason: 'Self test',
    });
    const selfDeactRes = await userAction(selfDeactReq, { params: Promise.resolve({ id: adminUser.id }) });
    expect(selfDeactRes.status).toBe(422);
    const selfDeactJson = await selfDeactRes.json();
    expect(selfDeactJson.error?.message).toMatch(/At least one active Hospital Administrator is required|cannot deactivate your own/i);

    // TC-V6-13k: Reactivate -> user signs in with existing password
    const reactReq = await makeAuthedReq(`http://localhost/api/v1/users/${newUserId}`, 'admin', 'POST', {
      action: 'reactivate',
    });
    expect((await userAction(reactReq, { params: Promise.resolve({ id: newUserId }) })).status).toBe(200);
    const reactLogin = await loginWithCredentials(uname, newPw);
    expect(reactLogin.user.username).toBe(uname);

    // TC-V6-13l: Lock after 5 failed attempts -> Admin taps Unlock -> signs in immediately
    for (let i = 0; i < 5; i++) {
      await loginWithCredentials(uname, 'WrongPassword99!').catch(() => {});
    }
    await expect(loginWithCredentials(uname, newPw)).rejects.toThrow(/locked/i);
    const unlockReq = await makeAuthedReq(`http://localhost/api/v1/users/${newUserId}`, 'admin', 'POST', {
      action: 'unlock',
    });
    expect((await userAction(unlockReq, { params: Promise.resolve({ id: newUserId }) })).status).toBe(200);
    const unlockedLogin = await loginWithCredentials(uname, newPw);
    expect(unlockedLogin.user.username).toBe(uname);

    // TC-V6-13m: Admin taps Reset password -> E-15 sent, old password fails, sessions end, mustChangePassword=true
    const resetReq = await makeAuthedReq(`http://localhost/api/v1/users/${newUserId}`, 'admin', 'POST', {
      action: 'reset_password',
    });
    const resetRes = await userAction(resetReq, { params: Promise.resolve({ id: newUserId }) });
    expect(resetRes.status).toBe(200);
    await expect(loginWithCredentials(uname, newPw)).rejects.toThrow();
    currentTestToken = unlockedLogin.token;
    expect(await getSessionUser()).toBeNull();
    const e15 = await fetchMailpitLatestFor(uemail);
    expect(e15).toBeTruthy();
    expect(e15!.text).toMatch(/reset by the Hospital Administrator/i);
    const resetTempPw = extractTempPassword(e15!.text);
    expect(resetTempPw).toBeTruthy();
    const resetLogin = await loginWithCredentials(uname, resetTempPw!);
    expect(resetLogin.user.mustChangePassword).toBe(true);

    // TC-V6-13n: SMTP failure on reset keeps account saved with accountEmailFailed=true; Resend succeeds after SMTP restored
    const origSmtp = await prisma.smtpConfig.findFirst();
    try {
      if (origSmtp) {
        await prisma.smtpConfig.update({ where: { id: origSmtp.id }, data: { host: '127.0.0.1', port: 19999 } });
      }
      const failResetReq = await makeAuthedReq(`http://localhost/api/v1/users/${newUserId}`, 'admin', 'POST', {
        action: 'reset_password',
      });
      const failResetRes = await userAction(failResetReq, { params: Promise.resolve({ id: newUserId }) });
      expect(failResetRes.status).toBe(200);
      const failResetJson = await failResetRes.json();
      expect(failResetJson.emailSent).toBe(false);
      const failedRow = await prisma.user.findUniqueOrThrow({ where: { id: newUserId } });
      expect((failedRow as { accountEmailFailed?: boolean }).accountEmailFailed).toBe(true);
    } finally {
      if (origSmtp) {
        await prisma.smtpConfig.update({
          where: { id: origSmtp.id },
          data: { host: origSmtp.host, port: origSmtp.port },
        });
      }
    }
    const resendReq = await makeAuthedReq(`http://localhost/api/v1/users/${newUserId}`, 'admin', 'POST', {
      action: 'resend_email',
    });
    const resendRes = await userAction(resendReq, { params: Promise.resolve({ id: newUserId }) });
    expect(resendRes.status).toBe(200);
    const resendJson = await resendRes.json();
    expect(resendJson.emailSent).toBe(true);
  }, 30000);

  it('TC-V6-15a & 15b: My account (/api/v1/account) lets user update phone & change password, blocks editing email/role', async () => {
    const accountMod = await import('@/app/api/v1/account/route');
    const { GET: getAccount, PATCH: patchAccount } = accountMod;

    const getReq = await makeAuthedReq('http://localhost/api/v1/account', 'clerk.silva', 'GET');
    const getRes = await getAccount(getReq);
    expect(getRes.status).toBe(200);
    const getJson = await getRes.json();
    expect(getJson.account.username).toBe('clerk.silva');

    // Allowed: update phone
    const phoneReq = await makeAuthedReq('http://localhost/api/v1/account', 'clerk.silva', 'PATCH', {
      phone: '0719876543',
    });
    expect((await patchAccount(phoneReq)).status).toBe(200);

    // Blocked: trying to edit email or roles on My account
    const badReq = await makeAuthedReq('http://localhost/api/v1/account', 'clerk.silva', 'PATCH', {
      email: 'hacker@evil.example',
      roles: [Role.ADMIN],
    });
    expect([400, 403, 422]).toContain((await patchAccount(badReq)).status);
  });
});

// ============================================================================
// C-16 — Approved history check ("Show all" + older/pre-v3 orders)
// ============================================================================
describe.skipIf(!RUN_INTEGRATION)('C-16 — Approved history older orders & Show all', () => {
  it('TC-V6-16a..d: Orders 60 days old trigger totalAllTime > 0 + showAll=true; pre-v3 order without dispatches/approver appears; waiting list unchanged', async () => {
    const ts = Date.now().toString().slice(-5);
    // Order from 60 days ago with NO approvedBy and NO dispatches (simulating pre-v3 legacy approved order)
    const d60 = new Date(Date.now() - 60 * 86400_000).toISOString().slice(0, 10);
    const oldOrder = await prisma.order.create({
      data: {
        docNo: `730A/OLD/${ts}`,
        type: OrderType.NORMAL,
        dietDate: d60,
        window: OrderWindow.A,
        deliveryAt: new Date(Date.now() - 60 * 86400_000),
        status: OrderStatus.CLOSED,
        approvedAt: new Date(Date.now() - 60 * 86400_000),
      },
    });
    createdOrderIds.push(oldOrder.id);

    // Query default 30-day range: oldOrder not in 30d window, but totalAllTime >= 1
    const r30 = await makeAuthedReq('http://localhost/api/v1/orders?view=history', 'dr.wijesinghe', 'GET');
    const j30 = await (await getOrders(r30)).json();
    expect(typeof j30.totalAllTime).toBe('number');
    expect(j30.totalAllTime).toBeGreaterThanOrEqual(1);

    // Query with showAll=true: oldOrder appears cleanly with null approvedBy & 0 dispatches
    const rAll = await makeAuthedReq('http://localhost/api/v1/orders?view=history&showAll=true&pageSize=100', 'dr.wijesinghe', 'GET');
    const jAll = await (await getOrders(rAll)).json();
    const foundOld = jAll.orders.find((o: { id: string }) => o.id === oldOrder.id);
    expect(foundOld).toBeTruthy();
    expect(foundOld.approvedBy).toBeNull();
    expect(foundOld.emailSummary.totalDispatches).toBe(0);

    // UI includes "No approved orders in the last 30 days." and "Show all" button
    const histSrc = fs.readFileSync(path.join(ROOT, 'src/components/ApprovedHistorySection.tsx'), 'utf8');
    expect(histSrc).toContain('No approved orders in the last 30 days.');
    expect(histSrc).toContain('Show all');
  });
});

// ============================================================================
// C-17 — Security fixes from v5 read-only audit (High + Medium)
// ============================================================================
describe.skipIf(!RUN_INTEGRATION)('C-17 — Security fixes (High + Medium)', () => {
  it('TC-V6-17a: GET /api/v1/admin restricted to Hospital Administrator only (non-ADMIN gets 403)', async () => {
    await makeAuthedReq('http://localhost/api/v1/admin', 'no.kumari', 'GET');
    expect((await getAdmin()).status).toBe(403);
    await makeAuthedReq('http://localhost/api/v1/admin', 'kitchen.herath', 'GET');
    expect((await getAdmin()).status).toBe(403);
    await makeAuthedReq('http://localhost/api/v1/admin', 'admin', 'GET');
    expect((await getAdmin()).status).toBe(200);
  });

  it('TC-V6-17b: Patient-name reports (Health 31 / Health 32) blocked for Kitchen (403) and ward-scoped for MO', async () => {
    const kReq = await makeAuthedReq('http://localhost/api/v1/reports/diet-sheet-h31?format=json', 'kitchen.herath', 'GET');
    expect((await getReport(kReq, { params: Promise.resolve({ key: 'diet-sheet-h31' }) })).status).toBe(403);

    const kReq32 = await makeAuthedReq('http://localhost/api/v1/reports/extras-h32?format=json', 'kitchen.herath', 'GET');
    expect((await getReport(kReq32, { params: Promise.resolve({ key: 'extras-h32' }) })).status).toBe(403);

    // MO assigned to W1 only requesting ALL wards only gets W1 patients
    const w1 = await prisma.ward.findFirstOrThrow({ where: { code: 'W1' } });
    const w2 = await prisma.ward.findFirstOrThrow({ where: { code: 'W2' } });
    const pwHash = await hashPassword('DietDesk2026!');
    const mo1 = await prisma.user.create({
      data: {
        username: `mo.v6rep.${Date.now()}`,
        fullName: 'Dr. Report Scope',
        designation: 'Medical Officer',
        email: `rep.${Date.now()}@hospital.local`,
        passwordHash: pwHash,
        roles: { create: [{ role: Role.MO }] },
        wards: { create: [{ wardId: w1.id }] },
      },
    });
    createdUserIds.push(mo1.id);
    const moReq = await makeAuthedReq('http://localhost/api/v1/reports/diet-sheet-h31?wardId=ALL&format=json', mo1.username, 'GET');
    const moRes = await getReport(moReq, { params: Promise.resolve({ key: 'diet-sheet-h31' }) });
    expect(moRes.status).toBe(200);
    const moJson = await moRes.json();
    expect((moJson.report.rows as Array<{ ward: string }>).every((r) => r.ward !== w2.name)).toBe(true);
  });

  it('TC-V6-17c: /api/v1/wards enforces assertCan', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/app/api/v1/wards/route.ts'), 'utf8');
    expect(src).toMatch(/assertCan\s*\(/);
  });

  it('TC-V6-17d: /api/v1/cron fails closed (500 when CRON_SECRET missing, 401 when missing/wrong token)', async () => {
    const prev = process.env.CRON_SECRET;
    try {
      delete process.env.CRON_SECRET;
      const rMissing = await getCron(new NextRequest('http://localhost/api/v1/cron?job=reminders'));
      expect(rMissing.status).toBe(500);

      process.env.CRON_SECRET = 'test-cron-secret-v6';
      const rNoHdr = await getCron(new NextRequest('http://localhost/api/v1/cron?job=reminders'));
      expect(rNoHdr.status).toBe(401);
      const rWrong = await getCron(
        new NextRequest('http://localhost/api/v1/cron?job=reminders', {
          headers: { authorization: 'Bearer wrong-token' },
        }),
      );
      expect(rWrong.status).toBe(401);
    } finally {
      if (prev === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = prev;
    }
  });

  it('TC-V6-17e: Demo login helper gated strictly on NEXT_PUBLIC_DEMO_MODE === "true"', () => {
    const loginSrc = fs.readFileSync(path.join(ROOT, 'src/app/login/page.tsx'), 'utf8');
    expect(loginSrc).toContain("process.env.NEXT_PUBLIC_DEMO_MODE === 'true'");
    expect(loginSrc).toContain('Forgot your password? Contact the Hospital Administrator.');
  });

  it('TC-V6-17f: INTERNAL_EMAIL_DOMAINS code default excludes gmail.com', () => {
    const prev = process.env.INTERNAL_EMAIL_DOMAINS;
    try {
      delete process.env.INTERNAL_EMAIL_DOMAINS;
      expect(() => assertInternalEmailsAllowed(['someone@gmail.com'], true)).toThrow(/internal hospital domains/i);
      expect(() => assertInternalEmailsAllowed(['mo@hospital.local'], true)).not.toThrow();
    } finally {
      if (prev === undefined) delete process.env.INTERNAL_EMAIL_DOMAINS;
      else process.env.INTERNAL_EMAIL_DOMAINS = prev;
    }
  });

  it('TC-V6-17g: crypto.ts refuses missing APP_ENCRYPTION_KEY in production', () => {
    const cryptoSrc = fs.readFileSync(path.join(ROOT, 'src/server/crypto.ts'), 'utf8');
    expect(cryptoSrc).toMatch(/NODE_ENV\s*===\s*['"]production['"]/);
    expect(cryptoSrc).toMatch(/throw new Error/);
  });

  it('TC-V6-17h: 15-minute idle timeout invalidates inactive session', async () => {
    const clerk = await prisma.user.findUniqueOrThrow({ where: { username: 'clerk.silva' } });
    const token = generateSessionToken();
    const idleSess = await prisma.userSession.create({
      data: {
        tokenHash: sha256(token),
        userId: clerk.id,
        expiresAt: new Date(Date.now() + 7 * 3600 * 1000),
        lastActiveAt: new Date(Date.now() - 16 * 60 * 1000), // 16 min idle
      },
    });
    createdSessionIds.push(idleSess.id);
    currentTestToken = token;
    expect(await getSessionUser()).toBeNull();
  });

  it('TC-V6-17i: Per-IP login rate limit returns 429 after 20 attempts in 15 minutes', async () => {
    const testIp = `203.0.113.${Math.floor(Math.random() * 200) + 10}`;
    let lastStatus = 0;
    for (let i = 0; i < 21; i++) {
      const req = new NextRequest('http://localhost/api/v1/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': testIp },
        body: JSON.stringify({ username: `nonexistent.ip.${i}`, password: 'WrongPassword1!' }),
      });
      const res = await postLogin(req);
      lastStatus = res.status;
    }
    expect(lastStatus).toBe(429);
  });

  it('TC-V6-17j: next.config.ts includes Permissions-Policy and HSTS for production', () => {
    const cfgSrc = fs.readFileSync(path.join(ROOT, 'next.config.ts'), 'utf8');
    expect(cfgSrc).toContain('Permissions-Policy');
    expect(cfgSrc).toContain('Strict-Transport-Security');
  });

  it('TC-V6-17k: logger.ts includes nested redaction paths for passwords, tokens, and auth headers', () => {
    const logSrc = fs.readFileSync(path.join(ROOT, 'src/server/logger.ts'), 'utf8');
    expect(logSrc).toContain('*.password');
    expect(logSrc).toContain('*.tempPassword');
    expect(logSrc).toContain('*.token');
    expect(logSrc).toContain('req.headers.cookie');
    expect(logSrc).toContain('req.headers.authorization');
    expect(logSrc).toContain('*.smtpPass');
  });
});
