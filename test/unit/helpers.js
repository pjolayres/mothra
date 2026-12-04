import fs from 'fs';
import path from 'path';

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');

// OCR fixture made by `npm run ocr` (test/fixtures/ocr/<name>.json)
export function page(name) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'test/fixtures/ocr', `${name}.json`), 'utf8'));
}

// A small Firefly "ref" cache like the one the app keeps.
export const REF = {
  accounts: [
    { id: '1', name: 'My Savings', type: 'asset', number: '00001234', iban: '', currency: 'PHP', active: true },
    { id: '2', name: 'Credit Card', type: 'asset', role: 'ccAsset', number: '', iban: '', currency: 'PHP', active: true },
    { id: '3', name: 'Shopee', type: 'expense', number: '', iban: '', active: true },
    { id: '4', name: 'Car loan', type: 'liability', number: '', iban: '', currency: 'PHP', active: true },
  ],
  categories: ['Shopping'],
  budgets: [{ id: '9', name: 'Groceries' }],
  tags: [],
};

export const ctx = (over = {}) => ({ settings: { shops: { shopee: { accountId: '2' } } }, ref: REF, aliases: [], now: '2026-12-04T18:00', ...over });
