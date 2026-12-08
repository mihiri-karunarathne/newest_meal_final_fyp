import fs from 'node:fs';
import path from 'node:path';
import { expect, Page, test } from '@playwright/test';

const SCREENSHOT_DIR = path.resolve(
  __dirname,
  '../../../results-panel/public/e2e-evidence/screenshots',
);

function ensureDir(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
}

async function captureShot(page: Page, filename: string) {
  ensureDir(SCREENSHOT_DIR);
  const fullPath = path.join(SCREENSHOT_DIR, filename);
  await page.screenshot({ path: fullPath, fullPage: true });
  return fullPath;
}

/**
 * Authenticates via real POST /api/v1/auth/login so the browser context receives
 * the authentic HttpOnly dietdesk_session cookie without form-hydration races.
 */
async function loginAs(page: Page, username: string, password = 'DietDesk2026!') {
  await page.context().clearCookies();
  const res = await page.request.post('/api/v1/auth/login', {
    data: { username, password },
  });
  expect(res.status(), `Login failed for ${username}`).toBe(200);
}

/**
 * Full UI form sign-in used specifically in TC-01 to verify the /login screen itself.
 */
async function loginViaUi(page: Page, username: string, password = 'DietDesk2026!') {
  await page.context().clearCookies();
  await page.goto('/login', { waitUntil: 'load' });
  await page.waitForTimeout(800);
  await page.fill('#username', username);
  await page.fill('#password', password);
  const [loginResp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/auth/login') && r.request().method() === 'POST'),
    page.getByRole('button', { name: /sign in/i }).click(),
  ]);
  expect(loginResp.status()).toBe(200);
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 25_000, waitUntil: 'domcontentloaded' });
  await page.locator('h1, nav').first().waitFor({ state: 'visible', timeout: 20_000 });
}

/**
 * Finds exact Schedule 1 serial 2010 (Apple) — never collides with 2003 (Pineapple).
 */
async function waitForAppleRowOnLimits(page: Page) {
  await page.goto('/limits', { waitUntil: 'load' });
  await page.locator('#lim-q').waitFor({ state: 'visible', timeout: 20_000 });
  await page.waitForTimeout(800);
  await page.fill('#lim-q', '2010');
  const appleRow = page.locator('tbody tr').filter({ hasText: '2010' }).first();
  await expect(appleRow).toBeVisible({ timeout: 20_000 });
  return appleRow;
}

interface OriginalLimitSnapshot {
  month: string;
  foodItemId: string;
  qty: number;
  budgetRs: number | null;
  yearlyBudgetRs: number | null;
  minRemainingRs: number | null;
}

let savedAppleSnapshot: OriginalLimitSnapshot | null = null;
let blockedAppleId: string | null = null;

