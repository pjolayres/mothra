import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPayload, validateModel, explodeDraft, modelFromSplits, matchOwnAccount, cleanCounterparty } from '../../docs/js/drafts.js';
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
