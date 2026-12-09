import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { SESSION_COOKIE } from '@/server/auth/session';
import { generateSessionToken, sha256 } from '@/server/crypto';
import { getFoodItemAvailabilities, NO_AGREEMENT_BLOCK_REASON } from '@/server/services/item-availability.service';
import { GET as getAdmin, POST as postAdmin } from '@/app/api/v1/admin/route';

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

afterAll(async () => {
  if (!RUN_INTEGRATION) return;
  if (createdSessionIds.length > 0) {
    await prisma.userSession.deleteMany({ where: { id: { in: createdSessionIds } } });
  }
});

async function makeAuthedReq(
  url: string,
  username: string,
  method: 'GET' | 'POST' = 'POST',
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
// DEF-SEC-01 — Shared safeNext() prevents open redirects (incl. /\evil.example)
// ============================================================================
describe('DEF-SEC-01 — Shared safeNext() helper for login and layout redirects', () => {
  it('TC-SEC-01a: src/lib/safe-next.ts exists and is used by both login/page.tsx and (app)/layout.tsx', () => {
    const helperPath = path.join(ROOT, 'src/lib/safe-next.ts');
    expect(fs.existsSync(helperPath)).toBe(true);
    const loginSrc = fs.readFileSync(path.join(ROOT, 'src/app/login/page.tsx'), 'utf8');
    const layoutSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/layout.tsx'), 'utf8');
    expect(loginSrc).toMatch(/safeNext/);
    expect(layoutSrc).toMatch(/safeNext/);
  });

  it('TC-SEC-01b: safeNext() rejects external URLs, //, /\\, backslashes anywhere, javascript:, and control characters', async () => {
    const modPath = path.join(ROOT, 'src/lib/safe-next.ts');
    expect(fs.existsSync(modPath)).toBe(true);
    const { safeNext } = await import('@/lib/safe-next');

    const malicious = [
      'https://evil.example',
      'http://evil.example/ward',
      '//evil.example',
      '/\\evil.example',
      '\\evil.example',
      '/ward\\..\\evil',
      '/%5cevil.example',
      '/%5Cevil.example',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      '/ward\r\nSet-Cookie: a=1',
      '/ward\nfoo',
      '/ward\x00bar',
      '/ward\tfoo',
      '/login',
      '/login?next=/ward',
      '',
      null,
      undefined,
    ];
    for (const payload of malicious) {
      expect(safeNext(payload), `payload: ${JSON.stringify(payload)}`).toBe('/');
    }
  });

  it('TC-SEC-01c: safeNext() preserves valid same-origin DietDesk routes and query strings', async () => {
    const { safeNext } = await import('@/lib/safe-next');
    expect(safeNext('/ward')).toBe('/ward');
    expect(safeNext('/ward?ward=abc123')).toBe('/ward?ward=abc123');
    expect(safeNext('/needed')).toBe('/needed');
    expect(safeNext('/orders?date=2026-07-15&window=A')).toBe('/orders?date=2026-07-15&window=A');
  });
});

// ============================================================================
// Safety switch — "Block extras with no supplier agreement"
// ============================================================================
describe('Safety switch — Block extras with no supplier agreement (ADMIN only, default OFF, audited, confirm list)', () => {
  const itInt = RUN_INTEGRATION ? it : it.skip;

  itInt('TC-SW-01: defaults to OFF when setting row is absent (fresh/production DB) and behaves as before v3', async () => {
    const existingRows = await prisma.setting.findMany({
      where: { key: 'block_extras_without_agreement' },
    });
    await prisma.setting.deleteMany({ where: { key: 'block_extras_without_agreement' } });
    try {
      // Evaluate on 2028-06-15 where NO agreements exist
      const avail = await getFoodItemAvailabilities({ evalDate: '2028-06-15', month: '2028-06' });
      const apple = [...avail.values()].find((v) => v.serial === '2010')!;
      expect(apple.noAgreementBlocked).toBe(false);
      expect(apple.availability.blocked).toBe(false);
      expect(apple.availability.blockReason).not.toBe(NO_AGREEMENT_BLOCK_REASON);
    } finally {
      for (const r of existingRows) {
        await prisma.setting.create({
          data: {
            key: r.key,
            value: r.value as string,
            version: r.version,
            source: r.source,
            changedByUserId: r.changedByUserId,
          },
        });
      }
    }
  });

  itInt('TC-SW-02: Hospital Administrator can toggle ON (audited) to enforce no-agreement blocking, and toggle OFF again', async () => {
    const existingRows = await prisma.setting.findMany({
      where: { key: 'block_extras_without_agreement' },
      orderBy: { version: 'desc' },
    });
    const prevVal = existingRows[0]?.value === 'true';

    try {
      // Turn OFF first via API
      const reqOff = await makeAuthedReq('http://localhost/api/v1/admin', 'admin', 'POST', {
        action: 'toggle_no_agreement_block',
        enabled: false,
      });
      const resOff = await postAdmin(reqOff);
      expect(resOff.status).toBe(200);

      const availOff = await getFoodItemAvailabilities({ evalDate: '2028-06-15', month: '2028-06' });
      const appleOff = [...availOff.values()].find((v) => v.serial === '2010')!;
      expect(appleOff.noAgreementBlocked).toBe(false);

      // Turn ON via API
      const reqOn = await makeAuthedReq('http://localhost/api/v1/admin', 'admin', 'POST', {
        action: 'toggle_no_agreement_block',
        enabled: true,
      });
      const resOn = await postAdmin(reqOn);
      expect(resOn.status).toBe(200);

      const availOn = await getFoodItemAvailabilities({ evalDate: '2028-06-15', month: '2028-06' });
      const appleOn = [...availOn.values()].find((v) => v.serial === '2010')!;
      expect(appleOn.noAgreementBlocked).toBe(true);
      expect(appleOn.availability.blocked).toBe(true);
      expect(appleOn.availability.blockReason).toBe(NO_AGREEMENT_BLOCK_REASON);

      // Verify AuditLog recorded the toggle
      const audit = await prisma.auditLog.findFirst({
        where: { action: 'SETTING_NO_AGREEMENT_BLOCK_CHANGED', entityId: 'block_extras_without_agreement' },
        orderBy: { at: 'desc' },
      });
      expect(audit).not.toBeNull();
      expect((audit!.after as Record<string, unknown>).enabled).toBe(true);
    } finally {
      // Restore previous value
      const latest = await prisma.setting.findFirst({
        where: { key: 'block_extras_without_agreement' },
        orderBy: { version: 'desc' },
      });
      await prisma.setting.create({
        data: {
          key: 'block_extras_without_agreement',
          value: prevVal ? 'true' : 'false',
          version: (latest?.version ?? 0) + 1,
        },
      });
    }
  });

  itInt('TC-SW-03: non-ADMIN roles (Diet Clerk, MO) receive HTTP 403 when trying to toggle the safety switch', async () => {
    for (const username of ['clerk.silva', 'dr.fernando']) {
      const req = await makeAuthedReq('http://localhost/api/v1/admin', username, 'POST', {
        action: 'toggle_no_agreement_block',
        enabled: true,
      });
      const res = await postAdmin(req);
      expect(res.status).toBe(403);
    }
  });

  itInt('TC-SW-04: GET /api/v1/admin exposes noAgreementConfirmPreview (uncovered groups & items) and /settings UI has confirm dialog', async () => {
    const req = await makeAuthedReq('http://localhost/api/v1/admin', 'admin', 'GET');
    const res = await getAdmin();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.noAgreementPreview).toBeDefined();
    expect(typeof body.noAgreementPreview.enabled).toBe('boolean');
    expect(Array.isArray(body.noAgreementPreview.uncoveredGroups)).toBe(true);
    expect(Array.isArray(body.noAgreementPreview.uncoveredItems)).toBe(true);

    const settingsUi = fs.readFileSync(path.join(ROOT, 'src/app/(app)/settings/page.tsx'), 'utf8');
    expect(settingsUi).toMatch(/Block extras with no supplier agreement/i);
    expect(settingsUi).toMatch(/toggle_no_agreement_block/);
    expect(settingsUi).toMatch(/Confirm and turn on/i);
  });

  it('TC-SW-05: prisma/seed.ts turns block_extras_without_agreement ON in demo/dev/datarun seed only (not circular defaults)', () => {
    const seedSrc = fs.readFileSync(path.join(ROOT, 'prisma/seed.ts'), 'utf8');
    expect(seedSrc).toContain('block_extras_without_agreement');
    const demoIdx = seedSrc.indexOf('async function seedDemoHospital');
    const swIdx = seedSrc.indexOf('block_extras_without_agreement');
    expect(demoIdx).toBeGreaterThan(0);
    expect(swIdx).toBeGreaterThan(demoIdx);
  });
});
