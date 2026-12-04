import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPayload, validateModel, explodeDraft, modelFromSplits, matchOwnAccount, cleanCounterparty, accountGroups, accountCurrency, defaultCurrency, currencyName, PAYEE_TYPES } from '../../docs/js/drafts.js';
import { recognize, buildDrafts } from '../../docs/js/recognition/index.js';
import { page, ctx, REF } from './helpers.js';

process.env.TZ = 'Asia/Manila';

test('split withdrawal payload: same source, known payee by id, group title', () => {
  const [d] = buildDrafts(recognize([page('shopee-order-list-1')]), ctx());
  assert.deepEqual(validateModel(d, REF), []);
  const p = buildPayload(d, REF, {});
  assert.equal(p.group_title, 'Shopee (3 orders)');
  assert.ok(p.transactions.every((t) => t.type === 'withdrawal' && t.source_id === '2' && t.destination_id === '3'));
  assert.deepEqual(p.transactions.map((t) => t.amount), ['598.00', '2746.00', '352.00']);
  assert.equal(p.apply_rules, true);
  assert.equal(p.error_if_duplicate_hash, true);
});

test('transfer payload with date offset and external id', () => {
  const aliases = [{ pattern: 'SAMPLE CARD SERVICES', account: 'Credit Card' }];
  const [d] = buildDrafts(recognize([page('payment-confirmation-bpi')]), ctx({ aliases }));
  const t = buildPayload(d, REF, {}).transactions[0];
  assert.equal(t.type, 'transfer');
  assert.equal(t.source_id, '1');
  assert.equal(t.destination_id, '2');
  assert.equal(t.amount, '12500.00');
  assert.equal(t.external_id, 'bpi:R1000200030004000500');
  assert.match(t.date, /^2026-11-23T17:22:00[+-]\d\d:\d\d$/);
});

test('paying a liability from an asset stays a withdrawal to the liability id', () => {
  const m = { type: 'withdrawal', date: '2026-12-01T10:00', title: '', accountId: '1', account2Id: '', externalId: '',
    splits: [{ description: 'Car loan payment', amount: '5000', counterparty: 'Car loan', category: '', budget: '', tags: '', notes: '' }] };
  const t = buildPayload(m, REF, {}).transactions[0];
  assert.equal(t.destination_id, '4');
  assert.equal(t.destination_name, undefined);
});

test('validation explains what is missing', () => {
  const errs = validateModel({ type: 'withdrawal', accountId: '', splits: [{ description: '', amount: '' }] }, REF);
  assert.equal(errs.length, 3);
  assert.deepEqual(validateModel({ type: 'withdrawal', accountId: '', splits: [{ description: '', amount: '' }] }, REF, { template: true }), []);
});

test('one draft per order, and payloads turn back into forms', () => {
  const [d] = buildDrafts(recognize([page('shopee-order-list-1')]), ctx());
  const parts = explodeDraft(d);
  assert.equal(parts.length, 3);
  assert.equal(parts[1].meta.label, 'Shopee · Acme Electronics PH');
  assert.ok(parts[1].meta.warnings.some((w) => w.startsWith('Acme')));
  const back = modelFromSplits(buildPayload(d, REF, {}).transactions, 'x');
  assert.equal(back.splits.length, 3);
  assert.equal(back.accountId, '2');
});

test('own account matching by name, last 4 digits, and words', () => {
  assert.equal(matchOwnAccount('my savings', null, REF)?.id, '1');
  assert.equal(matchOwnAccount('Unknown', '1234', REF)?.id, '1');
  assert.equal(matchOwnAccount('BPI Credit Card', null, REF)?.id, '2');
  assert.equal(matchOwnAccount('Nothing like it', '9999', REF), null);
  assert.equal(cleanCounterparty('(cash)'), '');
});

// A ref with currencies, a dollar account, subscriptions and piggy banks, like fetchRef() caches.
const FX_REF = {
  ...REF,
  accounts: [
    ...REF.accounts,
    { id: '5', name: 'Dollar Wallet', type: 'asset', number: '', iban: '', currency: 'USD', active: true },
    { id: '6', name: 'General Expenses', type: 'expense', number: '', iban: '', active: true },
    { id: '7', name: 'Employer', type: 'revenue', number: '', iban: '', active: true },
    { id: '8', name: 'Old card', type: 'asset', number: '', iban: '', currency: 'PHP', active: false },
  ],
  defaultCurrency: 'PHP',
  currencies: [{ code: 'JPY', name: 'Japanese yen', decimals: 0 }, { code: 'PHP', name: 'Philippine Peso', decimals: 2 }, { code: 'USD', name: 'US Dollar', decimals: 2 }],
  bills: [{ id: '31', name: 'Netflix' }],
  piggyBanks: [{ id: '41', name: 'New phone' }],
};

const split = (over = {}) => ({ description: 'Ramen', amount: '1500', counterparty: 'Ichiran', category: '', budget: '', tags: '', notes: '', ...over });

