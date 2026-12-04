import { test, expect } from '@playwright/test';
import fs from 'fs';
import { API, TOKEN, connect, resetServer } from './helpers.js';

test.beforeEach(async ({ request }) => resetServer(request));

test('backup holds everything except the token, and restores on a fresh phone', async ({ page, browser }, testInfo) => {
  await connect(page);
  await page.goto('./#/template');
  await page.getByLabel('Template name').fill('Rent');
  await page.getByLabel('Amount', { exact: true }).fill('15000');
  await page.getByLabel('Paid from').selectOption({ label: 'My Savings' });
  await page.getByLabel('Description').fill('Monthly rent');
  await page.getByLabel('Foreign currency').selectOption('USD');
  await page.getByLabel('Foreign amount').fill('260');
  await page.getByRole('button', { name: 'Save template' }).click();
  await expect(page.locator('.tile', { hasText: 'Rent' })).toBeVisible(); // saved and back home

  await page.goto('./#/settings');
  await page.getByLabel('Add a favorite: asset accounts').selectOption({ label: 'GCash' });
  await expect(page.locator('#favorites .fav-name')).toHaveText(['GCash']);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export' }).click();
  const file = testInfo.outputPath('backup.json');
  await (await download).saveAs(file);
  const text = fs.readFileSync(file, 'utf8');
  expect(text).not.toContain(TOKEN);
  expect(text).not.toContain('secure:');
  const data = JSON.parse(text);
  expect(data.app).toBe('mothra');
  expect(data.templates.map((t) => t.name)).toEqual(['Rent']);
  expect(data.kv.ref.accounts.length).toBeGreaterThan(3);
  expect(data.kv.ref.currencies.map((c) => c.code)).toContain('JPY');
  expect(data.kv.ref.defaultCurrency).toBe('PHP');
  expect(data.kv.settings.favoriteAccounts).toEqual(['3']);
  expect(data.templates[0].model.splits[0]).toMatchObject({ foreignCurrency: 'USD', foreignAmount: '260' });
  expect(data.kv.conn).toEqual({ base: API, version: '6.4.0', email: 'you@example.com' });

  // A brand-new phone: restore first, then only the token is needed
  const fresh = await browser.newContext({ baseURL: testInfo.project.use.baseURL, viewport: { width: 412, height: 839 }, isMobile: true, hasTouch: true });
  const p2 = await fresh.newPage();
  await p2.goto('./');
  await expect(p2.getByRole('heading', { name: 'Connect to Firefly III' })).toBeVisible();
  await p2.getByText('Moving from another phone?').click();
  await p2.locator('input[type=file][accept*=json]').setInputFiles(file);
  await expect(p2.locator('.toast')).toContainText('Restored 1 template');
  await expect(p2.getByLabel('Firefly III address')).toHaveValue(API);
  await p2.getByLabel('Personal Access Token').fill(TOKEN);
  await p2.getByRole('button', { name: 'Connect' }).click();
  await expect(p2.locator('.tile', { hasText: 'Rent' })).toBeVisible();
  await p2.locator('.tile', { hasText: 'Rent' }).click();
  await expect(p2.getByLabel('Foreign amount')).toHaveValue('260');
  expect(await p2.getByLabel('Paid from').evaluate((s) => s.querySelector('optgroup').label + ': ' + s.querySelector('optgroup option').textContent)).toBe('Favorites: GCash');
  await fresh.close();
});
