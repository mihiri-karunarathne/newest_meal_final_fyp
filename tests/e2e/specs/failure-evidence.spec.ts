import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { annotateFailure, showStepCaption } from '../helpers/evidence';

const SCREENSHOT_DIR = path.resolve(
  __dirname,
  '../../../results-panel/public/e2e-evidence/screenshots',
);
const VIDEO_DIR = path.resolve(
  __dirname,
  '../../../results-panel/public/e2e-evidence/videos',
);

test.use({
  launchOptions: { slowMo: 400 },
  video: { mode: 'on', size: { width: 1280, height: 720 } },
});

async function saveRecordingCopy(video: ReturnType<typeof test.info> extends never ? never : import('@playwright/test').Video | null, targetName: string) {
  if (!video) return;
  fs.mkdirSync(VIDEO_DIR, { recursive: true });
  const srcPath = await video.path();
  if (srcPath && fs.existsSync(srcPath)) {
    fs.copyFileSync(srcPath, path.join(VIDEO_DIR, targetName));
  }
}

test.describe('Failing Evidence Capture (Defect-Showing Overlays & Captions)', () => {
  test('NEW-PWA-01: Capture annotated 404 evidence on /manifest.webmanifest', async ({ page, context }) => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    let status = 0;

    await test.step('Opening the install file for the app (/manifest.webmanifest)', async () => {
      const resp = await page.goto('/manifest.webmanifest', { waitUntil: 'domcontentloaded' });
      status = resp?.status() ?? 0;
      await showStepCaption(page, 'Opening the install file for the app (/manifest.webmanifest)');
      await page.waitForTimeout(2500);
    });

    await test.step('Checking whether the install file exists on the live site', async () => {
      await showStepCaption(page, `Server replied HTTP ${status} (page not found) — install file is missing`);
      await page.waitForTimeout(2000);
    });

    await test.step('Highlighting the missing install file and holding the failure screen', async () => {
      await annotateFailure(page, {
        id: 'NEW-PWA-01',
        title: 'App install file missing (deferred in v1.1.0)',
        expected: 'The app provides an install file (/manifest.webmanifest) so staff can add DietDesk to a phone or tablet home screen.',
        actual: `The server returned HTTP ${status} ("This page could not be found"), so the install option is not yet available.`,
        cycle: 'C3',
        commit: '3a4f5a4',
      });
      await showStepCaption(page, 'Defect visible: /manifest.webmanifest returns 404 Not Found (DEF-005, deferred)');
      await page.waitForTimeout(3500);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'NEW-PWA-01.png'), fullPage: true });
    });

    const video = page.video();
    await context.close();
    await saveRecordingCopy(video, 'NEW-PWA-01.webm');

    expect(status, 'PWA manifest deferred in v1.1.0 per owner decision').toBe(200);
  });

  test('NEW-PWA-02: Capture annotated 404 evidence on /sw.js', async ({ page, context }) => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    let status = 0;

    await test.step('Opening the offline helper file for the app (/sw.js)', async () => {
      const resp = await page.goto('/sw.js', { waitUntil: 'domcontentloaded' });
      status = resp?.status() ?? 0;
      await showStepCaption(page, 'Opening the offline helper file for the app (/sw.js)');
      await page.waitForTimeout(2500);
    });

    await test.step('Checking whether offline support is active on the live site', async () => {
      await showStepCaption(page, `Server replied HTTP ${status} (page not found) — offline helper is missing`);
      await page.waitForTimeout(2000);
    });

    await test.step('Highlighting the missing offline file and holding the failure screen', async () => {
      await annotateFailure(page, {
        id: 'NEW-PWA-02',
        title: 'Offline service worker missing (deferred in v1.1.0)',
        expected: 'The app provides a service worker (/sw.js) to show a clean offline notice if the hospital network drops.',
        actual: `The server returned HTTP ${status} ("This page could not be found"), so offline fallback is not yet built.`,
        cycle: 'C3',
        commit: '3a4f5a4',
      });
      await showStepCaption(page, 'Defect visible: /sw.js returns 404 Not Found (DEF-005, deferred)');
      await page.waitForTimeout(3500);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'NEW-PWA-02.png'), fullPage: true });
    });

    const video = page.video();
    await context.close();
    await saveRecordingCopy(video, 'NEW-PWA-02.webm');

    expect(status, 'Service worker deferred in v1.1.0 per owner decision').toBe(200);
  });
});
