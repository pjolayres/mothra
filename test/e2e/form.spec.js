import { test, expect } from '@playwright/test';
import { connect, resetServer, serverLog, watchErrors } from './helpers.js';

test.beforeEach(async ({ request }) => resetServer(request));

const optgroups = (select) => select.evaluate((s) => [...s.querySelectorAll('optgroup')].map((g) => [g.label, [...g.children].map((o) => o.textContent)]));

test('fields are grouped like Firefly; extra meta fields stay folded away', async ({ page }) => {
  const errors = watchErrors(page);
  await connect(page);
  await page.goto('./#/new');
  await expect(page.locator('.group-title')).toHaveText(['Basic transaction information', 'Amount information', 'Meta information', 'Extra information']);
  await expect(page.getByRole('tab', { name: 'Split 1' })).toHaveAttribute('aria-selected', 'true');
  for (const label of ['Category', 'Notes']) await expect(page.getByLabel(label)).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Tags' })).toBeVisible();
  await expect(page.getByLabel('Budget')).toBeHidden();
  await expect(page.getByLabel('Subscription')).toBeHidden();
  await page.locator('summary', { hasText: 'Budget, subscription' }).click();
  await expect(page.getByLabel('Budget')).toBeVisible();
  await expect(page.getByLabel('Subscription')).not.toContainText('Old gym'); // inactive
  // The amount is in Firefly's default currency until an account says otherwise
  await expect(page.locator('.field-cur')).toHaveText('Philippine Peso');
  await page.getByLabel('Paid from').selectOption({ label: 'Dollar Wallet' });
  await expect(page.locator('.field-cur')).toHaveText('US Dollar');
  expect(errors).toEqual([]);
});

test('cross-currency expense to a new payee, with tags picked from a list', async ({ page, request }) => {
  const errors = watchErrors(page);
  await connect(page);
  await page.goto('./#/new');
  await page.getByLabel('Description').fill('Ramen');
  await page.getByLabel('Paid from').selectOption({ label: 'GCash' });

  // "New…" comes first and shows a box for the name
  const paidTo = page.getByLabel('Paid to');
  expect(await paidTo.locator('option:not([hidden])').first().textContent()).toBe('New…');
  await paidTo.selectOption({ label: 'New…' });
  await page.getByLabel('New expense account').fill('Ichiran Shibuya');

  await page.getByLabel('Amount', { exact: true }).fill('1500');
  await expect(page.getByLabel('Foreign amount')).toBeDisabled();
  await expect(page.getByLabel('Foreign currency').locator('option')).toHaveText(['None', 'EUR · Euro', 'JPY · Japanese yen', 'USD · US Dollar']);
  await page.getByLabel('Foreign currency').selectOption('JPY');
  await page.getByLabel('Foreign amount').fill('4000');
  await expect(page.getByText('1 JPY = 0.375 PHP')).toBeVisible();

  // Tags: type to filter, tap to pick, comma or Enter for a new one, × to remove
  const tags = page.getByRole('combobox', { name: 'Tags' });
  const choices = page.getByRole('listbox', { name: 'Tags to choose from' }).getByRole('option');
  await tags.fill('20');
  await expect(choices).toHaveText(['Add “20”', 'Boracay 2024', 'Boracay 2026', 'Europe 2023', 'Japan 2026']);
  await choices.filter({ hasText: 'Japan 2026' }).click();
  await tags.fill('deliv');
  await tags.press('Enter'); // picks the best match
  await tags.fill('ramen,');
  await tags.fill('oops');
  await tags.press('Enter');
  await expect(page.locator('.chip-text')).toHaveText(['Japan 2026', 'delivery', 'ramen', 'oops']);
  await page.getByRole('button', { name: 'Remove tag oops' }).click();
  await expect(page.locator('.chip-text')).toHaveText(['Japan 2026', 'delivery', 'ramen']);

  await page.getByRole('button', { name: 'Save to Firefly' }).click();
  await expect(page.getByRole('heading', { name: 'Quick add' })).toBeVisible();
  const t = (await serverLog(request)).at(-1).body.transactions[0];
  expect(t).toMatchObject({
    amount: '1500.00', currency_code: 'PHP', foreign_amount: '4000.00', foreign_currency_code: 'JPY',
    source_id: '3', destination_name: 'Ichiran Shibuya', tags: ['Japan 2026', 'delivery', 'ramen'],
  });
  expect(t.destination_id).toBeUndefined();
  expect(errors).toEqual([]);
});

test('a template keeps its foreign currency and asks for both amounts', async ({ page, request }) => {
  await connect(page);
  await page.goto('./#/template');
  await page.getByLabel('Template name').fill('Suica top-up');
  await page.getByLabel('Description').fill('Suica top-up');
  await page.getByLabel('Paid from').selectOption({ label: 'Credit Card · credit card' });
  await page.getByLabel('Paid to').selectOption({ label: 'General Expenses' });
  await page.getByLabel('Foreign currency').selectOption('JPY');
  await page.getByRole('button', { name: 'Save template' }).click();

  await page.locator('.tile', { hasText: 'Suica top-up' }).click();
  await expect(page.getByLabel('Paid to')).toHaveValue('8');
  await expect(page.getByLabel('Foreign currency')).toHaveValue('JPY');
  await page.getByRole('button', { name: 'Save to Firefly' }).click();
  await expect(page.getByRole('alert')).toContainText('enter the amount in JPY');
  await page.getByLabel('Amount', { exact: true }).fill('1900');
  await page.getByLabel('Foreign amount').fill('5000');
  await page.getByRole('button', { name: 'Save to Firefly' }).click();
  await expect(page.getByRole('heading', { name: 'Quick add' })).toBeVisible();
  expect((await serverLog(request)).at(-1).body.transactions[0]).toMatchObject({ amount: '1900.00', foreign_amount: '5000.00', foreign_currency_code: 'JPY', destination_id: '8', source_id: '2' });
});

