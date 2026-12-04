// Browser tests against the fake Firefly server (test/mock-firefly/server.js).
// Locally you can use an installed Chrome: PW_CHANNEL=chrome npm run test:e2e
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'test/e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1, // tests share the fake server's state
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:4173/mothra/',
    ...devices['Pixel 7'],
    channel: process.env.PW_CHANNEL || undefined,
    timezoneId: 'Asia/Manila',
    locale: 'en-PH',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node test/mock-firefly/server.js',
    url: 'http://localhost:4173/mothra/',
    reuseExistingServer: !process.env.CI,
  },
});
