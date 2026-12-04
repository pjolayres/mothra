import { test, expect } from '@playwright/test';
import { API, TOKEN, connect, resetServer, serverLog, watchErrors } from './helpers.js';

test.beforeEach(async ({ request }) => resetServer(request));

test('connects to Firefly on another origin and keeps the token encrypted', async ({ page }) => {
  const errors = watchErrors(page);
  await connect(page);

  const stored = await page.evaluate(async () => {
    const db = await new Promise((r) => { const q = indexedDB.open('mothra'); q.onsuccess = () => r(q.result); });
    const all = await new Promise((r) => { const q = db.transaction('kv').objectStore('kv').getAll(); q.onsuccess = () => r(q.result); });
    const key = await new Promise((r) => { const q = db.transaction('kv').objectStore('kv').get('secure:key'); q.onsuccess = () => r(q.result); });
    let exported = 'no';
    try { await crypto.subtle.exportKey('raw', key); exported = 'yes'; } catch { /* expected */ }
    const text = JSON.stringify(all, (k, v) => (v instanceof Uint8Array ? Array.from(v) : v));
    return { isKey: key instanceof CryptoKey, extractable: key.extractable, exported, text };
  });
  expect(stored.isKey).toBe(true);
  expect(stored.extractable).toBe(false);
  expect(stored.exported).toBe('no');
  expect(stored.text).not.toContain(TOKEN);

  // Still connected after a reload (token decrypted on this device)
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Quick add' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('templates: one-tap save with undo, and a template that asks for the amount', async ({ page, request }) => {
  await connect(page);
  await page.getByRole('link', { name: 'Create your first template' }).click();
  await page.getByLabel('Icon').fill('☕');
  await page.getByLabel('Template name').fill('Coffee');
  await page.getByLabel('Amount', { exact: true }).fill('150');
  await page.getByLabel('Paid from').selectOption({ label: 'My Savings' });
  await page.getByLabel('Description').fill('Coffee');
  await page.getByLabel('Paid to').selectOption({ label: 'Starbucks' });
  await page.getByLabel('Category').fill('Food');
  await page.getByText('One-tap save').click();
  await page.getByRole('button', { name: 'Save template' }).click();

  await page.locator('.tile', { hasText: 'Coffee' }).click();
  await expect(page.locator('.toast')).toContainText('Saved ☕ Coffee');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.toast')).toContainText('Undone');

  let log = await serverLog(request);
  expect(log[0].body.transactions[0]).toMatchObject({ amount: '150.00', source_id: '1', destination_id: '5', category_name: 'Food' });
  expect(log[1].method).toBe('DELETE');

  // Template without an amount opens a form; the amount field does maths
  await page.goto('./#/template');
  await page.getByLabel('Template name').fill('Commute');
  await page.getByLabel('Paid from').selectOption({ label: 'GCash' });
  await page.getByLabel('Description').fill('Jeepney fare');
  await page.getByRole('button', { name: 'Save template' }).click();
  await page.locator('.tile', { hasText: 'Commute' }).click();
  const amount = page.locator('input.amount');
  await amount.fill('13*2');
  await expect(page.getByText('= ₱26.00')).toBeVisible();
  await amount.blur();
  await expect(amount).toHaveValue('26');
  await page.getByRole('button', { name: 'Save to Firefly' }).click();
  await expect(page.getByRole('heading', { name: 'Quick add' })).toBeVisible();
  log = await serverLog(request);
  expect(log.at(-1).body.transactions[0]).toMatchObject({ amount: '26.00', source_id: '3', description: 'Jeepney fare' });
});

test('works offline: queues, starts from cache, and sends when back online', async ({ page, context, request }) => {
  await connect(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.goto('./#/new');
  await context.setOffline(true);
  await page.getByLabel('Amount', { exact: true }).fill('99');
  await page.getByLabel('Description').fill('Offline test');
  await page.getByLabel('Paid from').selectOption({ label: 'GCash' });
  await page.locator('button[type=submit]').click();
  await expect(page.getByText(/waiting to be sent/)).toBeVisible();

  await page.reload(); // served by the service worker
  await expect(page.getByRole('heading', { name: 'Quick add' })).toBeVisible();

  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('.toast')).toContainText('Sent 1 waiting');
  const log = await serverLog(request);
  expect(log.some((x) => x.body?.transactions?.[0]?.description === 'Offline test')).toBe(true);
});
