import { defineConfig, devices } from '@playwright/test';

const LIVE_READONLY_URL = process.env.LIVE_URL || 'https://newest-meal-final-fyp.vercel.app';
const MUTATING_TARGET_URL = process.env.E2E_PREVIEW_URL || process.env.BASE_URL || 'http://localhost:3000';

export default defineConfig({
  testDir: './specs',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: {
    timeout: 20_000,
  },
  reporter: [
    ['list'],
    ['json', { outputFile: '../../test-runs/C3/playwright-results.json' }],
  ],
  use: {
    viewport: { width: 1280, height: 800 },
    screenshot: 'on',
    video: {
      mode: 'on',
      size: { width: 1280, height: 720 },
    },
    trace: 'off',
  },
  projects: [
    {
      // Read-only failing-evidence checks safe to run against the live site
      name: 'readonly-live',
      testMatch: /failure-evidence\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        baseURL: LIVE_READONLY_URL,
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      // End-to-end tests that write data (e.g. Apple limits) run ONLY on local or preview deployments
      name: 'chromium-desktop',
      testIgnore: /failure-evidence\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        baseURL: MUTATING_TARGET_URL,
        viewport: { width: 1280, height: 800 },
      },
    },
  ],
});
