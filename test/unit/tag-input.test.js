import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchTags } from '../../docs/js/tag-input.js';

const TAGS = ['Accommodation', 'Boracay 2024', 'Boracay 2026', 'delivery', 'Japan 2026', 'shopee', 'Wedding 20s party'];

test('matching tags: starts-with and word matches first, then the rest', () => {
  assert.deepEqual(matchTags(TAGS, [], 'bor'), ['Boracay 2024', 'Boracay 2026']);
  assert.deepEqual(matchTags(TAGS, [], '20'), ['Boracay 2024', 'Boracay 2026', 'Japan 2026', 'Wedding 20s party']);
  assert.deepEqual(matchTags(TAGS, [], 'ac'), ['Accommodation', 'Boracay 2024', 'Boracay 2026']);
  assert.deepEqual(matchTags(TAGS, [], 'xyz'), []);
});

test('tags already chosen are left out, ignoring case', () => {
  assert.deepEqual(matchTags(TAGS, ['boracay 2024'], 'bor'), ['Boracay 2026']);
  assert.equal(matchTags(TAGS, ['shopee'], '').length, TAGS.length - 1);
});
