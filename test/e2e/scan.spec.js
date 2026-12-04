import { test, expect } from '@playwright/test';
import fs from 'fs';
import { connect, img, resetServer, serverLog, watchErrors } from './helpers.js';

test.beforeEach(async ({ request }) => resetServer(request));

test('scans Shopee lists and a payment confirmation into Firefly', async ({ page, request }) => {
  const errors = watchErrors(page);
  await connect(page);
  await page.locator('label.big-btn.primary input[type=file]').setInputFiles([
    img('shopee-order-list-1'), img('shopee-order-list-2'), img('payment-confirmation-bpi'),
  ]);
  await expect(page.getByRole('link', { name: 'Review & save' })).toHaveCount(2, { timeout: 60_000 });
  await expect(page.locator('figcaption').first()).toHaveText('Shopee · Order list');
  await expect(page.locator('.draft').first()).toContainText('Shopee · 4 orders');

  // Shopee: 4 orders (the duplicate across screenshots merged) as splits
  await page.locator('.draft', { hasText: 'Shopee' }).getByRole('link', { name: 'Review & save' }).click();
  await page.getByLabel('Paid from').selectOption('2');
  await page.getByRole('button', { name: 'Save to Firefly' }).click();
  await expect(page.locator('.draft.saved')).toHaveCount(1);

  // Payment: becomes a transfer to the credit card, remembered for next time
  await page.locator('.draft', { hasText: 'BPI payment' }).getByRole('link', { name: 'Review & save' }).click();
  await page.getByRole('button', { name: 'Transfer' }).click();
  await expect(page.getByRole('combobox', { name: /^From/ })).toHaveValue('1');
  await page.getByRole('combobox', { name: /^To/ }).selectOption('2');
  await expect(page.getByLabel('Description')).toHaveValue('Payment to Credit Card');
  await page.getByText('Attach the screenshot').click();
  await page.getByRole('button', { name: 'Save to Firefly' }).click();
  await expect(page.getByText('All saved.')).toBeVisible();

  const log = await serverLog(request);
  const shopee = log.find((x) => x.body?.group_title)?.body;
  expect(shopee.transactions.map((t) => t.amount)).toEqual(['598.00', '2746.00', '352.00', '265.00']);
  const transfer = log.find((x) => x.body?.transactions?.[0]?.type === 'transfer').body.transactions[0];
  expect(transfer).toMatchObject({ source_id: '1', destination_id: '2', amount: '12500.00', external_id: 'bpi:R1000200030004000500' });
  expect(transfer.date).toBe('2026-11-23T17:22:00+08:00');
  expect(log.find((x) => x.path.endsWith('/upload')).bytes).toBeGreaterThan(10_000);

  // Same screenshot again: recognised as a transfer straight away, and flagged as already saved
  await page.getByRole('button', { name: 'Done' }).click();
  await page.goto('./#/scan');
  await page.locator('input[type=file]:not([capture])').setInputFiles([img('payment-confirmation-bpi')]);
  await page.getByRole('link', { name: 'Review & save' }).click({ timeout: 60_000 });
  await expect(page.locator('.seg-btn.on')).toHaveText('Transfer');
  await page.getByRole('button', { name: 'Save to Firefly' }).click();
  await expect(page.locator('dialog')).toContainText('already saved');
  await page.locator('dialog').getByRole('button', { name: 'Cancel' }).click();
  expect(errors).toEqual([]);
});

test('a page can be re-labelled when recognition gets it wrong', async ({ page }) => {
  await connect(page);
  await page.goto('./#/scan');
  await page.locator('input[type=file]:not([capture])').setInputFiles([img('payment-confirmation-bpi')]);
  await expect(page.locator('figcaption')).toHaveText('Bank or e-wallet · Payment confirmation', { timeout: 60_000 });
  await page.getByRole('button', { name: 'Change' }).click();
  await page.getByRole('button', { name: 'Unrecognised screen' }).click();
  await expect(page.locator('figcaption')).toHaveText('Unrecognised screen');
  await expect(page.locator('.draft')).toContainText('Unrecognised screen');
});

test('screenshots shared from the Android gallery open the scan screen', async ({ page }) => {
  await connect(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const b64 = fs.readFileSync(img('payment-confirmation-bpi')).toString('base64');
  await page.evaluate(async (data) => {
    const bin = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bin], 'Screenshot.png', { type: 'image/png' }));
    const f = Object.assign(document.createElement('form'), { method: 'POST', enctype: 'multipart/form-data', action: './share-target' });
    const input = Object.assign(document.createElement('input'), { type: 'file', name: 'images' });
    input.files = dt.files;
    f.append(input);
    document.body.append(f);
    f.submit();
  }, b64);
  await expect(page).toHaveURL(/#\/scan/);
  await expect(page.locator('.draft')).toContainText('BPI payment', { timeout: 60_000 });
});