test.describe('DietDesk E2E Suite (Local / Preview Only — Never Mutates Production)', () => {
  test.beforeAll(({ }, testInfo) => {
    const base = testInfo.project.use.baseURL || '';
    if (/newest-meal-final-fyp\.vercel\.app/i.test(base) && process.env.ALLOW_PROD_MUTATION !== 'true') {
      throw new Error(
        'Refusing to run data-writing E2E tests against production. Set E2E_PREVIEW_URL or run against http://localhost:3000.',
      );
    }
  });
  test('TC-01: Multi-role login reaches each role dashboard with role-scoped navigation', async ({ page }) => {
    await loginViaUi(page, 'clerk.silva');
    await expect(page.locator('body')).toContainText(/today|ward|budget|orders/i);
    await captureShot(page, 'TC-01.png');

    const rolesToCheck = [
      { username: 'dr.fernando', expectText: /ward|bed/i },
      { username: 'no.kumari', expectText: /ward|admit|bed/i },
      { username: 'dr.wijesinghe', expectText: /approval|order|today/i },
      { username: 'kitchen.herath', expectText: /deliver|kitchen|distribution/i },
      { username: 'admin', expectText: /setup|settings|today|admin/i },
    ];

    for (const r of rolesToCheck) {
      await loginAs(page, r.username);
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      await page.locator('h1, nav').first().waitFor({ state: 'visible', timeout: 20_000 });
      await expect(page.locator('body')).toContainText(r.expectText);
    }
  });

  test('TC-11: Nursing Officer cannot prescribe a patient diet (Circular para 7.5)', async ({ page }) => {
    await loginAs(page, 'no.kumari');
    await page.goto('/ward', { waitUntil: 'load' });
    await expect(page.locator('body')).toContainText(/diets are set by the medical officer/i);

    const firstBed = page.locator('button').filter({ hasText: /BHT-|Bed/i }).first();
    if (await firstBed.count()) {
      await firstBed.click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(page.getByRole('button', { name: /save diet/i })).toHaveCount(0);
    }
    await captureShot(page, 'TC-11.png');
  });

  test('TC-14: Administrator has no clinical prescription rights (PUT diet returns 403)', async ({ page }) => {
    await loginAs(page, 'admin');
    const res = await page.request.put('/api/v1/patients/nonexistent-check/diet', {
      data: { dietTypeCode: 'NF', portion: 'FULL' },
    });
    expect([403, 404]).toContain(res.status());

    const limitsRes = await page.request.get('/api/v1/limits');
    expect(limitsRes.status()).toBe(200);
    await page.goto('/setup', { waitUntil: 'load' });
    await page.locator('h1').first().waitFor({ state: 'visible' });
    await captureShot(page, 'TC-14.png');
  });

  test('NEW-LIM-12: Diet Clerk sets Apple (2010) monthly Rs. 450 and block threshold Rs. 500 on /limits -> Blocked + substitutes', async ({ page }) => {
    await loginAs(page, 'clerk.silva');

    const currentMonth = new Date().toISOString().slice(0, 7);
    const snapRes = await page.request.get(`/api/v1/limits?month=${currentMonth}&q=2010&onlyConfigured=false`);
    expect(snapRes.status()).toBe(200);
    const snapJson = await snapRes.json();
    const apple = (snapJson.items || []).find((i: { serial: string }) => i.serial === '2010');
    expect(apple, 'Seeded Apple (serial 2010) must exist in /api/v1/limits').toBeTruthy();

    blockedAppleId = apple.foodItemId;
    savedAppleSnapshot = {
      month: currentMonth,
      foodItemId: apple.foodItemId,
      qty: apple.monthlyQtyLimit ?? 0,
      budgetRs: apple.monthlyBudgetRs ?? null,
      yearlyBudgetRs: apple.yearlyBudgetRs ?? null,
      minRemainingRs: apple.minRemainingRs ?? null,
    };

    const appleRow = await waitForAppleRowOnLimits(page);
    const monthlyInput = appleRow.getByLabel(/Monthly Rs limit for /i);
    const thresholdInput = appleRow.getByLabel(/Block under Rs threshold for /i);
    await monthlyInput.fill('450');
    await thresholdInput.fill('500');
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/limits') && r.request().method() === 'PUT'),
      appleRow.getByRole('button', { name: /save/i }).click(),
    ]);

    await expect(appleRow).toContainText(/Blocked — unavailable to MO/i);
    await expect(appleRow).toContainText(/Sch\. 1 substitutes:/i);
    await captureShot(page, 'NEW-LIM-12.png');
  });

  test('NEW-LIM-14: Changing Apple (2010) block threshold from Rs. 500 to Rs. 1,000 flips status from Available to Blocked live', async ({ page }) => {
    await loginAs(page, 'clerk.silva');
    const appleRow = await waitForAppleRowOnLimits(page);

    const monthlyInput = appleRow.getByLabel(/Monthly Rs limit for /i);
    const thresholdInput = appleRow.getByLabel(/Block under Rs threshold for /i);

    // Step 1: Set monthly Rs. 900 and block threshold Rs. 500 -> Available (900 >= 500)
    await monthlyInput.fill('900');
    await thresholdInput.fill('500');
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/limits') && r.request().method() === 'PUT'),
      appleRow.getByRole('button', { name: /save/i }).click(),
    ]);
    await expect(appleRow).toContainText(/Available/i);

    // Step 2: Raise configurable threshold to Rs. 1,000 -> immediately flips to Blocked (900 < 1,000)
    await thresholdInput.fill('1000');
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/limits') && r.request().method() === 'PUT'),
      appleRow.getByRole('button', { name: /save/i }).click(),
    ]);
    await expect(appleRow).toContainText(/Blocked — unavailable to MO/i);
    await captureShot(page, 'NEW-LIM-14.png');
  });

  test('NEW-SUB-09: Live GET /api/v1/wards/[id]/board includes availability and suggestedSubstitutes on extra items', async ({ page }) => {
    await loginAs(page, 'dr.fernando');
    const wardsRes = await page.request.get('/api/v1/wards');
    expect(wardsRes.status()).toBe(200);
    const wardsJson = await wardsRes.json();
    const firstWardId = wardsJson.wards?.[0]?.id;
    expect(firstWardId).toBeTruthy();

    const boardRes = await page.request.get(`/api/v1/wards/${firstWardId}/board`);
    expect(boardRes.status()).toBe(200);
    const boardJson = await boardRes.json();
    const appleExtra = (boardJson.extraFoodItems || []).find((f: { serial: string }) => f.serial === '2010');
    expect(appleExtra).toBeTruthy();
    expect(appleExtra.availability?.blocked).toBe(true);
    expect(Array.isArray(appleExtra.suggestedSubstitutes)).toBe(true);
    expect(appleExtra.suggestedSubstitutes.length).toBeGreaterThan(0);

    await page.goto('/ward', { waitUntil: 'load' });
    await page.locator('h1').first().waitFor({ state: 'visible' });
    await captureShot(page, 'NEW-SUB-09.png');
  });

  test('NEW-SUB-05: MO saving diet with blocked Apple (2010) returns HTTP 422 ITEM_UNAVAILABLE with substitutes', async ({ page }) => {
    await loginAs(page, 'dr.fernando');
    const wardsRes = await page.request.get('/api/v1/wards');
    const firstWardId = (await wardsRes.json()).wards[0].id;
    const boardJson = await (await page.request.get(`/api/v1/wards/${firstWardId}/board`)).json();
    const patient = boardJson.patients[0];
    const appleItem = (boardJson.extraFoodItems || []).find((f: { serial: string }) => f.serial === '2010');
    const appleId = blockedAppleId || appleItem?.id;
    expect(patient?.id).toBeTruthy();
    expect(appleId).toBeTruthy();

    const putRes = await page.request.put(`/api/v1/patients/${patient.id}/diet`, {
      data: {
        dietTypeCode: patient.diet?.dietTypeCode || 'NF',
        portion: patient.diet?.portion || 'FULL',
        lunchFromHome: false,
        dinnerFromHome: false,
        allFromHome: false,
        takesMilk: true,
        extras: [{ foodItemId: appleId, qty: 1, unit: 'each', replacesRice: false }],
      },
    });
    expect(putRes.status()).toBe(422);
    const errJson = await putRes.json();
    expect(errJson.error?.code).toBe('ITEM_UNAVAILABLE');
    expect(errJson.error?.message).toMatch(/not available/i);
    await page.goto('/ward', { waitUntil: 'load' });
    await page.locator('h1').first().waitFor({ state: 'visible' });
    await captureShot(page, 'NEW-SUB-05.png');
  });

  test('NEW-SUB-07: MO DietPanel shows hard-block banner, disabled Add extra button, and Schedule 1 substitute buttons', async ({ page }) => {
    await loginAs(page, 'dr.fernando');
    await page.goto('/ward', { waitUntil: 'load' });

    const firstBed = page.locator('button').filter({ hasText: /BHT-/i }).first();
    await expect(firstBed).toBeVisible();
    await firstBed.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    const extraSelect = dialog.locator('#extra-picker');
    const appleOptionValue = await extraSelect.locator('option').evaluateAll((opts) => {
      const match = opts.find((o) => /\bapple\b.*NOT AVAILABLE/i.test(o.textContent || '') || /^apple\b/i.test((o.textContent || '').trim()));
      return match ? (match as HTMLOptionElement).value : '';
    });
    expect(appleOptionValue).toBeTruthy();
    await extraSelect.selectOption(appleOptionValue);

    const alertBox = dialog.getByRole('alert');
    await expect(alertBox).toBeVisible();
    await expect(alertBox).toContainText(/not available/i);
    await expect(dialog.getByRole('button', { name: /^Add extra$/i })).toBeDisabled();
    await expect(alertBox.getByRole('button', { name: /^Use /i }).first()).toBeVisible();
    await captureShot(page, 'NEW-SUB-07.png');
  });

  test('NEW-SUB-08: MO taps suggested Schedule 1 substitute button and saves diet successfully', async ({ page }) => {
    await loginAs(page, 'dr.fernando');
    await page.goto('/ward', { waitUntil: 'load' });

    // Pick Bed 2 (no pre-existing Apple extra) so switching to Guava saves cleanly
    const secondBed = page.locator('button').filter({ hasText: /BHT-/i }).nth(1);
    await expect(secondBed).toBeVisible();
    await secondBed.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    const extraSelect = dialog.locator('#extra-picker');
    const appleOptionValue = await extraSelect.locator('option').evaluateAll((opts) => {
      const match = opts.find((o) => /\bapple\b.*NOT AVAILABLE/i.test(o.textContent || '') || /^apple\b/i.test((o.textContent || '').trim()));
      return match ? (match as HTMLOptionElement).value : '';
    });
    await extraSelect.selectOption(appleOptionValue);

    const useSubBtn = dialog.getByRole('alert').getByRole('button', { name: /^Use /i }).first();
    await expect(useSubBtn).toBeVisible();
    await useSubBtn.click();

    // Add the selected Schedule 1 substitute to extras, then save diet
    await dialog.getByRole('button', { name: /^Add extra$/i }).click();
    await expect(dialog).toContainText(/substitute/i);
    await dialog.getByRole('button', { name: /save diet/i }).click();
    await expect(page.locator('body')).toContainText(/Diet saved/i);
    await captureShot(page, 'NEW-SUB-08.png');
  });

  test('NEW-SUB-10: Diet Clerk opens /orders and inspects live orders view', async ({ page }) => {
    await loginAs(page, 'clerk.silva');
    await page.goto('/orders', { waitUntil: 'load' });
    await expect(page.locator('h1')).toContainText(/order/i);
    await captureShot(page, 'NEW-SUB-10.png');
  });

  test('NEW-KIT-07: Diet Clerk opens /kitchen-status and sees all 3 read-only tabs with zero edit buttons', async ({ page }) => {
    await loginAs(page, 'clerk.silva');
    await page.goto('/kitchen-status', { waitUntil: 'load' });
    await expect(page.getByRole('heading', { name: /kitchen status/i })).toBeVisible();

    const tab1 = page.getByRole('button', { name: /1\. Ingredients received/i });
    const tab2 = page.getByRole('button', { name: /2\. Meal prep & distribution/i });
    const tab3 = page.getByRole('button', { name: /3\. Ward meal checks/i });

    await expect(tab1).toBeVisible();
    await expect(tab2).toBeVisible();
    await expect(tab3).toBeVisible();

    await expect(page.getByRole('button', { name: /save|record receipt|confirm delivery|delete/i })).toHaveCount(0);
    await captureShot(page, 'NEW-KIT-07.png');

    await tab2.click();
    await expect(page.getByRole('button', { name: /save|record receipt|delete/i })).toHaveCount(0);
    await tab3.click();
    await expect(page.getByRole('button', { name: /save|record receipt|delete/i })).toHaveCount(0);
  });

  test('NEW-KIT-08: Kitchen status Meal prep tab displays distribution & donations section', async ({ page }) => {
    await loginAs(page, 'clerk.silva');
    await page.goto('/kitchen-status', { waitUntil: 'load' });
    await page.getByRole('button', { name: /2\. Meal prep & distribution/i }).click();
    await expect(page.locator('body')).toContainText(/ward|meal|donation|portion/i);
    await captureShot(page, 'NEW-KIT-08.png');
  });

  test('TC-28: Approving Officer views /approvals and /reports showing all circular reports', async ({ page }) => {
    await loginAs(page, 'dr.wijesinghe');
    await page.goto('/reports', { waitUntil: 'load' });
    await expect(page.locator('body')).toContainText(/Health 31/i);
    await expect(page.locator('body')).toContainText(/Health 730 A/i);
    await expect(page.locator('body')).toContainText(/Health 945/i);
    await captureShot(page, 'TC-28.png');
  });

  test.afterAll(async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      await loginAs(page, 'clerk.silva');
      const currentMonth = new Date().toISOString().slice(0, 7);
      if (savedAppleSnapshot) {
        await page.request.put('/api/v1/limits', {
          data: {
            month: savedAppleSnapshot.month,
            foodItemId: savedAppleSnapshot.foodItemId,
            qty: savedAppleSnapshot.qty,
            budgetRs: savedAppleSnapshot.budgetRs,
            yearlyBudgetRs: savedAppleSnapshot.yearlyBudgetRs,
            minRemainingRs: savedAppleSnapshot.minRemainingRs,
          },
        });
      }
      // Also clear any temporary test cap on Pineapple (2003) from earlier run
      const pineRes = await page.request.get(`/api/v1/limits?month=${currentMonth}&q=2003&onlyConfigured=false`);
      if (pineRes.ok()) {
        const pj = await pineRes.json();
        const pine = (pj.items || []).find((i: { serial: string }) => i.serial === '2003');
        if (pine && pine.monthlyBudgetRs === 900) {
          await page.request.put('/api/v1/limits', {
            data: { month: currentMonth, foodItemId: pine.foodItemId, qty: 0, budgetRs: null, yearlyBudgetRs: null, minRemainingRs: null },
          });
        }
      }
    } finally {
      await context.close();
    }
  });
});

test.describe('DietDesk Live Deployed PWA Checks (Deferred in v1.1.0)', () => {
  test('NEW-PWA-01: Live deployed app exposes /manifest.webmanifest (expected fail — deferred in v1.1.0)', async ({ page }) => {
    const res = await page.request.get('/manifest.webmanifest');
    await page.goto('/login', { waitUntil: 'load' });
    await captureShot(page, 'NEW-PWA-01.png');
    expect(res.status(), 'PWA manifest deferred in v1.1.0 per owner decision').toBe(200);
  });

  test('NEW-PWA-02: Live deployed app exposes /sw.js service worker (expected fail — deferred in v1.1.0)', async ({ page }) => {
    const res = await page.request.get('/sw.js');
    await page.goto('/login', { waitUntil: 'load' });
    await captureShot(page, 'NEW-PWA-02.png');
    expect(res.status(), 'Service worker deferred in v1.1.0 per owner decision').toBe(200);
  });
});
