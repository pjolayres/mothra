// Renders test/samples/*.html into phone-sized screenshots in
// test/fixtures/images/ (393 CSS px × 2.75 ≈ 1080 px wide, like a phone).
//   npm run samples              (all samples)
//   npm run samples -- shopee    (only files whose name contains "shopee")
// Set PW_CHANNEL=chrome to use an installed Chrome instead of Playwright's Chromium.
import { chromium } from '@playwright/test';
import fs from 'fs';
import path from 'path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const filter = process.argv[2] || '';
const files = fs.readdirSync(path.join(root, 'samples')).filter((f) => f.endsWith('.html') && !f.startsWith('_') && f.includes(filter));

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
const page = await browser.newPage({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2.75 });
for (const f of files) {
  await page.goto('file://' + path.join(root, 'samples', f));
  const out = path.join(root, 'fixtures', 'images', f.replace(/\.html$/, '.png'));
  await page.screenshot({ path: out, fullPage: true });
  console.log('wrote', path.relative(process.cwd(), out));
}
await browser.close();
