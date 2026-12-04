import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { API, connect, resetServer } from './helpers.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');

test.beforeEach(async ({ request }) => resetServer(request));
test.afterEach(async ({ request }) => resetServer(request));

test('a changed file on the site becomes an Update, applied all at once', async ({ page, request }) => {
  await connect(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.goto('./#/settings');
  await expect(page.getByText(/^Mothra 1\./)).toBeVisible();

  // "Deploy" a new version.js, as a push to main would.
  const current = fs.readFileSync(path.join(ROOT, 'docs/js/version.js'), 'utf8');
  await request.post(`${API}/__override?path=js/version.js`, { data: current.replace(/VERSION = '[^']+'/, "VERSION = '9.9.9'") });

  // Until the switch, the app keeps running the cached copy...
  await page.reload();
  await expect(page.getByText(/^Mothra 1\./)).toBeVisible();
  // ...while the service worker downloads the new one and offers it.
  await expect(page.locator('.toast')).toContainText('A new version of Mothra is ready', { timeout: 20_000 });
  await page.getByRole('button', { name: 'Update' }).click();
  await expect(page.getByText(/^Mothra 9\.9\.9/)).toBeVisible();

  // Still the new version on the next launch, and still works offline.
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.getByText(/^Mothra 9\.9\.9/)).toBeVisible();
  await page.context().setOffline(false);
});

test('an update that was never tapped is applied on the next launch', async ({ page, request }) => {
  await connect(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const current = fs.readFileSync(path.join(ROOT, 'docs/js/version.js'), 'utf8');
  await request.post(`${API}/__override?path=js/version.js`, { data: current.replace(/VERSION = '[^']+'/, "VERSION = '8.8.8'") });
  await page.reload();
  await expect(page.locator('.toast')).toContainText('A new version of Mothra is ready', { timeout: 20_000 });
  await page.goto('./#/settings');
  await page.reload(); // a fresh launch
  await expect(page.getByText(/^Mothra 8\.8\.8/)).toBeVisible();
});
