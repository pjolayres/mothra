import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toNumber, findAmounts, parseDateTime, cleanName, cleanTitle } from '../../docs/js/recognition/text.js';
import { evalAmount } from '../../docs/js/util.js';

test('toNumber reads peso amounts, including OCR comma/period mix-ups', () => {
  assert.equal(toNumber('2,700'), 2700);
  assert.equal(toNumber('19,000.00'), 19000);
  assert.equal(toNumber('3.000'), 3000);
  assert.equal(toNumber('1,234.56'), 1234.56);
});

test('findAmounts handles glued and misread peso signs, skips product numbers', () => {
  assert.deepEqual(findAmounts('£3.000P2,700').map((a) => a.value), [3000, 2700]);
  assert.deepEqual(findAmounts('DOVE Deo Stick 40g G09 360°').map((a) => a.value), []);
  assert.deepEqual(findAmounts('Total 1item: $2,138').map((a) => a.value), [2138]);
  assert.deepEqual(findAmounts('PHP 12,500.00').map((a) => a.value), [12500]);
});

test('parseDateTime understands common app formats', () => {
  assert.equal(parseDateTime('Monday, Nov 23 2026; 05:22:16 PM (GMT+8)'), '2026-11-23T17:22');
  assert.equal(parseDateTime('Dec 4, 2026 9:05 AM'), '2026-12-04T09:05');
  assert.equal(parseDateTime('04 Dec 2026'), '2026-12-04T12:00');
  assert.equal(parseDateTime('2026-12-04 16:30'), '2026-12-04T16:30');
  assert.equal(parseDateTime('12/04/2026 4:30 PM'), '2026-12-04T16:30');
  assert.equal(parseDateTime('Expected delivery: 7 Dec'), null);
});

test('cleanName drops badges and junk, cleanTitle drops ellipses', () => {
  assert.equal(cleanName('[ZED Daily Care Official Store'), 'Daily Care Official Store');
  assert.equal(cleanName('Preferred Ruimi Store'), 'Ruimi Store');
  assert.equal(cleanName('SAMPLE CARD SERVICES CORP *'), 'SAMPLE CARD SERVICES CORP');
  assert.equal(cleanTitle('Nordic Lazy Rattan Chair Plastic Chair Wit...'), 'Nordic Lazy Rattan Chair Plastic Chair Wit');
});

test('evalAmount does quick maths in the amount field', () => {
  assert.equal(evalAmount('275*4'), 1100);
  assert.equal(evalAmount('1,699 + 996'), 2695);
  assert.equal(evalAmount('19,000.00'), 19000);
  assert.equal(evalAmount('(120+80)/2'), 100);
  assert.equal(evalAmount('abc'), null);
});