test('favorite accounts are listed first, and none is picked for you', async ({ page }) => {
  await connect(page);
  await page.goto('./#/new');
  expect((await optgroups(page.getByLabel('Paid to'))).map((g) => g[0])).toEqual(['Expense accounts', 'Liabilities']);

  await page.goto('./#/settings');
  await page.getByLabel('Add a favorite: expense accounts').selectOption({ label: 'General Expenses' });
  await page.getByLabel('Add a favorite: asset accounts').selectOption({ label: 'Credit Card' });
  await page.getByLabel('Add a favorite: asset accounts').selectOption({ label: 'GCash' });
  await expect(page.locator('#favorites .fav-name')).toHaveText(['Credit Card', 'GCash', 'General Expenses']);

  await page.goto('./#/new');
  expect(await optgroups(page.getByLabel('Paid to'))).toEqual([
    ['Favorites', ['General Expenses']], ['Expense accounts', ['Shopee', 'Starbucks']], ['Liabilities', ['Car loan']],
  ]);
  expect((await optgroups(page.getByLabel('Paid from')))[0]).toEqual(['Favorites', ['Credit Card · credit card', 'GCash']]);
  await expect(page.getByLabel('Paid from')).toHaveValue('');
  await expect(page.getByLabel('Paid to')).toHaveValue('');

  await page.goto('./#/settings');
  await page.getByRole('button', { name: 'Remove Credit Card from favorites' }).click();
  await expect(page.locator('#favorites .fav-name')).toHaveText(['GCash', 'General Expenses']);
});

test('splits are tabs, and saving shows the split that needs fixing', async ({ page, request }) => {
  await connect(page);
  await page.goto('./#/new');
  await page.getByLabel('Paid from').selectOption({ label: 'GCash' });
  await page.getByLabel('Description', { exact: true }).fill('Rice');
  await page.getByLabel('Amount', { exact: true }).fill('250');
  await page.getByRole('button', { name: 'Add split' }).click();
  await expect(page.getByRole('tab', { name: 'Split 2' })).toHaveAttribute('aria-selected', 'true');
  await page.getByLabel('Description', { exact: true }).fill('Eggs');
  await page.getByRole('tab', { name: 'Split 1' }).click();
  await expect(page.getByLabel('Description', { exact: true })).toHaveValue('Rice');
  await expect(page.getByText('“Paid from” and the date apply to every split.')).toBeVisible();

  await page.getByRole('button', { name: 'Save to Firefly' }).click();
  await expect(page.getByRole('tab', { name: 'Split 2' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('alert')).toContainText('Split 2: enter an amount above zero.');
  await page.getByLabel('Amount', { exact: true }).fill('120');
  await expect(page.locator('.split-total')).toHaveText('Total: ₱370.00');
  await page.getByLabel('Description of the split transaction').fill('Market');
  await page.getByRole('button', { name: 'Save to Firefly' }).click();
  await expect(page.getByRole('heading', { name: 'Quick add' })).toBeVisible();
  const body = (await serverLog(request)).at(-1).body;
  expect(body.group_title).toBe('Market');
  expect(body.transactions.map((t) => [t.description, t.amount, t.source_id])).toEqual([['Rice', '250.00', '3'], ['Eggs', '120.00', '3']]);
});

test('a transfer into an account in another currency takes the amount that arrives', async ({ page, request }) => {
  await connect(page);
  await page.goto('./#/new');
  await page.getByRole('button', { name: 'Transfer' }).click();
  await page.getByLabel('Description').fill('Dollars for the trip');
  await page.getByRole('combobox', { name: /^From/ }).selectOption({ label: 'My Savings' });
  await page.getByRole('combobox', { name: /^To/ }).selectOption({ label: 'Dollar Wallet' });
  await expect(page.getByLabel('Foreign currency')).toHaveValue('USD');
  await page.getByLabel('Amount', { exact: true }).fill('5810');
  await page.getByLabel('Foreign amount').fill('100');
  await page.locator('summary', { hasText: 'Piggy bank' }).click();
  await page.getByLabel('Piggy bank').selectOption('New phone');
  await page.getByRole('button', { name: 'Save to Firefly' }).click();
  await expect(page.getByRole('heading', { name: 'Quick add' })).toBeVisible();
  expect((await serverLog(request)).at(-1).body.transactions[0]).toMatchObject({
    type: 'transfer', source_id: '1', destination_id: '9', amount: '5810.00', foreign_amount: '100.00', foreign_currency_code: 'USD', piggy_bank_id: '1',
  });
});
