// Captures every Mothra screen and state against the fake Firefly server, for
// design handovers and before/after comparisons. All data is fake.
//
//   npm run screens            → design/handover/screens/*.png
//
// Starts the fake server (test/mock-firefly/server.js) unless one is already
// running. The app is pointed at https://firefly.example.com, which this script
// routes to the fake API, so the screenshots show a realistic address.

import { chromium } from 'playwright';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const OUT = path.join(ROOT, 'design/handover/screens');
const APP = 'http://localhost:4173/mothra/';
const API = 'http://localhost:4174';
const FIREFLY = 'https://firefly.example.com';
const TOKEN = 'test-token';
const IMG = (n) => path.join(ROOT, 'test/fixtures/images', `${n}.png`);
const only = process.argv[2] ? new RegExp(process.argv[2]) : null;

// ------------------------------------------------------------------ server

async function up() {
  try { return (await fetch(APP)).ok; } catch { return false; }
}

async function startServer() {
  if (await up()) return null;
  const child = spawn(process.execPath, [path.join(ROOT, 'test/mock-firefly/server.js')], { stdio: 'ignore' });
  for (let i = 0; i < 50 && !(await up()); i++) await new Promise((r) => setTimeout(r, 100));
  return child;
}

async function api(p, { method = 'GET', body } = {}) {
  const r = await fetch(`${API}/api/v1${p}`, {
    method, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${await r.text()}`);
  return r.json();
}

// ------------------------------------------------------------------- data

const day = (d, hm) => `2026-${d}T${hm}:00+08:00`;
const tx = (t) => ({ error_if_duplicate_hash: false, apply_rules: true, group_title: null, ...t });

// Oldest first: the fake server lists the newest first.
const TRANSACTIONS = [
  tx({ transactions: [{ type: 'deposit', date: day('11-28', '09:00'), amount: '45000.00', description: 'Salary', source_id: '6', destination_id: '1', category_name: 'Salary' }] }),
  tx({ transactions: [{ type: 'withdrawal', date: day('11-29', '18:40'), amount: '2384.50', description: 'Groceries', source_id: '1', destination_name: 'Neighborhood Market', category_name: 'Food', budget_name: 'Groceries' }] }),
  tx({ transactions: [{ type: 'transfer', date: day('11-30', '10:15'), amount: '12500.00', description: 'Payment to Credit Card', source_id: '1', destination_id: '2' }] }),
  tx({
    group_title: 'Shopee (4 orders)',
    transactions: [
      ['Bamboo Cutting Board Set 3pcs Kitchen…', '598.00'], ['USB-C Fast Charger 65W GaN Dual Port… ×2 + 1 more', '2746.00'],
      ['Fresh Mint Toothpaste 150g ×4', '352.00'], ['Glass Food Containers 5pcs', '265.00'],
    ].map(([description, amount]) => ({ type: 'withdrawal', date: day('12-01', '21:05'), amount, description, source_id: '2', destination_id: '4', category_name: 'Shopping', tags: ['shopee'] })),
  }),
  tx({ transactions: [{ type: 'withdrawal', date: day('12-02', '08:00'), amount: '549.00', description: 'Netflix', source_id: '2', destination_name: 'Netflix', category_name: 'Subscriptions' }] }),
  tx({ transactions: [{ type: 'withdrawal', date: day('12-02', '19:30'), amount: '120.00', description: 'Hotel deposit', source_id: '9', destination_name: 'Seaside Inn', tags: ['Japan 2026'] }] }),
  tx({ transactions: [{ type: 'withdrawal', date: day('12-03', '07:45'), amount: '13.00', description: 'Jeepney fare', source_id: '3', destination_name: 'Jeepney', category_name: 'Transport' }] }),
  tx({ transactions: [{ type: 'withdrawal', date: day('12-04', '08:20'), amount: '180.00', description: 'Coffee', source_id: '3', destination_id: '5', category_name: 'Food' }] }),
  tx({ transactions: [{ type: 'withdrawal', date: day('12-04', '12:35'), amount: '295.00', description: 'Lunch', source_id: '3', destination_name: 'Carinderia', category_name: 'Food' }] }),
];

const split = (s) => ({ description: '', amount: '', foreignAmount: '', foreignCurrency: '', counterparty: '', category: '', budget: '', bill: '', piggyBank: '', tags: '', notes: '', ...s });
const model = (m, s) => ({ type: 'withdrawal', date: '', title: '', accountId: '3', account2Id: '', externalId: '', meta: null, ...m, splits: [split(s)] });
const TEMPLATES = [
  { id: 'tpl-coffee', name: 'Coffee', emoji: '☕', oneTap: true, model: model({}, { description: 'Coffee', amount: '180', counterparty: 'Starbucks', category: 'Food' }) },
  { id: 'tpl-jeep', name: 'Jeepney', emoji: '🚌', oneTap: true, model: model({}, { description: 'Jeepney fare', amount: '13', counterparty: 'Jeepney', category: 'Transport' }) },
  { id: 'tpl-lunch', name: 'Lunch', emoji: '🍜', oneTap: false, model: model({}, { description: 'Lunch', counterparty: 'Carinderia', category: 'Food' }) },
  { id: 'tpl-cc', name: 'Credit card payment', emoji: '💳', oneTap: false, model: model({ type: 'transfer', accountId: '1', account2Id: '2' }, { description: 'Payment to Credit Card' }) },
  { id: 'tpl-rent', name: 'Rent', emoji: '🏠', oneTap: false, model: model({ accountId: '1' }, { description: 'Rent', amount: '18000', counterparty: 'Landlord', category: 'Housing' }) },
  { id: 'tpl-netflix', name: 'Netflix', emoji: '📺', oneTap: true, model: model({ accountId: '2' }, { description: 'Netflix', amount: '549', counterparty: 'Netflix', category: 'Subscriptions', bill: 'Netflix' }) },
].map((t, i) => ({ ...t, order: i }));

const ALIASES = [
  { id: 'al-1', pattern: 'ACME ELECTRONICS PH', account: 'Shopee', category: 'Shopping', budget: '', tags: 'gadgets', description: '' },
  { id: 'al-2', pattern: 'CITY WATER DISTRICT', account: 'Water bill', category: 'Utilities', budget: '', tags: '', description: 'Water bill' },
];

const SETTINGS = {
  defaultAccountId: '3', applyRules: true, dupCheck: true, attachScreenshots: false,
  favoriteAccounts: ['3', '2', '5'],
  shops: { shopee: { accountId: '2', payee: 'app', category: 'Shopping', tags: 'shopee' } },
};

const FAILED = {
  id: 'out-failed', createdAt: Date.parse('2026-12-04T09:12:00+08:00'), attachments: [], lastError: 'The destination account name is too long.',
  summary: 'Dinner with friends · ₱1,250.00',
  payload: { error_if_duplicate_hash: true, apply_rules: true, group_title: null, transactions: [{ type: 'withdrawal', date: '2026-12-03T20:10:00+08:00', amount: '1250.00', description: 'Dinner with friends', source_id: '2', destination_name: 'Grill House', category_name: 'Food', order: 0 }] },
};

// ------------------------------------------------------------------ helpers

let offline = false;
let count = 0;

// full: the whole page, as on a phone tall enough to show it all (a plain
// fullPage screenshot would leave the sticky header and Save bar mid-page).
async function shot(page, name, { full = false, dark = false } = {}) {
  if (only && !only.test(name)) return;
  const size = page.viewportSize();
  const take = async (file) => {
    if (full) {
      await page.evaluate(() => window.scrollTo(0, 0));
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.setViewportSize({ width: size.width, height: Math.max(size.height, height) });
      await page.waitForTimeout(150);
    }
    await page.screenshot({ path: path.join(OUT, `${file}.png`), animations: 'disabled' });
    if (full) await page.setViewportSize(size);
    count++;
    console.log(`  ${file}${full ? ' (full page)' : ''}`);
  };
  await page.waitForTimeout(350);
  await take(name);
  if (dark) {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(150);
    await take(`${name}--dark`);
    await page.emulateMedia({ colorScheme: 'light' });
  }
}

async function nav(page, hash) {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await page.waitForTimeout(300);
}

async function setOffline(context, value) {
  offline = value;
  await context.setOffline(value);
}

async function seed(page, data) {
  await page.evaluate(async ({ templates, aliases, settings, outbox }) => {
    const db = await import(new URL('js/db.js', location.href).href);
    for (const t of templates) await db.templates.put(t);
    await db.kv.set('aliases', aliases);
    await db.kv.set('settings', settings);
    for (const o of outbox || []) await db.outbox.put(o);
  }, data);
}

async function scan(page, images) {
  await nav(page, '#/scan');
  const startOver = page.getByRole('button', { name: 'Start over' });
  if (await startOver.count()) { await startOver.click(); await page.waitForTimeout(200); }
  await page.locator('input[type=file]:not([capture])').setInputFiles(images.map(IMG));
}

async function closeDialog(page, name = 'Cancel') {
  await page.locator('dialog[open]').getByRole('button', { name, exact: true }).last().click();
  await page.waitForTimeout(200);
}

// -------------------------------------------------------------------- run

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const server = await startServer();
  await fetch(`${API}/__reset`);

  // PW_EXECUTABLE: a Chromium other than the one this Playwright version downloads.
  const browser = await chromium.launch(process.env.PW_EXECUTABLE ? { executablePath: process.env.PW_EXECUTABLE } : {});
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    locale: 'en-PH', timezoneId: 'Asia/Manila', colorScheme: 'light',
  });
  // Show a realistic Firefly address, served by the fake API.
  await context.route(`${FIREFLY}/**`, async (route) => {
    if (offline) return route.abort('internetdisconnected');
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept' } });
    const response = await route.fetch({ url: req.url().replace(FIREFLY, API) });
    return route.fulfill({ response });
  });
  await context.route('https://firefly.example.net/**', (route) => route.abort('namenotresolved'));
  // A fixed "now" (timers keep running) so dates read the same on every run.
  await context.clock.setFixedTime(new Date('2026-12-04T18:45:00+08:00'));
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error('pageerror:', e.message));

  // ---------------------------------------------------------- 1. connect
  console.log('Connect');
  await page.goto(APP);
  await page.getByLabel('Firefly III address').waitFor();
  await shot(page, '01-connect', { full: true, dark: true });

  await page.getByLabel('Firefly III address').fill('https://firefly.example.net');
  await page.getByLabel('Personal Access Token').fill(TOKEN);
  await page.getByRole('button', { name: 'Connect' }).click();
  await page.locator('.notice.error').waitFor();
  await page.locator('.notice.error').scrollIntoViewIfNeeded();
  await shot(page, '02-connect-error');

  await page.getByText('Moving from another phone?').click();
  await shot(page, '03-connect-moving-phones', { full: true });

  await page.getByLabel('Firefly III address').fill(FIREFLY);
  await page.getByLabel('Personal Access Token').fill(TOKEN);
  await page.getByRole('button', { name: 'Connect' }).click();
  await page.getByRole('heading', { name: 'Quick add' }).waitFor();
  await shot(page, '04-home-empty', { full: true });

  // ------------------------------------------------------------ 2. home
  console.log('Home');
  for (const t of TRANSACTIONS) await api('/transactions', { method: 'POST', body: t });
  await seed(page, { templates: TEMPLATES, aliases: ALIASES, settings: SETTINGS });
  await page.reload();
  await page.locator('.tile').first().waitFor();
  await page.locator('.li-title', { hasText: 'Lunch' }).waitFor();
  await shot(page, '05-home', { dark: true });
  await shot(page, '05-home-full', { full: true });

  await page.getByRole('button', { name: 'Options for Coffee' }).click();
  await shot(page, '06-home-template-menu', { dark: true });
  await closeDialog(page);

  await page.locator('.list-item', { hasText: 'Shopee (4 orders)' }).click();
  await shot(page, '07-home-recent-menu');
  await closeDialog(page);

  await page.locator('.tile', { hasText: 'Coffee' }).click();
  await page.locator('.toast.show').waitFor();
  await shot(page, '08-home-one-tap-saved-toast');
  await page.waitForTimeout(6500);

  // A wider screen: the app is a centred phone column.
  await page.setViewportSize({ width: 1024, height: 768 });
  await shot(page, '09-home-wide-screen');
  await page.setViewportSize({ width: 390, height: 844 });

  // ------------------------------------------------- 3. new transaction
  console.log('New transaction');
  await nav(page, '#/new');
  await page.getByLabel('Description').waitFor();
  await shot(page, '10-new-expense-empty', { full: true, dark: true });

  // Picking a description used before fills the payee, category and budget.
  await page.getByLabel('Description').fill('Groceries');
  await page.getByLabel('Description').blur();
  await page.locator('input.amount').fill('1,299.75 + 84.50');
  await page.locator('.tags-in').evaluate((el) => window.scrollTo(0, el.closest('.card').getBoundingClientRect().top + window.scrollY - 66));
  await page.locator('.tags-text').click();
  await page.locator('.tags-text').pressSequentially('Bo');
  await page.locator('.tag-list:not([hidden])').waitFor();
  await shot(page, '11-new-expense-filled-tag-picker', { dark: true });
  await page.locator('.tag-opt', { hasText: 'Boracay 2026' }).click();
  await page.locator('.tags-text').pressSequentially('weekly,');
  await page.getByLabel('Notes').click();
  await page.locator('details.more > summary').click();
  await shot(page, '12-new-expense-filled', { full: true });

  await nav(page, '#/');
  await nav(page, '#/new');
  await page.getByLabel('Paid to').selectOption('__new__');
  await page.locator('.payee-new').fill('Ichiran Ramen');
  await page.getByLabel('Description').fill('Ramen in Tokyo');
  await page.locator('input.amount').fill('1250');
  await page.getByLabel('Foreign currency').selectOption('JPY');
  await page.getByLabel('Foreign amount').fill('3300');
  await page.locator('.payee-new').scrollIntoViewIfNeeded();
  await shot(page, '13-new-expense-new-payee-foreign-currency', { full: true });

  await nav(page, '#/');
  await nav(page, '#/new');
  await page.getByRole('button', { name: 'Income' }).click();
  await shot(page, '14-new-income', { full: true });

  await page.getByRole('button', { name: 'Transfer' }).click();
  await page.getByRole('combobox', { name: /^To/ }).selectOption('2');
  await page.getByLabel('Description').fill('Pay off credit card');
  await page.locator('input.amount').fill('5000');
  await page.locator('details.more > summary').click();
  await shot(page, '15-new-transfer', { full: true });

  await nav(page, '#/');
  await nav(page, '#/new');
  await page.getByLabel('Description').fill('Office supplies');
  await page.locator('input.amount').fill('450');
  await page.getByRole('button', { name: 'Add split' }).click();
  await page.getByLabel('Description', { exact: true }).fill('Printer ink');
  await page.locator('input.amount').fill('1200');
  await page.getByRole('button', { name: 'Add split' }).click();
  await page.getByLabel('Description', { exact: true }).fill('Snacks');
  await shot(page, '16-new-splits', { full: true, dark: true });
  await page.getByRole('button', { name: /^Save to Firefly/ }).click();
  await page.locator('.notice.error').waitFor();
  await shot(page, '17-new-splits-validation-errors', { full: true });

  // ------------------------------------------- 4. repeat / make template
  console.log('Repeat & templates');
  await nav(page, '#/');
  await page.locator('.list-item', { hasText: 'Shopee (4 orders)' }).click();
  await page.getByRole('button', { name: /^Repeat/ }).click();
  await page.getByLabel('Description', { exact: true }).waitFor();
  await shot(page, '18-repeat-transaction', { full: true });

  await nav(page, '#/');
  await page.locator('.list-item', { hasText: 'Hotel deposit' }).click();
  await page.getByRole('button', { name: 'Make template' }).click();
  await page.getByLabel('Template name').waitFor();
  await shot(page, '19-template-from-recent', { full: true });

  await nav(page, '#/templates');
  await page.locator('.tpl-row').first().waitFor();
  await shot(page, '20-templates-manage', { full: true, dark: true });

  await nav(page, '#/template');
  await page.getByLabel('Template name').waitFor();
  await shot(page, '21-template-new', { full: true });

  await nav(page, '#/template?id=tpl-coffee');
  await page.getByLabel('Template name').waitFor();
  await shot(page, '22-template-edit', { full: true });

  await nav(page, '#/new?t=tpl-lunch');
  await page.getByLabel('Description').waitFor();
  await shot(page, '23-template-used-asks-amount', { full: true });

  // ------------------------------------------------------------ 5. scan
  console.log('Scan (OCR runs in the browser; this takes a while)');
  await nav(page, '#/scan');
  await page.getByText('What can it read?').waitFor();
  await shot(page, '24-scan-start', { full: true, dark: true });

  await scan(page, ['shopee-order-list-1', 'shopee-order-list-2', 'payment-confirmation-bpi']);
  await page.waitForTimeout(1800);
  await shot(page, '25-scan-reading');
  await page.getByRole('link', { name: 'Review & save' }).nth(1).waitFor({ timeout: 180_000 });
  await shot(page, '26-scan-results', { dark: true });
  await shot(page, '26-scan-results-full', { full: true });

  await page.getByRole('button', { name: 'Change' }).last().click();
  await shot(page, '27-scan-change-recognition');
  await closeDialog(page);

  await page.getByText('Show the recognised text').click();
  await page.locator('pre.ocr-text').first().scrollIntoViewIfNeeded();
  await shot(page, '28-scan-recognised-text');
  await page.getByText('Show the recognised text').click();

  await page.locator('.draft', { hasText: 'Shopee' }).getByRole('link', { name: 'Review & save' }).click();
  await page.locator('.split-tab').first().waitFor();
  await shot(page, '29-scan-review-shopee', { dark: true });
  await shot(page, '29-scan-review-shopee-full', { full: true });

  await nav(page, '#/scan');
  await page.locator('.draft', { hasText: 'BPI' }).getByRole('link', { name: 'Review & save' }).click();
  await page.getByLabel('Description').waitFor();
  await shot(page, '30-scan-review-payment', { full: true });
  await page.getByRole('button', { name: /^Save to Firefly/ }).click();
  await page.locator('.draft.saved').waitFor();
  await shot(page, '31-scan-one-saved', { full: true });

  await page.locator('.draft', { hasText: 'Shopee' }).getByRole('link', { name: 'Review & save' }).click();
  await page.getByRole('button', { name: /^Save to Firefly/ }).click();
  await page.getByText('All saved.').waitFor();
  await page.getByText('All saved.').scrollIntoViewIfNeeded();
  await shot(page, '32-scan-all-saved');

  await scan(page, ['shopee-order-list-1', 'shopee-order-list-2']);
  await page.getByRole('button', { name: 'One per order' }).waitFor({ timeout: 180_000 });
  await page.getByRole('button', { name: 'One per order' }).click();
  await shot(page, '33-scan-one-per-order', { full: true });

  await scan(page, ['payment-confirmation-bpi']);
  await page.getByRole('link', { name: 'Review & save' }).click({ timeout: 180_000 });
  await page.getByRole('button', { name: /^Save to Firefly/ }).click();
  await page.locator('dialog[open]').waitFor();
  await shot(page, '34-scan-already-saved-dialog');
  await closeDialog(page, 'Save again');
  await page.locator('.notice.error').waitFor();
  await shot(page, '35-form-firefly-error');

  // -------------------------------------------------------- 6. settings
  console.log('Settings');
  await nav(page, '#/settings');
  await page.getByRole('heading', { name: 'Favorite accounts' }).waitFor();
  await shot(page, '36-settings', { dark: true });
  await shot(page, '36-settings-full', { full: true });
  await page.locator('.list-item', { hasText: 'ACME ELECTRONICS PH' }).click();
  await shot(page, '37-settings-edit-alias', { dark: true });
  await closeDialog(page);
  await page.getByRole('button', { name: 'Clear this phone' }).click();
  await shot(page, '38-settings-clear-confirm');
  await closeDialog(page);

  await nav(page, '#/setup');
  await page.getByLabel('Firefly III address').waitFor();
  await shot(page, '39-connection-change', { full: true });

  // ------------------------------------------------- 7. offline & outbox
  console.log('Offline & outbox');
  await nav(page, '#/');
  await seed(page, { templates: [], aliases: ALIASES, settings: SETTINGS, outbox: [FAILED] });
  await setOffline(context, true); // before reloading, or the app sends the seeded item at start-up
  await page.reload(); // served by the service worker's copy
  await page.locator('.tile').first().waitFor();
  await nav(page, '#/new');
  await page.getByLabel('Description').fill('Taxi home');
  await page.getByLabel('Paid to').selectOption('__new__');
  await page.locator('.payee-new').fill('Taxi');
  await page.locator('input.amount').fill('320');
  await shot(page, '40-new-offline', { full: true });
  await page.getByRole('button', { name: 'Save (sends when online)' }).click();
  await page.getByRole('heading', { name: 'Quick add' }).waitFor();
  await page.locator('.tile', { hasText: 'Jeepney' }).click();
  await page.locator('.toast.show').waitFor();
  await shot(page, '41-home-offline', { dark: true });
  await page.waitForTimeout(6500);

  await nav(page, '#/outbox');
  await page.locator('li.card').first().waitFor();
  await shot(page, '42-outbox', { full: true, dark: true });
  await nav(page, '#/outbox?edit=out-failed');
  await page.getByLabel('Description').waitFor();
  await shot(page, '43-outbox-edit', { full: true });

  await nav(page, '#/');
  await setOffline(context, false);
  await page.locator('.toast.show', { hasText: 'Sent' }).waitFor();
  await shot(page, '44-back-online-sent-toast');
  await page.waitForTimeout(4000);

  // ---------------------------------------------------------- 8. update
  console.log('Update');
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const version = fs.readFileSync(path.join(ROOT, 'docs/js/version.js'), 'utf8');
  await fetch(`${API}/__override?path=js/version.js`, { method: 'POST', body: version.replace(/VERSION = '[^']+'/, "VERSION = '9.9.9'") });
  await page.reload();
  await page.locator('.toast.show', { hasText: 'new version' }).waitFor({ timeout: 30_000 });
  await shot(page, '45-update-ready-toast');

  // ------------------------------------------------------- 9. app icon
  await nav(page, '#/');
  await browser.close();
  await fetch(`${API}/__reset`);
  server?.kill();
  console.log(`Done: ${count} screenshots in ${path.relative(ROOT, OUT)}/`);
}

main().catch((e) => { console.error(e); process.exit(1); });
