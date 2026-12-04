import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recognize, buildDrafts, rank, PROFILES, FALLBACK, MIN_SCORE, profileById } from '../../docs/js/recognition/index.js';
import { page, ctx } from './helpers.js';

test('every profile follows the contract and has a unique id', () => {
  const ids = new Set();
  for (const p of [...PROFILES, FALLBACK]) {
    assert.match(p.id, /^[a-z0-9-]+(\.[a-z0-9-]+)?$/, `bad id ${p.id}`);
    assert.ok(!ids.has(p.id), `duplicate id ${p.id}`);
    ids.add(p.id);
    for (const k of ['app', 'format']) assert.equal(typeof p[k], 'string', `${p.id}.${k}`);
    for (const k of ['detect', 'parse', 'toDrafts']) assert.equal(typeof p[k], 'function', `${p.id}.${k}`);
  }
});

test('each sample is recognised as exactly one profile', () => {
  const expected = {
    'shopee-order-list-1': 'shopee.order-list',
    'shopee-order-list-2': 'shopee.order-list',
    'payment-confirmation-bpi': 'bank.payment-confirmation',
  };
  for (const [name, id] of Object.entries(expected)) {
    const ranked = rank(page(name));
    assert.equal(ranked[0].profile.id, id, name);
    assert.ok(ranked[0].score >= MIN_SCORE, `${name} score ${ranked[0].score}`);
    for (const other of ranked.slice(1)) assert.ok(other.score < MIN_SCORE, `${name} also matched ${other.profile.id}`);
  }
});

test('Shopee order list: one split per order, merged across overlapping screenshots', () => {
  const rec = recognize([page('shopee-order-list-1'), page('shopee-order-list-2')]);
  const [d] = buildDrafts(rec, ctx());
  assert.equal(d.meta.profile, 'shopee.order-list');
  assert.deepEqual(d.splits.map((s) => +s.amount), [598, 2746, 352, 265]);
  assert.deepEqual(d.splits.map((s) => s.counterparty), ['Shopee', 'Shopee', 'Shopee', 'Shopee']);
  assert.equal(d.splits[2].description, 'Fresh Mint Toothpaste 150g ×4');
  assert.equal(d.accountId, '2');
  assert.match(d.splits[1].notes, /2 × USB-C Fast Charger 65W GaN Dual Port \(White\) @ ₱1,099/);
  assert.ok(d.meta.warnings.some((w) => w.startsWith('Acme Electronics PH: 1 item hidden')));
  assert.deepEqual(d.meta.pages, [0, 1]);
});

test('Shopee payee can be the store name', () => {
  const rec = recognize([page('shopee-order-list-2')]);
  const [d] = buildDrafts(rec, ctx({ settings: { shops: { shopee: { payee: 'store' } } } }));
  assert.deepEqual(d.splits.map((s) => s.counterparty), ['Daily Care Official Store', 'Book Nook']);
});

test('payment confirmation: amount, date, accounts and reference', () => {
  const [d] = buildDrafts(recognize([page('payment-confirmation-bpi')]), ctx());
  const s = d.splits[0];
  assert.equal(s.amount, '12500');
  assert.equal(d.date, '2026-11-23T17:22');
  assert.equal(d.accountId, '1'); // matched "My Savings"
  assert.equal(d.externalId, 'bpi:R1000200030004000500');
  assert.equal(d.type, 'withdrawal');
  assert.equal(d.meta.payeeRaw, 'SAMPLE CARD SERVICES CORP');
});

test('an alias to one of your own accounts turns a payment into a transfer', () => {
  const aliases = [{ pattern: 'SAMPLE CARD SERVICES', account: 'Credit Card' }];
  const [d] = buildDrafts(recognize([page('payment-confirmation-bpi')]), ctx({ aliases }));
  assert.equal(d.type, 'transfer');
  assert.equal(d.account2Id, '2');
  assert.equal(d.splits[0].description, 'Payment to Credit Card');
});

test('the user can force a page to another profile', () => {
  const rec = recognize([page('payment-confirmation-bpi')], { 0: 'unrecognized' });
  assert.equal(rec[0].profile, FALLBACK);
  const [d] = buildDrafts(rec, ctx());
  assert.equal(d.splits[0].amount, '12500');
  assert.ok(profileById('shopee.order-list'));
});

test('pages nothing recognises fall back to a best guess', () => {
  const p = { width: 1000, height: 2000, lines: [
    { y: 100, h: 30, x0: 10, x1: 400, text: 'Coffee Corner', words: [] },
    { y: 900, h: 30, x0: 10, x1: 400, text: 'Grand Total ₱185.00', words: [] },
    { y: 950, h: 30, x0: 10, x1: 400, text: 'Ref No. AB12345678', words: [] },
  ] };
  const rec = recognize([p]);
  assert.equal(rec[0].profile, FALLBACK);
  const [d] = buildDrafts(rec, ctx());
  assert.equal(d.splits[0].amount, '185');
  assert.equal(d.splits[0].description, 'Coffee Corner');
  assert.equal(d.externalId, 'ref:AB12345678');
});

test('a Lazada screen with a Shopee-like layout is not taken for Shopee', () => {
  const p = page('shopee-order-list-1');
  const laz = { ...p, lines: [{ y: 1, h: 20, x0: 0, x1: 100, text: 'LazMall', words: [] }, ...p.lines] };
  delete laz._text;
  assert.equal(profileById('shopee.order-list').detect(laz), 0);
});