test('foreign amounts go to Firefly with their currency', () => {
  const m = { type: 'withdrawal', date: '2026-12-01T10:00', title: '', accountId: '1', account2Id: '', externalId: '',
    splits: [split({ foreignAmount: '3,000 + 1,000', foreignCurrency: 'JPY', bill: 'netflix' })] };
  assert.deepEqual(validateModel(m, FX_REF), []);
  const t = buildPayload(m, FX_REF, {}).transactions[0];
  assert.equal(t.currency_code, 'PHP');
  assert.equal(t.foreign_currency_code, 'JPY');
  assert.equal(t.foreign_amount, '4000.00');
  assert.equal(t.bill_id, '31');
  // Templates saved before foreign amounts existed have no such fields
  const old = buildPayload({ ...m, splits: [split()] }, FX_REF, {}).transactions[0];
  assert.equal(old.foreign_amount, undefined);
  assert.equal(old.foreign_currency_code, undefined);
});

test('foreign amount validation', () => {
  const m = (s, over = {}) => ({ type: 'withdrawal', accountId: '1', account2Id: '', splits: [split(s)], ...over });
  assert.match(validateModel(m({ foreignAmount: '20' }), FX_REF).join(), /choose the currency/);
  assert.match(validateModel(m({ foreignCurrency: 'JPY' }), FX_REF).join(), /enter the amount in JPY/);
  assert.deepEqual(validateModel(m({ foreignCurrency: 'JPY', amount: '' }), FX_REF, { template: true }), []);
  assert.match(validateModel(m({ foreignCurrency: 'PHP', foreignAmount: '5' }), FX_REF).join(), /must differ/);
  assert.match(validateModel(m({ foreignCurrency: 'JPY', foreignAmount: 'abc' }), FX_REF).join(), /isn't a number/);
  // A transfer into the dollar account needs the dollars that arrive
  const tr = m({ counterparty: '' }, { type: 'transfer', account2Id: '5' });
  assert.match(validateModel(tr, FX_REF).join(), /arrives in USD/);
  tr.splits[0] = split({ counterparty: '', foreignCurrency: 'USD', foreignAmount: '26', piggyBank: 'New phone' });
  assert.deepEqual(validateModel(tr, FX_REF), []);
  const t = buildPayload(tr, FX_REF, {}).transactions[0];
  assert.deepEqual([t.foreign_currency_code, t.foreign_amount, t.piggy_bank_id], ['USD', '26.00', '41']);
});

test('payloads waiting in the outbox turn back into complete forms', () => {
  const m = { type: 'withdrawal', date: '2026-12-01T10:00', title: '', accountId: '1', account2Id: '', externalId: '',
    splits: [split({ counterparty: 'General Expenses', budget: 'Groceries', bill: 'Netflix', foreignAmount: '4000', foreignCurrency: 'JPY', tags: 'a, b' })] };
  const p = buildPayload(m, FX_REF, {});
  assert.equal(p.transactions[0].destination_id, '6'); // only ids in the payload...
  const back = modelFromSplits(p.transactions, '', FX_REF).splits[0]; // ...names in the form
  assert.deepEqual(
    [back.counterparty, back.budget, back.bill, back.foreignAmount, back.foreignCurrency, back.tags],
    ['General Expenses', 'Groceries', 'Netflix', '4000', 'JPY', 'a, b'],
  );
  // Firefly sends foreign_amount: null when there is none
  const plain = modelFromSplits([{ type: 'withdrawal', amount: '5', foreign_amount: null, foreign_currency_code: null, destination_name: 'X' }]).splits[0];
  assert.deepEqual([plain.foreignAmount, plain.foreignCurrency], ['', '']);
});

test('account dropdowns list favorites first, in the order they were added', () => {
  const groups = accountGroups(FX_REF, ['asset', 'liability'], ['5', '8', '999', '1']);
  assert.deepEqual(groups.map((g) => g.label), ['Favorites', 'Asset accounts', 'Liabilities']);
  assert.deepEqual(groups[0].accounts.map((a) => a.name), ['Dollar Wallet', 'My Savings']); // inactive and unknown ids skipped
  assert.deepEqual(groups[1].accounts.map((a) => a.name), ['Credit Card']);
  const payees = accountGroups(FX_REF, PAYEE_TYPES.withdrawal, []);
  assert.deepEqual(payees.map((g) => [g.label, g.accounts.map((a) => a.name)]), [['Expense accounts', ['General Expenses', 'Shopee']], ['Liabilities', ['Car loan']]]);
  assert.deepEqual(accountGroups(FX_REF, PAYEE_TYPES.deposit, ['6']).map((g) => g.label), ['Revenue accounts', 'Liabilities']);
});

test('the amount currency is the account\'s, else Firefly\'s default', () => {
  assert.equal(accountCurrency(FX_REF, '5'), 'USD');
  assert.equal(accountCurrency(FX_REF, ''), 'PHP');
  assert.equal(defaultCurrency({ ...FX_REF, defaultCurrency: 'EUR' }), 'EUR');
  assert.equal(defaultCurrency({ accounts: [] }), 'PHP');
  assert.equal(currencyName(FX_REF, 'JPY'), 'Japanese yen');
});
